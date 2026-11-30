package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"
)

func newHTTPHandler(collector MetricsCollector, static fs.FS) (http.Handler, error) {
	return newHTTPHandlerWithState(collector, static, NewMemoryRuntimeState())
}

func newHTTPHandlerWithState(collector MetricsCollector, static fs.FS, state *RuntimeState) (http.Handler, error) {
	controller := SystemController(NewSystemController())
	if s, ok := collector.(*sampler); ok {
		s.devices = newDeviceManager(state.settingsPath, newDeviceBackend())
		controller = deviceController{SystemController: controller, devices: s.devices}
	}
	return newHTTPHandlerWithController(collector, static, state, controller)
}

func newHTTPHandlerWithController(collector MetricsCollector, static fs.FS, state *RuntimeState, controller SystemController) (http.Handler, error) {
	staticSub, err := fs.Sub(static, "static")
	if err != nil {
		return nil, err
	}
	metricsCollector := newCachedMetricsCollector(newCoalescingMetricsCollector(collector), metricsCacheTTL)

	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})
	mux.HandleFunc("GET /readyz", func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(context.Background(), metricsCollectTimeout)
		defer cancel()

		metrics, err := metricsCollector.Collect(ctx)
		if err != nil {
			writeJSON(w, http.StatusServiceUnavailable, ReadinessStatus{Status: "not_ready", Error: err.Error()})
			return
		}
		if err := validateMetricsTimestampFreshness(metrics.Timestamp, time.Now()); err != nil {
			writeJSON(w, http.StatusServiceUnavailable, ReadinessStatus{Status: "not_ready", Error: "metrics timestamp: " + err.Error()})
			return
		}
		if err := validateMetricsShape(metrics); err != nil {
			writeJSON(w, http.StatusServiceUnavailable, ReadinessStatus{Status: "not_ready", Error: "metrics schema: " + err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, ReadinessStatus{
			Status:           "ok",
			Metrics:          true,
			Hostname:         metrics.Hostname,
			Timestamp:        metrics.Timestamp,
			CollectionErrors: metrics.CollectionErrors,
		})
	})
	mux.HandleFunc("GET /api/metrics", func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(context.Background(), metricsCollectTimeout)
		defer cancel()

		metrics, err := metricsCollector.Collect(ctx)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, metrics)
	})
	// OSD reads never call Collect or Subscribe, so they do not wake the full
	// dashboard slow lane. Sampling remains owned by the resident sampler.
	if osd, ok := collector.(interface{ OSDSnapshot() osdMetrics }); ok {
		mux.HandleFunc("GET /api/osd", func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Cache-Control", "no-store")
			writeJSON(w, http.StatusOK, osd.OSDSnapshot())
		})
	}
	// Server-Sent Events stream of warm snapshots, registered only when the
	// underlying collector is a resident sampler (metricsStreamer). The detection
	// uses the original collector, before the caching/coalescing wrappers, because
	// those wrappers do not implement Subscribe. Clients fall back to polling
	// /api/metrics when this route is absent.
	if streamer, ok := collector.(metricsStreamer); ok {
		mux.HandleFunc("GET /api/stream", func(w http.ResponseWriter, r *http.Request) {
			flusher, ok := w.(http.Flusher)
			if !ok {
				writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "streaming unsupported"})
				return
			}
			// This is a long-lived response, so the server's blanket WriteTimeout
			// must not apply -- it would tear the stream down every few seconds.
			// Each write still gets its own bounded deadline rather than no
			// deadline at all: a peer that vanishes without a FIN/RST (host asleep,
			// WiFi roam) otherwise blocks this goroutine in Write forever, which
			// leaks the subscriber and keeps the sampler's expensive slow lane
			// awake for a client that is never coming back.
			rc := http.NewResponseController(w)
			armWriteDeadline := func() {
				if rc == nil {
					return
				}
				_ = rc.SetWriteDeadline(time.Now().Add(streamWriteTimeout))
			}
			armWriteDeadline()

			w.Header().Set("Content-Type", "text/event-stream")
			w.Header().Set("Cache-Control", "no-store")
			w.Header().Set("X-Accel-Buffering", "no")
			w.WriteHeader(http.StatusOK)
			flusher.Flush()

			ch, cancel := streamer.Subscribe()
			defer cancel()

			ctx := r.Context()
			keepalive := time.NewTicker(streamKeepaliveInterval)
			defer keepalive.Stop()
			for {
				select {
				case <-ctx.Done():
					return
				case data, ok := <-ch:
					if !ok {
						return
					}
					armWriteDeadline()
					if err := writeSSE(w, data); err != nil {
						return
					}
					flusher.Flush()
				case <-keepalive.C:
					armWriteDeadline()
					if _, err := io.WriteString(w, ": keepalive\n\n"); err != nil {
						return
					}
					flusher.Flush()
				}
			}
		})
	}
	// Agent-side history (history.go): the last 15 minutes in 5 s peak
	// buckets, so a dashboard reopened after being backgrounded can draw what
	// happened while it was away. Registered only for the resident sampler,
	// which is what records it; reading it registers no demand.
	if source, ok := collector.(historySource); ok {
		mux.HandleFunc("GET /api/history", func(w http.ResponseWriter, r *http.Request) {
			writeJSON(w, http.StatusOK, source.History())
		})
	}
	mux.HandleFunc("GET /api/status", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, newAgentStatus(state, controller.Capabilities(), time.Now().UTC()))
	})
	// GET /api/quota serves the Claude Code quota page's data. Read-only like
	// /api/status, so no same-origin gate. It is deliberately NOT part of
	// /api/status or the SSE stream: quota refreshes on a minutes cadence, not
	// per sample, so a separate route keeps the metrics schema (which
	// verify-api.mjs, server_test.go and selfcheck.go all pin) untouched and
	// avoids shipping the quota block at 5 Hz for nothing. The checker caches
	// the merged file read for quotaStatusTTL so a dashboard refresh loop does
	// not stat files per request. An unwired checker (tests, pre-wiring) yields
	// the unconfigured body; the page then stays hidden.
	mux.HandleFunc("GET /api/quota", func(w http.ResponseWriter, r *http.Request) {
		checker := state.QuotaChecker()
		if checker == nil {
			writeJSON(w, http.StatusOK, QuotaStatus{Configured: false, Source: "none", Rows: []QuotaRow{}})
			return
		}
		writeJSON(w, http.StatusOK, checker.Status(time.Now().UTC()))
	})
	// Codex writes both cumulative token counters and the account's current
	// quota windows into local session JSONL. Serve a cached, read-only summary;
	// the checker never reads auth.json and never contacts OpenAI.
	mux.HandleFunc("GET /api/codex-usage", func(w http.ResponseWriter, r *http.Request) {
		checker := state.CodexUsageChecker()
		if checker == nil {
			writeJSON(w, http.StatusOK, CodexUsageStatus{
				Configured: false,
				Source:     "none",
				Rows:       []QuotaRow{},
				TokenDays:  []TokenUsageDay{},
			})
			return
		}
		writeJSON(w, http.StatusOK, checker.Status(time.Now().UTC()))
	})
	// Gemini CLI stores session token histories under ~/.gemini/tmp/*/chats/
	// and optionally polls Google Cloud Code Assist quota when -gemini-quota-poll
	// is enabled. Serve a cached, read-only summary.
	mux.HandleFunc("GET /api/gemini-usage", func(w http.ResponseWriter, r *http.Request) {
		checker := state.GeminiUsageChecker()
		if checker == nil {
			writeJSON(w, http.StatusOK, GeminiUsageStatus{
				Configured: false,
				Source:     "none",
				Rows:       []QuotaRow{},
				TokenDays:  []TokenUsageDay{},
			})
			return
		}
		writeJSON(w, http.StatusOK, checker.Status(time.Now().UTC()))
	})
	// Host switching (peers.go). GET /api/hosts lists this agent plus the
	// peers it knows; ?refresh=1 asks for a rescan (rate-limited). The
	// /api/hosts/{id}/... routes relay to a known peer by id; the address
	// always comes from the registry. The control and update relays are the
	// only ones that act on a peer, and each gets the same guards here as the
	// route it forwards to (/api/control, /api/update, /api/update/check).
	mux.HandleFunc("GET /api/hosts", func(w http.ResponseWriter, r *http.Request) {
		registry := state.PeerRegistry()
		if registry == nil {
			writeJSON(w, http.StatusOK, localOnlyHostsResponse(false))
			return
		}
		writeJSON(w, http.StatusOK, registry.Hosts(r.Context(), r.URL.Query().Get("refresh") == "1"))
	})
	mux.HandleFunc("GET /api/hosts/{id}/stream", withPeerRegistry(state, (*peerRegistry).serveRelayStream))
	mux.HandleFunc("GET /api/hosts/{id}/{route}", withPeerRegistry(state, (*peerRegistry).serveRelayRead))
	mux.HandleFunc("POST /api/hosts/{id}/control", withPeerRegistry(state, (*peerRegistry).serveRelayControl))
	mux.HandleFunc("POST /api/hosts/{id}/update", withPeerRegistry(state, (*peerRegistry).serveRelayUpdate))
	mux.HandleFunc("POST /api/hosts/{id}/update/check", withPeerRegistry(state, (*peerRegistry).serveRelayUpdateCheck))
	// Pairs this agent with a peer that requires pairing (peer_tokens.go).
	mux.HandleFunc("POST /api/hosts/{id}/pair", withPeerRegistry(state, (*peerRegistry).serveRelayPair))
	mux.HandleFunc("GET /api/settings", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, state.GetSettings())
	})
	mux.HandleFunc("GET /api/client-check", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, state.GetClientCheck())
	})
	mux.HandleFunc("GET /api/client-checks", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, state.GetClientCheckHistory())
	})
	mux.HandleFunc("POST /api/client-check", func(w http.ResponseWriter, r *http.Request) {
		if !sameOriginBrowserRequest(r) {
			writeJSON(w, http.StatusForbidden, map[string]string{"error": "client checks require same-origin browser requests"})
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
		defer r.Body.Close()

		var update ClientCheckUpdate
		decoder := json.NewDecoder(r.Body)
		decoder.DisallowUnknownFields()
		if err := decoder.Decode(&update); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		var extra any
		if err := decoder.Decode(&extra); err != io.EOF {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "request body must contain a single JSON object"})
			return
		}
		check, err := state.RecordClientCheck(update, r.UserAgent(), time.Now().UTC())
		if err != nil {
			var validationErr *SettingsValidationError
			if errors.As(err, &validationErr) {
				writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
				return
			}
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, check)
	})
	mux.HandleFunc("POST /api/settings", func(w http.ResponseWriter, r *http.Request) {
		if !sameOriginBrowserRequest(r) {
			writeJSON(w, http.StatusForbidden, map[string]string{"error": "settings updates require same-origin browser requests"})
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
		defer r.Body.Close()

		var update DashboardSettingsUpdate
		decoder := json.NewDecoder(r.Body)
		decoder.DisallowUnknownFields()
		if err := decoder.Decode(&update); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		var extra any
		if err := decoder.Decode(&extra); err != io.EOF {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "request body must contain a single JSON object"})
			return
		}
		settings, err := state.UpdateSettings(update)
		if err != nil {
			var validationErr *SettingsValidationError
			if errors.As(err, &validationErr) {
				writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
				return
			}
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, settings)
	})
	mux.HandleFunc("POST /api/control", func(w http.ResponseWriter, r *http.Request) {
		if !sameOriginBrowserRequest(r) {
			writeJSON(w, http.StatusForbidden, map[string]string{"error": "control actions require same-origin browser requests"})
			return
		}
		r.Body = http.MaxBytesReader(w, r.Body, 8<<10)
		defer r.Body.Close()

		var request ControlRequest
		decoder := json.NewDecoder(r.Body)
		decoder.DisallowUnknownFields()
		if err := decoder.Decode(&request); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		var extra any
		if err := decoder.Decode(&extra); err != io.EOF {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "request body must contain a single JSON object"})
			return
		}
		if !isKnownControlAction(request.Action) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "action must be one of mic_mute, camera_toggle, media_toggle, volume_mute, lock_screen"})
			return
		}

		ctx, cancel := context.WithTimeout(r.Context(), controlTimeout)
		defer cancel()
		writeJSON(w, http.StatusOK, controller.Apply(ctx, request.Action))
	})
	// POST /api/update triggers an in-dashboard self-update. Same-origin gated
	// and body-capped like the other POST routes. The synchronous half runs in
	// the request: re-check the channel, then on the Windows service download
	// the binary + checksum, SHA-256 verify it against the release-published
	// sum and spawn the detached apply-update helper; on Linux, ask the root
	// updater, which fetches and verifies the release itself (see update.go,
	// update_updater.go). Either one swaps the binary and restarts the agent;
	// the dashboard reloads via the existing dashboard-build staleness path once
	// the new binary is up. Returns 202 on success; 501 where this host has no
	// way to update from the dashboard (a console run, Linux before
	// -update-setup, other OSes); 409 if the check is disabled, an update is
	// already under way or nothing is newer; 502 on network / checksum /
	// missing-asset failure; 500 if the helper could not start or the root
	// updater did not take the request. A dashboard viewing another host
	// reaches that host's route through POST /api/hosts/{id}/update.
	mux.HandleFunc("POST /api/update", func(w http.ResponseWriter, r *http.Request) {
		// Empty body is the only accepted request; reject any JSON to keep the
		// trust surface minimal (no caller-supplied data drives the swap).
		if !emptySameOriginPost(w, r, "self-update") {
			return
		}

		checker := state.UpdateChecker()
		if checker == nil {
			writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "update checker is not available"})
			return
		}
		allowSlowResponse(w, updateApplyBudget+time.Second)
		ctx, cancel := context.WithTimeout(r.Context(), updateApplyBudget)
		defer cancel()
		decision, err := checker.ApplyNow(ctx)
		switch {
		case err == nil:
			writeJSON(w, http.StatusAccepted, decision)
		case errors.Is(err, errUpdateUnsupported):
			writeJSON(w, http.StatusNotImplemented, decision)
		case errors.Is(err, errUpdateDisabled):
			writeJSON(w, http.StatusConflict, decision)
		case errors.Is(err, errUpdateNotNewer):
			writeJSON(w, http.StatusConflict, decision)
		case errors.Is(err, errUpdateInProgress):
			writeJSON(w, http.StatusConflict, decision)
		case errors.Is(err, errUpdateNetwork):
			writeJSON(w, http.StatusBadGateway, decision)
		case errors.Is(err, errUpdateChecksum):
			writeJSON(w, http.StatusBadGateway, decision)
		case errors.Is(err, errUpdateMissingAsset):
			writeJSON(w, http.StatusBadGateway, decision)
		default:
			writeJSON(w, http.StatusInternalServerError, decision)
		}
	})
	// POST /api/update/check is the status-strip tap: ask GitHub for the
	// latest release now instead of at the next daily check. It shares the
	// guards of /api/update (same origin, empty body, a paired device when
	// pairing is required). Each agent checks its own release; a dashboard
	// viewing another host asks that host through
	// POST /api/hosts/{id}/update/check. GitHub is asked at most once a minute
	// (updateCheckRequestGap); a tap inside that is answered from the last
	// ask, with asked false. 200 with the update status /api/status now
	// serves; 409 when the check is off or this is a dev build, neither of
	// which asks anything; 502 when GitHub could not be asked, with the
	// status it left.
	mux.HandleFunc("POST /api/update/check", func(w http.ResponseWriter, r *http.Request) {
		if !emptySameOriginPost(w, r, "the update check") {
			return
		}
		checker := state.UpdateChecker()
		if checker == nil {
			writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "update checker is not available"})
			return
		}
		// A check already asking GitHub can hold this one for its own
		// updateRequestTimeout before this one gets the answer.
		allowSlowResponse(w, updateCheckBudget+time.Second)
		ctx, cancel := context.WithTimeout(r.Context(), updateCheckBudget)
		defer cancel()
		status, asked, err := checker.CheckOnRequest(ctx)
		status.LastApply = lastUpdaterResult()
		answer := UpdateCheckAnswer{Asked: asked, Update: status}
		switch {
		case err == nil:
			writeJSON(w, http.StatusOK, answer)
		case errors.Is(err, errUpdateDisabled):
			answer.Error = "the update check is turned off"
			writeJSON(w, http.StatusConflict, answer)
		case errors.Is(err, errUpdateUnsupported):
			answer.Error = "a development build has no release to compare with"
			writeJSON(w, http.StatusConflict, answer)
		default:
			answer.Error = err.Error()
			writeJSON(w, http.StatusBadGateway, answer)
		}
	})
	registerAlertRoutes(mux, state)
	registerPairingRoutes(mux, state)
	mux.Handle("GET /", staticAssetHandler(staticSub))
	return securityHeaders(requireAllowedHost(state, requirePairing(state, mux))), nil
}

// UpdateCheckAnswer is the body of POST /api/update/check. Update has the
// shape of /api/status's update field, so the dashboard reads both the same
// way.
type UpdateCheckAnswer struct {
	// Asked is true when this request asked GitHub, false when it was
	// answered from a check made less than updateCheckRequestGap ago.
	Asked  bool         `json:"asked"`
	Update UpdateStatus `json:"update"`
	Error  string       `json:"error,omitempty"`
}

// emptySameOriginPost applies the guards the update routes share: a
// same-origin request whose body is empty, so nothing a caller sends steers
// what the agent does. It writes the refusal and returns false when one
// fails.
func emptySameOriginPost(w http.ResponseWriter, r *http.Request, what string) bool {
	if !sameOriginBrowserRequest(r) {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": what + " requires same-origin browser requests"})
		return false
	}
	r.Body = http.MaxBytesReader(w, r.Body, 8<<10)
	buffer := make([]byte, 1)
	if n, _ := r.Body.Read(buffer); n > 0 {
		writeJSON(w, http.StatusUnsupportedMediaType, map[string]string{"error": "request body must be empty"})
		return false
	}
	return true
}

// updateApplyBudget bounds POST /api/update: a two-minute download and the
// helper start on Windows, or the root updater taking the request on Linux.
// updateCheckBudget bounds POST /api/update/check: one GitHub ask, plus as long
// again when a check already under way has to finish first.
const (
	updateApplyBudget = updateDownloadTimeout + updateApplySpawnTimeout + 5*time.Second
	updateCheckBudget = 2*updateRequestTimeout + 5*time.Second
)

// allowSlowResponse lifts the server's 10-second WriteTimeout (serveAgent) for
// one response that may legitimately take longer, so the answer still reaches
// the dashboard. The update routes need it: past those 10 seconds the server
// dropped the connection, and the dashboard reported a failure for an update
// that was still under way. A recorder in tests has no deadline to set.
func allowSlowResponse(w http.ResponseWriter, budget time.Duration) {
	_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(budget))
}

func withPeerRegistry(state *RuntimeState, handle func(*peerRegistry, http.ResponseWriter, *http.Request)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		registry := state.PeerRegistry()
		if registry == nil {
			writeUnknownHost(w)
			return
		}
		handle(registry, w, r)
	}
}

func staticAssetHandler(static fs.FS) http.Handler {
	files := http.FileServer(http.FS(static))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-cache")
		// Go's built-in MIME table has no .woff2 and the host's (registry,
		// /etc/mime.types) may not either; FileServer keeps a type set here.
		if strings.HasSuffix(r.URL.Path, ".woff2") {
			w.Header().Set("Content-Type", "font/woff2")
		}
		files.ServeHTTP(w, r)
	})
}

// metricsCollectTimeout bounds a single metrics collection pass. Windows hosts
// running the LibreHardwareMonitor bridge plus GPU and CIM queries can need
// several seconds on a cold sample, so this is more generous than per-route
// health windows.
const metricsCollectTimeout = 8 * time.Second

// streamKeepaliveInterval bounds how long an idle SSE connection waits before a
// comment line is written. It keeps intermediaries (and Tailscale Serve) from
// dropping the connection and lets the server notice a dead client via the
// write error during quiet periods.
const streamKeepaliveInterval = 15 * time.Second

// streamWriteTimeout bounds one SSE write. The stream as a whole is unbounded
// (the connection-wide WriteTimeout is replaced per write, not extended once),
// but a single frame is a few KB and must still land inside this window. It is
// what lets the handler notice a peer that disappeared silently, return, and
// release its sampler subscription.
const streamWriteTimeout = 10 * time.Second

// writeSSE writes one Server-Sent Events "data:" frame. The payload is a single
// line of compact JSON (json.Marshal escapes any newlines inside strings), so a
// single data line followed by the blank-line terminator is a valid event.
func writeSSE(w io.Writer, data []byte) error {
	if _, err := io.WriteString(w, "data: "); err != nil {
		return err
	}
	if _, err := w.Write(data); err != nil {
		return err
	}
	_, err := io.WriteString(w, "\n\n")
	return err
}

const contentSecurityPolicy = "default-src 'self'; " +
	"connect-src 'self'; " +
	"img-src 'self' data:; " +
	"script-src 'self'; " +
	"style-src 'self' 'unsafe-inline'; " +
	"worker-src 'self'; " +
	"manifest-src 'self'; " +
	"object-src 'none'; " +
	"base-uri 'none'; " +
	"form-action 'none'; " +
	"frame-ancestors 'none'"

func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Security-Policy", contentSecurityPolicy)
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Frame-Options", "DENY")
		next.ServeHTTP(w, r)
	})
}

func sameOriginRequest(r *http.Request) bool {
	origin := strings.TrimSpace(r.Header.Get("Origin"))
	if origin == "" {
		return true
	}
	return sameOriginOriginMatchesRequest(r, origin)
}

func sameOriginBrowserRequest(r *http.Request) bool {
	origin := strings.TrimSpace(r.Header.Get("Origin"))
	if origin == "" {
		return false
	}
	return sameOriginOriginMatchesRequest(r, origin)
}

func sameOriginOriginMatchesRequest(r *http.Request, origin string) bool {
	parsed, err := url.Parse(origin)
	if err != nil || parsed.Scheme == "" || parsed.Host == "" {
		return false
	}
	if parsed.Scheme != "http" && parsed.Scheme != "https" {
		return false
	}
	originHosts := originHostVariants(parsed.Scheme, parsed.Host)
	for _, host := range requestHosts(r) {
		for _, requestHost := range originHostVariants(parsed.Scheme, host) {
			for _, originHost := range originHosts {
				if originHost == requestHost {
					return true
				}
			}
		}
	}
	return false
}

func originHostVariants(scheme, rawHost string) []string {
	host := strings.TrimSpace(rawHost)
	if host == "" {
		return nil
	}

	var variants []string
	add := func(value string) {
		value = strings.ToLower(strings.TrimSuffix(strings.TrimSpace(value), "."))
		if value == "" {
			return
		}
		for _, existing := range variants {
			if existing == value {
				return
			}
		}
		variants = append(variants, value)
	}

	add(host)
	if splitHost, port, err := net.SplitHostPort(host); err == nil {
		normalizedHost := normalizeOriginHost(splitHost)
		add(net.JoinHostPort(normalizedHost, port))
		if port == defaultPortForScheme(scheme) {
			add(normalizedHost)
		}
		return variants
	}

	normalizedHost := normalizeOriginHost(host)
	add(normalizedHost)
	if defaultPort := defaultPortForScheme(scheme); defaultPort != "" {
		add(net.JoinHostPort(normalizedHost, defaultPort))
	}
	return variants
}

func normalizeOriginHost(host string) string {
	return strings.TrimSuffix(strings.TrimPrefix(strings.TrimSuffix(strings.TrimSpace(host), "]"), "["), ".")
}

func defaultPortForScheme(scheme string) string {
	switch strings.ToLower(strings.TrimSpace(scheme)) {
	case "http":
		return "80"
	case "https":
		return "443"
	default:
		return ""
	}
}

func requestHosts(r *http.Request) []string {
	hosts := []string{}
	if host := strings.TrimSpace(r.Host); host != "" {
		hosts = append(hosts, host)
	}
	if !trustedForwardedHostSource(r.RemoteAddr) {
		return hosts
	}
	for _, forwardedHost := range r.Header.Values("X-Forwarded-Host") {
		for _, host := range strings.Split(forwardedHost, ",") {
			if trimmed := strings.TrimSpace(host); trimmed != "" {
				hosts = append(hosts, trimmed)
			}
		}
	}
	hosts = append(hosts, forwardedHeaderHosts(r.Header.Values("Forwarded"))...)
	return hosts
}

func forwardedHeaderHosts(values []string) []string {
	var hosts []string
	for _, value := range values {
		for _, element := range strings.Split(value, ",") {
			for _, pair := range strings.Split(element, ";") {
				key, rawValue, ok := strings.Cut(strings.TrimSpace(pair), "=")
				if !ok || !strings.EqualFold(strings.TrimSpace(key), "host") {
					continue
				}
				host := strings.TrimSpace(rawValue)
				if len(host) >= 2 && host[0] == '"' && host[len(host)-1] == '"' {
					host = strings.ReplaceAll(host[1:len(host)-1], `\"`, `"`)
				}
				if host != "" {
					hosts = append(hosts, host)
				}
			}
		}
	}
	return hosts
}

func trustedForwardedHostSource(remoteAddr string) bool {
	host := strings.TrimSpace(remoteAddr)
	if host == "" {
		return false
	}
	if parsedHost, _, err := net.SplitHostPort(host); err == nil {
		host = parsedHost
	}
	host = strings.TrimPrefix(strings.TrimSuffix(host, "]"), "[")
	if strings.EqualFold(host, "localhost") {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	data, err := json.Marshal(value)
	if err != nil {
		w.WriteHeader(http.StatusInternalServerError)
		_, _ = w.Write([]byte(`{"error":"json encode failed"}` + "\n"))
		return
	}
	w.WriteHeader(status)
	_, _ = w.Write(append(data, '\n'))
}
