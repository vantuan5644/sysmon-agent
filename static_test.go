package main

import (
	"bytes"
	"encoding/json"
	"image/png"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestPWAInstallMetadata(t *testing.T) {
	index, err := staticFS.ReadFile("static/index.html")
	if err != nil {
		t.Fatal(err)
	}
	indexHTML := string(index)
	for _, needle := range []string{
		`<link rel="manifest" href="/manifest.json">`,
		`<link rel="icon" href="/icon.svg" type="image/svg+xml">`,
		`<link rel="apple-touch-icon" sizes="180x180" href="/icon-180.png">`,
		`apple-mobile-web-app-capable`,
		`apple-mobile-web-app-title`,
		`id="agentMeta"`,
		`id="statusStrip" class="status-refresh" type="button" aria-label="Refresh metrics now"`,
		`class="status-row"`,
		`id="alertsChip" class="alerts-chip" type="button"`,
		`id="alertsChipCount"`,
		`id="alertsPanel" class="panel alerts-panel" role="button" tabindex="0" aria-label="Alert details" aria-expanded="false" aria-live="polite" hidden`,
		`id="alertsSummary"`,
		`id="alertsList"`,
		`id="issuesPanel" class="panel issues-panel" role="button" tabindex="0" aria-label="Issue details" aria-expanded="false" aria-live="polite" hidden`,
		`id="issuesSummary"`,
		`id="issuesList"`,
		`id="cpuCores" aria-live="polite"`,
		`id="cpuName" aria-live="polite"`,
		`id="gpuName" aria-live="polite"`,
		`id="memName" aria-live="polite"`,
		`id="netName" aria-live="polite"`,
		`id="memTrend" aria-hidden="true"`,
		`id="gpuTrend" aria-hidden="true"`,
		`id="netTrend" aria-hidden="true"`,
	} {
		if !strings.Contains(indexHTML, needle) {
			t.Fatalf("index.html missing %q", needle)
		}
	}

	manifestBytes, err := staticFS.ReadFile("static/manifest.json")
	if err != nil {
		t.Fatal(err)
	}
	var manifest struct {
		Name            string `json:"name"`
		ShortName       string `json:"short_name"`
		Description     string `json:"description"`
		ID              string `json:"id"`
		StartURL        string `json:"start_url"`
		Scope           string `json:"scope"`
		Display         string `json:"display"`
		Orientation     string `json:"orientation"`
		BackgroundColor string `json:"background_color"`
		ThemeColor      string `json:"theme_color"`
		Icons           []struct {
			Src   string `json:"src"`
			Sizes string `json:"sizes"`
			Type  string `json:"type"`
		} `json:"icons"`
	}
	if err := json.Unmarshal(manifestBytes, &manifest); err != nil {
		t.Fatal(err)
	}
	if manifest.Name == "" || manifest.ShortName == "" || manifest.Description == "" || manifest.Display != "standalone" {
		t.Fatalf("manifest has weak install metadata: %+v", manifest)
	}
	if manifest.ID != "/" || manifest.StartURL != "/" || manifest.Scope != "/" || manifest.Orientation != "any" {
		t.Fatalf("manifest navigation scope = id:%q start:%q scope:%q orientation:%q", manifest.ID, manifest.StartURL, manifest.Scope, manifest.Orientation)
	}
	if manifest.BackgroundColor != "#080b10" || manifest.ThemeColor != "#080b10" {
		t.Fatalf("manifest colors = %s/%s", manifest.BackgroundColor, manifest.ThemeColor)
	}

	requiredIcons := map[string]bool{
		"/icon.svg":     false,
		"/icon-180.png": false,
		"/icon-512.png": false,
	}
	for _, icon := range manifest.Icons {
		if _, ok := requiredIcons[icon.Src]; ok && icon.Sizes != "" && icon.Type != "" {
			requiredIcons[icon.Src] = true
		}
	}
	for src, ok := range requiredIcons {
		if !ok {
			t.Fatalf("manifest missing usable icon %s", src)
		}
	}
}

func TestPWAIconAssets(t *testing.T) {
	svg, err := staticFS.ReadFile("static/icon.svg")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(svg), "<svg") {
		t.Fatal("icon.svg is not an SVG")
	}

	for path, expectedSize := range map[string]int{
		"static/icon-180.png": 180,
		"static/icon-512.png": 512,
	} {
		data, err := staticFS.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		cfg, err := png.DecodeConfig(bytes.NewReader(data))
		if err != nil {
			t.Fatalf("%s is not a decodable PNG: %v", path, err)
		}
		if cfg.Width != expectedSize || cfg.Height != expectedSize {
			t.Fatalf("%s dimensions = %dx%d, want %dx%d", path, cfg.Width, cfg.Height, expectedSize, expectedSize)
		}
	}
}

func TestServiceWorkerCachingPolicy(t *testing.T) {
	data, err := staticFS.ReadFile("static/sw.js")
	if err != nil {
		t.Fatal(err)
	}
	sw := string(data)
	for _, needle := range []string{
		`const STATIC_CACHE = "sysmon-static-v188"`,
		`const STATIC_ASSET_SET = new Set(STATIC_ASSETS);`,
		`self.skipWaiting()`,
		`self.clients.claim()`,
		`if (isLiveEndpoint(url)) {`,
		`event.respondWith(fetch(event.request))`,
		`function isLiveEndpoint(url) {`,
		`return url.pathname.startsWith("/api/") || url.pathname === "/healthz" || url.pathname === "/readyz";`,
		`function shouldCacheStaticRequest(request, url, response) {`,
		`return request.method === "GET" && response.ok && STATIC_ASSET_SET.has(url.pathname);`,
		`caches.match(event.request)`,
		`event.request.mode === "navigate"`,
		`return caches.match("/")`,
		`return Response.error()`,
	} {
		if !strings.Contains(sw, needle) {
			t.Fatalf("service worker missing %q", needle)
		}
	}
}

func TestDashboardBuildTokenMatchesStaticAssets(t *testing.T) {
	status := newAgentStatus(NewMemoryRuntimeState(), nil, time.Time{})
	if status.DashboardBuild != dashboardBuild {
		t.Fatalf("status dashboard build = %q, want %q", status.DashboardBuild, dashboardBuild)
	}

	app, err := staticFS.ReadFile("static/app.js")
	if err != nil {
		t.Fatal(err)
	}
	sw, err := staticFS.ReadFile("static/sw.js")
	if err != nil {
		t.Fatal(err)
	}
	quotedBuild := `"` + dashboardBuild + `"`
	for path, body := range map[string]string{
		"static/app.js": string(app),
		"static/sw.js":  string(sw),
	} {
		if !strings.Contains(body, quotedBuild) {
			t.Fatalf("%s missing current dashboard build token %s", path, quotedBuild)
		}
	}
	if !strings.Contains(string(app), `const dashboardBuild = `+quotedBuild+`;`) {
		t.Fatalf("app.js dashboardBuild constant does not match %s", dashboardBuild)
	}
	if !strings.Contains(string(sw), `const STATIC_CACHE = `+quotedBuild+`;`) {
		t.Fatalf("service worker cache name does not match dashboard build %s", dashboardBuild)
	}
}

func TestDashboardReloadsWhenServiceWorkerUpdates(t *testing.T) {
	app, err := staticFS.ReadFile("static/app.js")
	if err != nil {
		t.Fatal(err)
	}
	appJS := string(app)
	for _, needle := range []string{
		`registerServiceWorker();`,
		`function registerServiceWorker() {`,
		`typeof navigator.serviceWorker.register !== "function"`,
		`typeof navigator.serviceWorker.addEventListener === "function"`,
		`navigator.serviceWorker.addEventListener("controllerchange", () => {`,
		`if (reloading) {`,
		`window.location.reload();`,
		`navigator.serviceWorker.register("/sw.js").catch(() => {});`,
	} {
		if !strings.Contains(appJS, needle) {
			t.Fatalf("app.js missing service-worker update behavior %q", needle)
		}
	}
}

func TestDashboardCanRecoverStaleStaticAssetsFromStatusStrip(t *testing.T) {
	app, err := staticFS.ReadFile("static/app.js")
	if err != nil {
		t.Fatal(err)
	}
	appJS := string(app)
	for _, needle := range []string{
		`staleDashboardBuild: "",`,
		`staticRefreshInFlight: false,`,
		`if (state.staleDashboardBuild) {`,
		"showTransientStatus(`Refreshing app ${state.staleDashboardBuild}`);",
		`refreshStaticAssets();`,
		`state.staleDashboardBuild = serverBuild && serverBuild !== dashboardBuild ? serverBuild : "";`,
		`tap status strip to refresh app or re-add Home Screen app`,
		`async function refreshStaticAssets() {`,
		// A stale shell self-heals instead of waiting for the user to discover
		// the status-strip tap — bounded to one attempt per server build, and
		// skipped entirely when the guard cannot be persisted, so it can never
		// become a reload loop.
		`maybeAutoRefreshStaleShell(serverBuild);`,
		`function maybeAutoRefreshStaleShell(serverBuild) {`,
		`autoShellRefreshKeyPrefix = "sysmon:auto-shell-refresh-"`,
		`if (readStoredBoolean(key)) {`,
		`writeStoredBoolean(key, true);`,
		`if (!readStoredBoolean(key)) {`,
		`state.autoShellRefreshAttempted = true;`,
		`stopVisibleTimers();`,
		`await unregisterSysmonServiceWorkers();`,
		`await deleteSysmonStaticCaches();`,
		`window.location.reload();`,
		`async function unregisterSysmonServiceWorkers() {`,
		`typeof serviceWorker.getRegistrations !== "function"`,
		`registration.unregister()`,
		`async function deleteSysmonStaticCaches() {`,
		`String(key).startsWith("sysmon-static-")`,
		`window.caches.delete(key)`,
	} {
		if !strings.Contains(appJS, needle) {
			t.Fatalf("app.js missing stale static asset recovery behavior %q", needle)
		}
	}
}

func TestDashboardUpdateBannerMatchesServerContract(t *testing.T) {
	// The update banner is rendered from /api/status -> {update, update_check_supported}.
	// Pin the JS / markup / CSS contract so the dashboard and the agent update.go
	// surface stay in lockstep: the panel ID, the apply + dismiss buttons, the
	// applying/error class names, the per-version localStorage dismissal key, and
	// the POST /api/update call shape.
	app, err := staticFS.ReadFile("static/app.js")
	if err != nil {
		t.Fatal(err)
	}
	appJS := string(app)
	for _, needle := range []string{
		`updatePanel`,
		`updateApplyBtn`,
		`updateDismissBtn`,
		`updateText`,
		`state.updateApplying`,
		`state.updateAvailable`,
		`state.updateLatestVersion`,
		`updateDismissedKeyPrefix = "sysmon:update-dismissed-"`,
		`renderUpdatePanel(status);`,
		`async function sendUpdate()`,
		`hostAPIPath("update"),`,
		`response.status === 202`,
		`update-applying`,
		`update-error`,
		`will reload automatically`,
		`function dismissUpdate()`,
		`$("updateApplyBtn").addEventListener("click", sendUpdate)`,
		`$("updateDismissBtn").addEventListener("click", dismissUpdate)`,
		// Build-channel badge, and the rule that a dev build gets no update UI
		// at all: it can never self-update (isVersionNewer returns false for an
		// unknown current version), so a banner or an update-failed warning
		// would be noise the user cannot act on.
		`renderAgentVersion(status);`,
		`function renderAgentVersion(status)`,
		`function isDevBuild()`,
		`state.agentChannel`,
		`releaseVersionPattern`,
		`is-release`,
		`is-dev`,
	} {
		if !strings.Contains(appJS, needle) {
			t.Fatalf("app.js missing update banner behavior %q", needle)
		}
	}

	// Both the panel render and the error render must bail out on a dev build.
	if strings.Count(appJS, "if (isDevBuild()) {") < 2 {
		t.Fatalf("app.js must suppress BOTH the update banner and the update-failed warning on a dev build; found %d isDevBuild() guards", strings.Count(appJS, "if (isDevBuild()) {"))
	}

	index, err := staticFS.ReadFile("static/index.html")
	if err != nil {
		t.Fatal(err)
	}
	indexHTML := string(index)
	for _, needle := range []string{
		`id="updatePanel"`,
		`id="updateText"`,
		`id="updateApplyBtn"`,
		`id="updateDismissBtn"`,
		`class="panel update-panel"`,
		`class="update-btn"`,
		`class="update-dismiss"`,
		`id="agentVersion"`,
		`class="agent-version"`,
		`id="buildToken"`,
		`class="build-badges"`,
	} {
		if !strings.Contains(indexHTML, needle) {
			t.Fatalf("index.html missing update banner markup %q", needle)
		}
	}

	css, err := staticFS.ReadFile("static/styles.css")
	if err != nil {
		t.Fatal(err)
	}
	cssText := string(css)
	for _, needle := range []string{
		`.agent-version`,
		`.agent-version.is-release`,
		`.agent-version.is-dev`,
		`.agent-version.build-token`,
		`.build-badges`,
		`.update-panel`,
		`.update-panel.update-applying`,
		`.update-panel.update-error`,
		`.update-btn`,
		`.update-dismiss`,
		`.update-actions`,
	} {
		if !strings.Contains(cssText, needle) {
			t.Fatalf("styles.css missing update banner style %q", needle)
		}
	}
}

func TestDashboardResumeShowsUpdatingUntilRefreshCompletes(t *testing.T) {
	app, err := staticFS.ReadFile("static/app.js")
	if err != nil {
		t.Fatal(err)
	}
	appJS := string(app)
	for _, needle := range []string{
		`if (state.paused) {`,
		`setConnectionState("paused", "Paused");`,
		`setConnectionState("loading", "Updating");`,
		`fetchMetrics();`,
	} {
		if !strings.Contains(appJS, needle) {
			t.Fatalf("app.js missing pause/resume updating state behavior %q", needle)
		}
	}
}

func TestDashboardShowsMetricSampleAge(t *testing.T) {
	app, err := staticFS.ReadFile("static/app.js")
	if err != nil {
		t.Fatal(err)
	}
	appJS := string(app)
	for _, needle := range []string{
		`lastMetricTimestampMS: 0,`,
		`lastCollectionDurationMS: null,`,
		`renderMetricTimestamp(metrics.timestamp, metrics.collection_duration_ms);`,
		`function renderMetricTimestamp(timestamp, durationMS) {`,
		`state.lastMetricTimestampMS = parsed;`,
		`state.lastCollectionDurationMS = normalizedDurationMS(durationMS);`,
		`function refreshMetricAge() {`,
		"const durationLabel = state.lastCollectionDurationMS === null ? \"\" : ` / ${formatDurationMS(state.lastCollectionDurationMS)}`;",
		"formatTime(state.lastMetricTimestampMS)} / ${formatSampleAge(state.lastMetricTimestampMS)}${durationLabel}",
		`function normalizedDurationMS(value) {`,
		`function formatDurationMS(milliseconds) {`,
		`function formatSampleAge(timestampMS) {`,
		`const ageSeconds = Math.max(0, Math.floor((nowMS() - timestampMS) / 1000));`,
		"return `${ageSeconds}s`;",
		"return `${ageMinutes}m`;",
	} {
		if !strings.Contains(appJS, needle) {
			t.Fatalf("app.js missing metric sample age behavior %q", needle)
		}
	}

	css, err := staticFS.ReadFile("static/styles.css")
	if err != nil {
		t.Fatal(err)
	}
	// The sample age changes length as it renders; a stable width keeps that
	// from reflowing the header (TestStatusStripWrapsInsteadOfOverlapping).
	if !strings.Contains(topLevelCSSRule(t, string(css), "#updatedAt"), `min-width: min(100%, 25ch);`) {
		t.Fatal("styles.css missing the stable-width rule for metric sample age")
	}
}

func TestDashboardStatusAndSettingsUseTimeouts(t *testing.T) {
	app, err := staticFS.ReadFile("static/app.js")
	if err != nil {
		t.Fatal(err)
	}
	appJS := string(app)
	for _, needle := range []string{
		`const metricsTimeoutMS = 4500;`,
		`const auxiliaryTimeoutMS = 5000;`,
		`const dashboardBuild = "sysmon-static-v188";`,
		`const clientCheckIntervalMS = 30000;`,
		`const clientCheckStaleAfterMS = clientCheckIntervalMS * 3;`,
		`const clientCheckDebounceMS = 500;`,
		`fetchWithTimeout(hostAPIPath("metrics"), { cache: "no-store" }, metricsTimeoutMS)`,
		`fetchWithTimeout(hostAPIPath("status"), { cache: "no-store" }, auxiliaryTimeoutMS)`,
		// Host-scoped routes go through hostAPIPath; for the local host it must
		// still resolve to the plain /api/<route> the agent has always served.
		"return state.hostID ? `/api/hosts/${encodeURIComponent(state.hostID)}/${route}` : `/api/${route}`;",
		`fetchWithTimeout("/api/settings", { cache: "no-store" }, auxiliaryTimeoutMS)`,
		`settingsInFlight: false,`,
		`if (status?.settings && !state.settingsInFlight) {`,
		`applySettings(status.settings);`,
		`clearSettingsFetchIssue();`,
		`clientCheckAgeLabel(statusProofClientCheck(status))`,
		`function clientCheckAgeLabel(clientCheck) {`,
		`function statusProofClientCheck(status) {`,
		`return status?.device_client_check?.seen ? status.device_client_check : status?.client_check;`,
		`function clientCheckLastSeenTimeMS(clientCheck) {`,
		`const requestOptions = { ...options };`,
		`typeof window.AbortController === "function"`,
		`requestOptions.signal = controller.signal;`,
		`response = await Promise.race([`,
		`controller.abort();`,
		`new Promise((_, reject) => {`,
		`reject(new Error("Request timed out"))`,
		`document.addEventListener("visibilitychange", handleVisibilityChange);`,
		`window.addEventListener("online", refreshVisibleDashboard);`,
		`window.addEventListener("offline", markDashboardOffline);`,
		`window.addEventListener("pagehide", handlePageHide);`,
		`window.addEventListener("pageshow", (event) => {`,
		`event?.persisted`,
		`window.addEventListener("resize", scheduleClientCheck);`,
		`window.addEventListener("orientationchange", scheduleClientCheck);`,
		`function refreshVisibleDashboard() {`,
		`function handleVisibilityChange() {`,
		`sendClientCheckBeacon();`,
		`function markDashboardOffline() {`,
		`setConnectionState("bad", "Offline");`,
		`function scheduleClientCheckPolling() {`,
		`function scheduleClientCheck() {`,
		`function shouldSendClientCheck() {`,
		`return document.visibilityState === "visible";`,
		`function refreshNow() {`,
		`const clientCheck = sendClientCheck({ interaction: "status_strip_tap" });`,
		`showTransientStatus(updateCheck ? "Checking for updates" : "Refreshing");`,
		`Promise.allSettled([clientCheck, metrics, updateCheck]).then(([clientCheckResult, , updateResult]) => {`,
		`hostAPIPath("update/check"),`,
		`updateCheckTimeoutMS,`,
		`clientCheckResult.value`,
		`function sendClientCheck(options = {}) {`,
		`clientCheckPayload(options)`,
		`function sendClientCheckBeacon() {`,
		`navigator.sendBeacon("/api/client-check", blob)`,
		`fetchWithTimeout("/api/client-check", {`,
		`if (!response.ok) {`,
		`throw new Error(` + "`HTTP ${response.status}`" + `);`,
		`accepted = await response.json();`,
		`function acceptedClientCheckModeLabel(clientCheck) {`,
		`const displayMode = String(clientCheck?.display_mode || "").trim();`,
		`return clientModeLabel(displayMode);`,
		`return false;`,
		"showTransientStatus(`Client check sent (${acceptedClientCheckModeLabel(clientCheckResult.value)})`);",
		`function clientCheckPayload(options = {}) {`,
		`dashboard_build: dashboardBuild,`,
		`const interaction = String(options.interaction || "").trim();`,
		`payload.interaction = interaction;`,
		`viewport_width: positiveInteger(window.innerWidth),`,
		`screen_width: positiveInteger(window.screen?.width),`,
		`screen_height: positiveInteger(window.screen?.height),`,
		`touch_points: positiveInteger(navigator.maxTouchPoints),`,
		`display_mode: displayMode,`,
		`standalone: displayMode === "standalone",`,
		`orientation: currentOrientation(),`,
		`function currentDisplayMode() {`,
		`function clientModeLabel(displayMode) {`,
		`return "app";`,
		`return "web";`,
		`function currentOrientation() {`,
		`const response = await fetchWithTimeout("/api/settings", {`,
		`}, auxiliaryTimeoutMS);`,
	} {
		if !strings.Contains(appJS, needle) {
			t.Fatalf("app.js missing timeout-backed dashboard request %q", needle)
		}
	}
}

func TestDashboardPersistsWakePreferenceLocally(t *testing.T) {
	app, err := staticFS.ReadFile("static/app.js")
	if err != nil {
		t.Fatal(err)
	}
	appJS := string(app)
	for _, needle := range []string{
		`const wakePreferenceKey = "sysmon:wake-wanted";`,
		`restoreWakePreference();`,
		`function restoreWakePreference() {`,
		`readStoredBoolean(wakePreferenceKey)`,
		`function readStoredBoolean(key) {`,
		`window.localStorage?.getItem(key) === "1"`,
		`function writeStoredBoolean(key, value) {`,
		`window.localStorage?.setItem(key, value ? "1" : "0")`,
		`writeStoredBoolean(wakePreferenceKey, state.wakeWanted);`,
		`writeStoredBoolean(wakePreferenceKey, false);`,
	} {
		if !strings.Contains(appJS, needle) {
			t.Fatalf("app.js missing local wake preference behavior %q", needle)
		}
	}
}

func TestDashboardSkipsHiddenIntervalPolling(t *testing.T) {
	app, err := staticFS.ReadFile("static/app.js")
	if err != nil {
		t.Fatal(err)
	}
	appJS := string(app)
	for _, needle := range []string{
		`syncVisibleTimers();`,
		`window.addEventListener("pagehide", handlePageHide);`,
		`if (event?.persisted) {`,
		`function syncVisibleTimers() {`,
		`function stopVisibleTimers() {`,
		`clearDashboardInterval("timer");`,
		`clearDashboardInterval("statusTimer");`,
		`clearDashboardInterval("staleTimer");`,
		`clearDashboardInterval("clientCheckTimer");`,
		`clearDashboardTimeout("clientCheckDebounceTimer");`,
		`function handlePageHide() {`,
		`if (shouldPollMetrics()) {`,
		`function shouldPollMetrics() {`,
		`return !state.paused && document.visibilityState === "visible";`,
		`if (shouldPollStatus()) {`,
		`function shouldPollStatus() {`,
		`return document.visibilityState === "visible";`,
	} {
		if !strings.Contains(appJS, needle) {
			t.Fatalf("app.js missing hidden interval polling guard %q", needle)
		}
	}
}

func TestDashboardKeepsStaleStateDuringRefresh(t *testing.T) {
	app, err := staticFS.ReadFile("static/app.js")
	if err != nil {
		t.Fatal(err)
	}
	appJS := string(app)
	for _, needle := range []string{
		`if (state.lastMetricsAtMS === 0 || state.connectionKind === "bad") {`,
		`setConnectionState("loading", "Updating");`,
		`setConnectionState("warn", "Stale");`,
	} {
		if !strings.Contains(appJS, needle) {
			t.Fatalf("app.js missing stale refresh state behavior %q", needle)
		}
	}
}

func TestDashboardUnavailableGaugesUseMutedRing(t *testing.T) {
	app, err := staticFS.ReadFile("static/app.js")
	if err != nil {
		t.Fatal(err)
	}
	appJS := string(app)
	for _, needle := range []string{
		`if (metric.available) {`,
		`gauge.style.setProperty("--p", gaugeValue);`,
		`gauge.style.setProperty("--c", colorFor(gaugeValue, warnThreshold));`,
		`} else {`,
		`gauge.style.setProperty("--p", 100);`,
		`gauge.style.setProperty("--c", "#394656");`,
	} {
		if !strings.Contains(appJS, needle) {
			t.Fatalf("app.js missing unavailable gauge muted ring behavior %q", needle)
		}
	}
}

func TestDashboardRendersCollectorIssuesPanel(t *testing.T) {
	app, err := staticFS.ReadFile("static/app.js")
	if err != nil {
		t.Fatal(err)
	}
	appJS := string(app)
	for _, needle := range []string{
		`issuesExpanded: false,`,
		`issueMessages: [],`,
		`clientIssueMessages: [],`,
		`displayIssueMessages: [],`,
		`metricIssueMessages: [],`,
		`settingsIssueMessages: [],`,
		`statusIssueMessages: [],`,
		`const collapsedIssueLimit = 5;`,
		`$("issuesPanel").addEventListener("click", toggleIssuesPanel);`,
		`$("issuesPanel").addEventListener("keydown", handleIssuesPanelKeydown);`,
		`renderStatusIssues(status);`,
		`function renderStatusIssues(status) {`,
		`dashboard build stale: app ${dashboardBuild}, server ${serverBuild}; tap status strip to refresh app or re-add Home Screen app`,
		`latest client check stale: client ${clientBuild}, app ${dashboardBuild}; reload or re-add Home Screen app`,
		`latest device check stale: client ${deviceBuild}, app ${dashboardBuild}; reload or re-add Home Screen app`,
		`latest ${proofLabel} check stale: seen ${formatSampleAge(clientCheckLastSeenMS)} ago; tap status strip to refresh client check`,
		`renderDisplayModeIssues();`,
		`function renderDisplayModeIssues() {`,
		`function shouldWarnAboutDisplayMode(displayMode) {`,
		`function isMobileClient() {`,
		"`Display is in ${clientModeLabel(displayMode)} mode; open the installed Home Screen app for final monitor verification`",
		`renderStatusError(error);`,
		`function renderStatusError(error) {`,
		"`status unavailable: ${message || \"request failed\"}`",
		`renderCollectionErrors(metrics.collection_errors);`,
		`function renderCollectionErrors(errors) {`,
		`state.metricIssueMessages = Array.isArray(errors)`,
		`renderMetricError(error);`,
		`function renderMetricError(error) {`,
		"`metrics unavailable: ${message || \"request failed\"}`",
		`clearClientCheckIssue();`,
		`function renderClientCheckError(error) {`,
		"`client check unavailable: ${message || \"request failed\"}`",
		`function renderIssuesPanel() {`,
		`...state.displayIssueMessages,`,
		`...state.settingsIssueMessages,`,
		`...state.clientIssueMessages,`,
		`...state.metricIssueMessages,`,
		`state.issueMessages = messages;`,
		`if (messages.length <= collapsedIssueLimit) {`,
		`panel.hidden = messages.length === 0;`,
		`panel.classList.toggle("expanded", state.issuesExpanded);`,
		`panel.setAttribute("aria-expanded", state.issuesExpanded ? "true" : "false");`,
		`const visibleMessages = state.issuesExpanded ? messages : messages.slice(0, collapsedIssueLimit);`,
		"summary.textContent = `${messages.length} issue${messages.length === 1 ? \"\" : \"s\"}`;",
		"list.append(issueRow(`${messages.length - collapsedIssueLimit} more`));",
		`function toggleIssuesPanel() {`,
		`state.issuesExpanded = !state.issuesExpanded;`,
		`function handleIssuesPanelKeydown(event) {`,
		`event.preventDefault();`,
		`function issueRow(message) {`,
		`row.className = "row issue-row";`,
	} {
		if !strings.Contains(appJS, needle) {
			t.Fatalf("app.js missing collector issues renderer %q", needle)
		}
	}
	if strings.Contains(appJS, `renderCollectionErrors(state.issueMessages);`) {
		t.Fatal("issues panel toggle must not feed combined status and metric issues back into metric issue state")
	}

	cssData, err := staticFS.ReadFile("static/styles.css")
	if err != nil {
		t.Fatal(err)
	}
	css := string(cssData)
	for _, needle := range []string{
		`.issues-panel {`,
		`border-color: #7a5c22;`,
		`.issues-panel[role="button"] {`,
		`touch-action: manipulation;`,
		`.issues-panel:focus-visible {`,
		`.issue-row {`,
		`color: var(--warn);`,
		`display: grid;`,
	} {
		if !strings.Contains(css, needle) {
			t.Fatalf("styles.css missing collector issues style %q", needle)
		}
	}
}

func TestDashboardRendersMetricAlertsPanel(t *testing.T) {
	app, err := staticFS.ReadFile("static/app.js")
	if err != nil {
		t.Fatal(err)
	}
	appJS := string(app)
	for _, needle := range []string{
		`alertsExpanded: false,`,
		`alertMessages: [],`,
		`$("alertsPanel").addEventListener("click", toggleAlertsPanel);`,
		`$("alertsPanel").addEventListener("keydown", handleAlertsPanelKeydown);`,
		`renderMetricAlerts(metrics);`,
		`function renderMetricAlerts(metrics) {`,
		`state.alertMessages = messages;`,
		"summary.textContent = `${messages.length} alert${messages.length === 1 ? \"\" : \"s\"}`;",
		`function metricAlertMessages(metrics) {`,
		`addPercentAlert(messages, ` + "`Disk ${label}`" + `, capacityPercent(disk.capacity), thresholdValue("disk_warn"));`,
		`if (isPrimaryCardTemperatureSensor(sensor.name)) {`,
		`addTemperatureAlert(messages, sensor.name || "sensor", numberMetric(sensor.celsius), thresholdValue("temp_warn_c"));`,
		`function isPrimaryCardTemperatureSensor(name) {`,
		`function addPercentAlert(messages, label, metric, threshold) {`,
		"messages.push(`${label} ${Math.round(metric.value)}% over ${threshold}%`);",
		`function addTemperatureAlert(messages, label, metric, threshold) {`,
		"messages.push(`${label} ${formatTemp(metric.value)} over ${formatTemp(threshold)}`);",
		`function toggleAlertsPanel() {`,
		`state.alertsExpanded = !state.alertsExpanded;`,
		`function renderMetricAlertsFromMessages(messages) {`,
		`function handleAlertsPanelKeydown(event) {`,
		`function alertRow(message) {`,
		`row.className = "row alert-row";`,
		`$("alertsChip").addEventListener("click", showAlertDetails);`,
		`function showAlertDetails() {`,
		`function syncAlertsChip(messages) {`,
		`function syncStatusPageEmpty() {`,
	} {
		if !strings.Contains(appJS, needle) {
			t.Fatalf("app.js missing metric alerts renderer %q", needle)
		}
	}

	cssData, err := staticFS.ReadFile("static/styles.css")
	if err != nil {
		t.Fatal(err)
	}
	css := string(cssData)
	for _, needle := range []string{
		`.alerts-panel,`,
		`.alerts-panel {`,
		`border-color: #7a3030;`,
		`.alerts-panel[role="button"],`,
		`touch-action: manipulation;`,
		`.alerts-panel:focus-visible,`,
		`.alert-row,`,
		`.alert-row {`,
		`color: var(--bad);`,
		`display: grid;`,
		`.status-row {`,
		`.alerts-chip {`,
		`.alerts-chip[hidden] {`,
	} {
		if !strings.Contains(css, needle) {
			t.Fatalf("styles.css missing metric alerts style %q", needle)
		}
	}
}

// TestAlertsPanelLivesOnTheStatusPage guards the structural decision that the
// alerts detail lives inside the Status page with the issues panel rather than in the fixed shell chrome above the pager. The
// shell is a definite height, so anything above the pager is subtracted from it
// on EVERY page: while the panel sat in the chrome, a hot drive or a warm board
// sensor permanently shrank the CPU/GPU/RAM/NET gauges by ~250px on a phone.
// What stays globally visible is the #alertsChip, which must stay outside the
// pager (it rides the status-strip row). If this test fails, someone hoisted the
// panel back into the chrome -- do not "fix" the test.
func TestAlertsPanelLivesOnTheStatusPage(t *testing.T) {
	index, err := staticFS.ReadFile("static/index.html")
	if err != nil {
		t.Fatal(err)
	}
	indexHTML := string(index)

	statusPage := strings.Index(indexHTML, `<section class="page" id="statusPage" aria-label="Status">`)
	alertsPanel := strings.Index(indexHTML, `id="alertsPanel"`)
	appsPage := strings.Index(indexHTML, `<section class="page" id="appsPage"`)
	if statusPage == -1 || alertsPanel == -1 || appsPage == -1 {
		t.Fatalf("index.html missing a structural anchor: statusPage=%d alertsPanel=%d appsPage=%d", statusPage, alertsPanel, appsPage)
	}
	if !(statusPage < alertsPanel && alertsPanel < appsPage) {
		t.Fatalf("#alertsPanel must live inside the Status page (statusPage@%d, alertsPanel@%d, appsPage@%d)", statusPage, alertsPanel, appsPage)
	}

	alertsChip := strings.Index(indexHTML, `id="alertsChip"`)
	pager := strings.Index(indexHTML, `<div id="pager"`)
	if alertsChip == -1 || pager == -1 {
		t.Fatalf("index.html missing the chip or the pager: alertsChip=%d pager=%d", alertsChip, pager)
	}
	if !(alertsChip < pager) {
		t.Fatalf("#alertsChip must stay outside the pager, on the status-strip row (alertsChip@%d, pager@%d)", alertsChip, pager)
	}
}

func TestDashboardSettingsFailuresShowTransientAndIssue(t *testing.T) {
	app, err := staticFS.ReadFile("static/app.js")
	if err != nil {
		t.Fatal(err)
	}
	appJS := string(app)
	for _, needle := range []string{
		`transientStatusTimer: null,`,
		`renderSettingsError("settings update failed", error, "update");`,
		`renderSettingsError("settings unavailable", error, "fetch");`,
		`function renderSettingsError(prefix, error, kind) {`,
		`state.settingsIssueKind = kind;`,
		"state.settingsIssueMessages = [`${prefix}: ${message || \"request failed\"}`];",
		`function clearSettingsIssue() {`,
		`state.settingsIssueKind = "";`,
		// A settings READ failure must retire itself once the status poll proves the
		// settings path is reachable -- fetchSettings runs only at load, so without
		// this a load-time race pinned "settings unavailable" for the whole session.
		// An update failure is NOT cleared this way; see CLAUDE.md.
		`function clearSettingsFetchIssue() {`,
		`if (state.settingsIssueKind !== "fetch") {`,
		`settingsIssueKind: "",`,
		`showTransientStatus(error.message ? ` + "`Settings failed: ${error.message}`" + ` : "Settings failed");`,
		`function showTransientStatus(text) {`,
		`$("statusText").textContent = state.connectionText || "Updating";`,
		`function clearTransientStatus() {`,
		`clearTransientStatus();`,
		`state.connectionKind = kind;`,
		`state.connectionText = text;`,
	} {
		if !strings.Contains(appJS, needle) {
			t.Fatalf("app.js missing transient settings failure behavior %q", needle)
		}
	}
}

func TestDashboardSettingsUpdatesAreOptimistic(t *testing.T) {
	app, err := staticFS.ReadFile("static/app.js")
	if err != nil {
		t.Fatal(err)
	}
	appJS := string(app)
	for _, needle := range []string{
		`async function updateSettings(update, interaction = "") {`,
		`state.settingsInFlight = true;`,
		`const previousSettings = state.settings;`,
		`const optimisticSettings = mergeSettings(state.settings, update);`,
		`function mergeSettings(base, update) {`,
		`applySettings(optimisticSettings);`,
		`sendSettingsInteraction(interaction);`,
		`function sendSettingsInteraction(interaction) {`,
		`sendClientCheck({ interaction });`,
		`applySettings(previousSettings);`,
		`fetchSettings({ clearIssueOnSuccess: false });`,
		`} finally {`,
		`state.settingsInFlight = false;`,
	} {
		if !strings.Contains(appJS, needle) {
			t.Fatalf("app.js missing optimistic settings update behavior %q", needle)
		}
	}
}

func TestDashboardWakeLockUnavailableClearsWantedState(t *testing.T) {
	app, err := staticFS.ReadFile("static/app.js")
	if err != nil {
		t.Fatal(err)
	}
	appJS := string(app)
	for _, needle := range []string{
		`if (!("wakeLock" in navigator)) {`,
		`state.wakeWanted = false;`,
		`const lock = state.wakeLock;`,
		`state.wakeLock = null;`,
		`setWakeButtonIdle();`,
		`await lock.release();`,
		`const lock = await navigator.wakeLock.request("screen");`,
		`lock.addEventListener("release", () => handleWakeLockRelease(lock));`,
		`function handleWakeLockRelease(lock) {`,
		`if (state.wakeLock !== lock) {`,
		`if (!state.wakeWanted) {`,
		`setIconButton(button, "wake", "Wake lock retrying");`,
		`if (document.visibilityState === "visible") {`,
		`requestWakeLock();`,
		`setIconButton(button, "close", "Wake lock unavailable");`,
		`setIconButton(button, "close", "Wake lock denied");`,
		`setPressed(button, false);`,
	} {
		if !strings.Contains(appJS, needle) {
			t.Fatalf("app.js missing wake lock unavailable handling %q", needle)
		}
	}
}

func TestDashboardRowsWrapLongDegradedDetails(t *testing.T) {
	data, err := staticFS.ReadFile("static/styles.css")
	if err != nil {
		t.Fatal(err)
	}
	css := string(data)
	for _, needle := range []string{
		`.row > :first-child {`,
		`min-width: 0;`,
		`.alert-row,`,
		`.issue-row {`,
		`grid-template-columns: minmax(0, 1fr);`,
		`line-height: 1.25;`,
		`overflow-wrap: anywhere;`,
	} {
		if !strings.Contains(css, needle) {
			t.Fatalf("styles.css missing long degraded detail wrapping rule %q", needle)
		}
	}
}

func TestDashboardSuppressesAccidentalDeviceGestures(t *testing.T) {
	data, err := staticFS.ReadFile("static/styles.css")
	if err != nil {
		t.Fatal(err)
	}
	css := string(data)
	for _, needle := range []string{
		`overscroll-behavior: none;`,
		`-webkit-tap-highlight-color: transparent;`,
		`-webkit-user-select: none;`,
		`user-select: none;`,
	} {
		if !strings.Contains(css, needle) {
			t.Fatalf("styles.css missing device gesture guard %q", needle)
		}
	}
}

func TestDashboardUsesInstalledAppViewport(t *testing.T) {
	index, err := staticFS.ReadFile("static/index.html")
	if err != nil {
		t.Fatal(err)
	}
	indexHTML := string(index)
	for _, needle := range []string{
		`viewport-fit=cover`,
		`apple-mobile-web-app-status-bar-style`,
		`apple-mobile-web-app-capable`,
	} {
		if !strings.Contains(indexHTML, needle) {
			t.Fatalf("index.html missing installed-app viewport metadata %q", needle)
		}
	}

	data, err := staticFS.ReadFile("static/styles.css")
	if err != nil {
		t.Fatal(err)
	}
	css := string(data)
	for _, needle := range []string{
		`--pad-x: 12px;`,
		`min-height: 100svh;`,
		`env(safe-area-inset-right)`,
		`env(safe-area-inset-left)`,
		`@supports (min-height: 100dvh)`,
		`min-height: 100dvh;`,
	} {
		if !strings.Contains(css, needle) {
			t.Fatalf("styles.css missing installed-app viewport rule %q", needle)
		}
	}
}

func TestDashboardControlsExposePressedState(t *testing.T) {
	index, err := staticFS.ReadFile("static/index.html")
	if err != nil {
		t.Fatal(err)
	}
	indexHTML := string(index)
	for _, needle := range []string{
		`id="dimBtn" class="button" type="button" aria-label="Dim mode" aria-pressed="false"`,
		`id="shiftBtn" class="button" type="button" aria-label="Screen shift mode" aria-pressed="false"`,
		`id="wakeBtn" class="button" type="button" aria-label="Keep screen awake" aria-pressed="false"`,
		`id="pauseBtn" class="button" type="button" aria-label="Pause updates" aria-pressed="false"`,
		`id="micCtl" class="control-btn" type="button" data-control="mic_mute" aria-pressed="false"`,
		`id="volumeCtl" class="control-btn" type="button" data-control="volume_mute" aria-pressed="false"`,
	} {
		if !strings.Contains(indexHTML, needle) {
			t.Fatalf("index.html missing pressed-state control markup %q", needle)
		}
	}

	app, err := staticFS.ReadFile("static/app.js")
	if err != nil {
		t.Fatal(err)
	}
	appJS := string(app)
	for _, needle := range []string{
		`function setPressed(button, pressed) {`,
		`button.classList.toggle("active", pressed);`,
		`button.setAttribute("aria-pressed", pressed ? "true" : "false");`,
		`setPressed(button, muted);`,
		`setPressed(button, state.paused);`,
	} {
		if !strings.Contains(appJS, needle) {
			t.Fatalf("app.js missing pressed-state sync %q", needle)
		}
	}
}

// Warn thresholds moved off the touch UI onto host config (CLI flags / env), but
// the threshold *values* still flow through settings into gauge/sparkline/alert
// coloring. This guards that plumbing without the removed stepper UI.
func TestDashboardThresholdValuesDriveColoring(t *testing.T) {
	app, err := staticFS.ReadFile("static/app.js")
	if err != nil {
		t.Fatal(err)
	}
	appJS := string(app)
	for _, needle := range []string{
		`const defaultThresholds = {`,
		`const thresholdTargets = [`,
		`function mergeSettings(base, update) {`,
		`next.thresholds = { ...(base.thresholds || defaultThresholds), ...update.thresholds };`,
		`thresholds: normalizeThresholds(settings?.thresholds),`,
		`function normalizeThresholds(thresholds) {`,
		`function thresholdValue(key) {`,
		`function colorFor(percent, warnThreshold = defaultThresholds.cpu_warn) {`,
	} {
		if !strings.Contains(appJS, needle) {
			t.Fatalf("app.js missing threshold value plumbing %q", needle)
		}
	}

	// The removed stepper UI must be fully gone.
	for _, absent := range []string{
		`thresholdTargetIndex`,
		`thresholdTargetBtn`,
		`thresholdDownBtn`,
		`thresholdUpBtn`,
		`function syncThresholdControls(`,
		`function stepActiveThreshold(`,
		`"settings_threshold"`,
	} {
		if strings.Contains(appJS, absent) {
			t.Fatalf("app.js still references removed threshold UI %q", absent)
		}
	}
}

// The top toolbar exposes host-control buttons (mic mute, camera, media
// play/pause, speaker mute, lock screen) wired by fixed id to /api/control.
func TestDashboardHostControlButtons(t *testing.T) {
	index, err := staticFS.ReadFile("static/index.html")
	if err != nil {
		t.Fatal(err)
	}
	indexHTML := string(index)
	for _, needle := range []string{
		`id="micCtl" class="control-btn" type="button" data-control="mic_mute"`,
		`id="cameraCtl" class="control-btn" type="button" data-control="camera_toggle"`,
		`id="mediaCtl" class="control-btn" type="button" data-control="media_toggle"`,
		`id="volumeCtl" class="control-btn" type="button" data-control="volume_mute"`,
		`id="lockCtl" class="control-btn" type="button" data-control="lock_screen"`,
		`<span class="control-label" id="micCtlLabel">Mic</span>`,
		`<span class="control-glyph" id="volumeCtlGlyph" aria-hidden="true"><svg class="icon"><use href="#icon-speaker"></use></svg></span>`,
		`<span class="control-label" id="volumeCtlLabel">Speaker</span>`,
	} {
		if !strings.Contains(indexHTML, needle) {
			t.Fatalf("index.html missing host control markup %q", needle)
		}
	}
	if strings.Index(indexHTML, `class="host-controls"`) > strings.Index(indexHTML, `id="pager"`) {
		t.Fatal("host controls must precede the pager")
	}
	// The removed refresh + threshold rows must be gone.
	for _, absent := range []string{`data-interval=`, `threshold-row`, `class="segment`} {
		if strings.Contains(indexHTML, absent) {
			t.Fatalf("index.html still references removed toolbar markup %q", absent)
		}
	}

	app, err := staticFS.ReadFile("static/app.js")
	if err != nil {
		t.Fatal(err)
	}
	appJS := string(app)
	for _, needle := range []string{
		`const controlButtonIDs = {`,
		`mic_mute: "micCtl",`,
		`camera_toggle: "cameraCtl",`,
		`media_toggle: "mediaCtl",`,
		`volume_mute: "volumeCtl",`,
		`lock_screen: "lockCtl",`,
		`button.addEventListener("click", () => sendControl(action, button));`,
		`async function sendControl(action, button) {`,
		`fetchWithTimeout(`,
		`hostAPIPath("control"),`,
		`body: JSON.stringify({ action }),`,
		`function applyControlCapabilities(controls) {`,
		`button.disabled = !available.has(action);`,
		`applyControlCapabilities(status?.controls);`,
		`setIcon($("volumeCtlGlyph"), muted ? "speaker-muted" : "speaker");`,
	} {
		if !strings.Contains(appJS, needle) {
			t.Fatalf("app.js missing host control behavior %q", needle)
		}
	}

	css, err := staticFS.ReadFile("static/styles.css")
	if err != nil {
		t.Fatal(err)
	}
	cssText := string(css)
	for _, needle := range []string{
		`.control-btn {`,
		`.control-glyph {`,
		`.control-label {`,
		`.control-btn:disabled {`,
		`.host-controls {`,
		`@media (prefers-reduced-motion: reduce)`,
	} {
		if !strings.Contains(cssText, needle) {
			t.Fatalf("styles.css missing host control style %q", needle)
		}
	}
}

func TestCoarsePointerControlsHaveUsableTouchTargets(t *testing.T) {
	data, err := staticFS.ReadFile("static/styles.css")
	if err != nil {
		t.Fatal(err)
	}
	css := string(data)
	for _, needle := range []string{
		`@media (pointer: coarse) {`,
		`--top-action-size: 32px;`,
		`min-height: var(--top-action-size);`,
		`width: 40px;`,
		`min-width: 40px;`,
		`min-height: 40px;`,
		`.metric-card {`,
		`min-height: 118px;`,
	} {
		if !strings.Contains(css, needle) {
			t.Fatalf("styles.css missing coarse pointer touch rule %q", needle)
		}
	}
}

func TestNarrowDeviceHeaderKeepsHostnameUsable(t *testing.T) {
	data, err := staticFS.ReadFile("static/styles.css")
	if err != nil {
		t.Fatal(err)
	}
	css := string(data)
	for _, needle := range []string{
		`@media (max-width: 480px) {`,
		`.topbar {`,
		// The name takes what its two platform lines need, up to 55%, once
		// the status strip has its 140px.
		`grid-template-columns: fit-content(55%) minmax(140px, 1fr);`,
		`grid-row: 1 / 3;`,
		`.top-actions {`,
		`grid-column: 2;`,
		`grid-template-columns: repeat(4, var(--top-action-size));`,
		`min-width: 0;`,
	} {
		if !strings.Contains(css, needle) {
			t.Fatalf("styles.css missing narrow device header rule %q", needle)
		}
	}

	const (
		statusColumnPX = 140
		buttonGapPX    = 4 * 3
		buttonCount    = 4
		buttonWidthPX  = 32
	)
	buttonsWidth := buttonCount*buttonWidthPX + buttonGapPX
	if buttonsWidth > statusColumnPX {
		t.Fatalf("narrow header controls need %dpx but only have %dpx", buttonsWidth, statusColumnPX)
	}
}

func TestDashboardFontSizesAvoidViewportUnits(t *testing.T) {
	data, err := staticFS.ReadFile("static/styles.css")
	if err != nil {
		t.Fatal(err)
	}
	for _, line := range strings.Split(string(data), "\n") {
		trimmed := strings.TrimSpace(line)
		if !strings.HasPrefix(trimmed, "font-size:") {
			continue
		}
		for _, unit := range []string{"vw", "vh", "vmin", "vmax"} {
			if strings.Contains(trimmed, unit) {
				t.Fatalf("font-size uses viewport unit %q: %s", unit, trimmed)
			}
		}
	}
}

func TestNarrowDeviceMetricCardsFitFourAcross(t *testing.T) {
	data, err := staticFS.ReadFile("static/styles.css")
	if err != nil {
		t.Fatal(err)
	}
	css := string(data)
	for _, needle := range []string{
		`@media (max-width: 360px) {`,
		`.metric-card {`,
		`padding: 6px 4px 5px;`,
		`.gauge {`,
		`min-width: 0;`,
	} {
		if !strings.Contains(css, needle) {
			t.Fatalf("styles.css missing narrow device layout rule %q", needle)
		}
	}

	const (
		viewportWidthPX     = 320
		shellPaddingPX      = 10 * 2
		gridGapPX           = 7 * 3
		cardHorizontalPadPX = 4 * 2
		gaugeMinWidthPX     = 54
		columnCount         = 4
	)
	contentWidth := viewportWidthPX - shellPaddingPX
	cardWidth := (contentWidth - gridGapPX) / columnCount
	requiredWidth := gaugeMinWidthPX + cardHorizontalPadPX
	if requiredWidth > cardWidth {
		t.Fatalf("narrow metric card needs %dpx but only has %dpx", requiredWidth, cardWidth)
	}
}

func TestLandscapeDeviceFillsViewportWithGauges(t *testing.T) {
	data, err := staticFS.ReadFile("static/styles.css")
	if err != nil {
		t.Fatal(err)
	}
	css := string(data)
	// In landscape the dashboard becomes a flex column whose gauge row grows to
	// fill the viewport height, the circles scale off the short side, and the
	// host controls take up less room in the fixed area above it.
	for _, needle := range []string{
		`@media (orientation: landscape) and (max-height: 500px) {`,
		`flex-direction: column;`,
		`flex: 1 1 auto;`,
		`width: min(21vw, 172px, max(0px, calc(100cqh - 110px)));`,
		`min-width: 0;`,
		`.host-controls {`,
		`min-height: 32px;`,
	} {
		if !strings.Contains(css, needle) {
			t.Fatalf("styles.css missing landscape device layout rule %q", needle)
		}
	}
}

func TestDashboardPreventsDeviceTextInflation(t *testing.T) {
	data, err := staticFS.ReadFile("static/styles.css")
	if err != nil {
		t.Fatal(err)
	}
	css := string(data)
	for _, needle := range []string{
		`-webkit-text-size-adjust: 100%;`,
		`text-size-adjust: 100%;`,
	} {
		if !strings.Contains(css, needle) {
			t.Fatalf("styles.css missing device text sizing guard %q", needle)
		}
	}
}

// TestHiddenElementsAreActuallyHidden catches a whole class of bug that the JS
// verifiers structurally cannot: they assert on the `hidden` *property* against
// a stub DOM with no CSS, so an element can report hidden===true while being
// fully visible in a real browser.
//
// The cause is CSS precedence. `hidden` works by way of a UA rule
// (`[hidden] { display: none }`) that any author `display` declaration
// outranks. `.update-panel { display: flex }` shipped exactly this way: the
// update banner was permanently on screen showing its "--" placeholder, with no
// way to dismiss it, and every test still passed.
//
// So: for every element in index.html carrying a `hidden` attribute, if its
// class sets `display`, that class must also carry a `[hidden]` override.
func TestHiddenElementsAreActuallyHidden(t *testing.T) {
	index, err := staticFS.ReadFile("static/index.html")
	if err != nil {
		t.Fatal(err)
	}
	css, err := staticFS.ReadFile("static/styles.css")
	if err != nil {
		t.Fatal(err)
	}
	cssText := string(css)

	// Elements written as `<tag ... class="a b" ... hidden>`. Match the bare
	// boolean attribute only: `\bhidden\b` also matches inside `aria-hidden`
	// (the hyphen is a word boundary), which is a different thing entirely --
	// it affects the accessibility tree, not `display`.
	tagRe := regexp.MustCompile(`(?s)<[a-zA-Z]+[^>]*\shidden[\s>/=][^>]*>`)
	classRe := regexp.MustCompile(`class="([^"]*)"`)
	for _, tag := range tagRe.FindAllString(string(index), -1) {
		classMatch := classRe.FindStringSubmatch(tag)
		if classMatch == nil {
			continue
		}
		for _, class := range strings.Fields(classMatch[1]) {
			// Does any rule for this class set `display`?
			declRe := regexp.MustCompile(`(?s)\.` + regexp.QuoteMeta(class) + `\s*\{[^}]*\bdisplay\s*:`)
			if !declRe.MatchString(cssText) {
				continue
			}
			// Then it must also neutralise itself when hidden.
			overrideRe := regexp.MustCompile(`(?s)\.` + regexp.QuoteMeta(class) + `\[hidden\]\s*\{[^}]*\bdisplay\s*:\s*none`)
			if !overrideRe.MatchString(cssText) {
				t.Errorf("element with the hidden attribute uses .%s, which sets `display` but has no `.%s[hidden] { display: none }` override; `hidden` will not hide it in a real browser", class, class)
			}
		}
	}
}

// TestAIUsagePageHasProviderColumnsAndOneTokenChart pins the AI page's shape:
// a column per provider and one stacked seven-day chart shared by all of them.
func TestAIUsagePageHasProviderColumnsAndOneTokenChart(t *testing.T) {
	index, err := staticFS.ReadFile("static/index.html")
	if err != nil {
		t.Fatal(err)
	}
	for _, needle := range []string{
		`id="quotaPage" aria-label="AI usage"`,
		`id="claudeUsage"`,
		`id="codexUsage"`,
		`id="geminiUsage"`,
		`id="tokenHistory"`,
		`id="tokenChart"`,
		`id="tokenDayDetail"`,
		`id="claudeTokenLegend"`,
		`id="codexTokenLegend"`,
		`id="geminiTokenLegend"`,
		`id="quotaPageButton" class="page-link" type="button" aria-controls="quotaPage" aria-label="AI usage"`,
	} {
		if !strings.Contains(string(index), needle) {
			t.Fatalf("index.html missing AI usage markup %q", needle)
		}
	}

	app, err := staticFS.ReadFile("static/app.js")
	if err != nil {
		t.Fatal(err)
	}
	for _, needle := range []string{
		`fetchCodexUsage();`,
		`fetchWithTimeout(hostAPIPath("codex-usage")`,
		`fetchGeminiUsage();`,
		`fetchWithTimeout(hostAPIPath("gemini-usage")`,
		`function renderTokenChart(`,
		`payload.token_days`,
		`function quotaRowUnused(`,
		`function selectTokenDay(`,
		`fetchQuota();`,
	} {
		if !strings.Contains(string(app), needle) {
			t.Fatalf("app.js missing AI usage behavior %q", needle)
		}
	}
}

func TestMobileStatusMetadataRemainsVisible(t *testing.T) {
	data, err := staticFS.ReadFile("static/styles.css")
	if err != nil {
		t.Fatal(err)
	}
	css := string(data)
	if strings.Contains(css, "#agentMeta {\n    display: none;") {
		t.Fatal("mobile CSS hides agent status metadata")
	}
	// The point of the layout is that the metadata gets its own full-width line
	// rather than being squeezed (or hidden) next to the state and timestamp. The
	// strip is a wrapping flex row, so that line is the metadata's 100% basis,
	// and its order puts it after the time at every width.
	meta := topLevelCSSRule(t, css, "#agentMeta")
	for _, decl := range []string{`order: 1;`, `flex: 1 1 100%;`} {
		if !strings.Contains(meta, decl) {
			t.Fatalf("#agentMeta must take a full-width last line of the status strip; missing %q in %q", decl, meta)
		}
	}
	for _, needle := range []string{
		`.status-dot.warn {`,
		`.status-dot.paused {`,
		`.status-refresh:focus-visible {`,
		`touch-action: manipulation;`,
	} {
		if !strings.Contains(css, needle) {
			t.Fatalf("styles.css missing mobile status metadata rule %q", needle)
		}
	}
}

// The status strip once put the state, build badges and sample time in fixed
// grid columns of one row. A version longer than "0.2.0" ("release 0.2.1-qr",
// a git-describe build) then left them no room: the time was drawn over the
// badges on desktop and the badges ran past the screen edge on a phone. The
// strip must wrap instead, and must not fix it by clipping, because the
// refresh button covers the header and a title there can never show.
func TestStatusStripWrapsInsteadOfOverlapping(t *testing.T) {
	data, err := staticFS.ReadFile("static/styles.css")
	if err != nil {
		t.Fatal(err)
	}
	css := string(data)

	strip := topLevelCSSRule(t, css, ".status-strip")
	for _, decl := range []string{`display: flex;`, `flex-wrap: wrap;`} {
		if !strings.Contains(strip, decl) {
			t.Fatalf(".status-strip must be a wrapping row; missing %q in %q", decl, strip)
		}
	}
	if strings.Contains(strip, "grid-template") {
		t.Fatalf(".status-strip is back on fixed grid tracks, which overlap once the badges outgrow them: %q", strip)
	}

	// A badge longer than its own line wraps inside itself.
	badge := topLevelCSSRule(t, css, ".agent-version")
	for _, decl := range []string{`max-width: 100%;`, `overflow-wrap: anywhere;`} {
		if !strings.Contains(badge, decl) {
			t.Fatalf(".agent-version must wrap within the strip; missing %q in %q", decl, badge)
		}
	}
	if strings.Contains(badge, "nowrap") || strings.Contains(badge, "ellipsis") {
		t.Fatalf(".agent-version must wrap, not overflow or clip, a long version: %q", badge)
	}
	// The two badges wrap one at a time, as items of the strip.
	if group := topLevelCSSRule(t, css, ".build-badges"); !strings.Contains(group, `display: contents;`) {
		t.Fatalf(".build-badges must not hold both badges on one unbreakable line: %q", group)
	}

	// The sample time keeps a stable width, so its per-frame length changes
	// (0ms, 782ms) cannot move it between lines and make the header jump, and
	// it wraps rather than overflow on a strip narrower than that width.
	timer := topLevelCSSRule(t, css, "#updatedAt")
	if !strings.Contains(timer, `min-width: min(100%, 25ch);`) {
		t.Fatalf("#updatedAt must reserve the width of its longest form; got %q", timer)
	}
	if strings.Contains(timer, "nowrap") || strings.Contains(timer, "justify-self") {
		t.Fatalf("#updatedAt must wrap on a narrow strip, not overflow it: %q", timer)
	}
}

// topLevelCSSRule returns the declarations of every unindented rule for
// selector (the base rules, not those inside a media query), joined.
func topLevelCSSRule(t *testing.T, css, selector string) string {
	t.Helper()
	matches := regexp.MustCompile(`(?m)^`+regexp.QuoteMeta(selector)+` \{\n([^}]*)\n\}`).FindAllStringSubmatch(css, -1)
	if matches == nil {
		t.Fatalf("styles.css has no top-level %s rule", selector)
	}
	bodies := make([]string, 0, len(matches))
	for _, match := range matches {
		bodies = append(bodies, match[1])
	}
	return strings.Join(bodies, "\n")
}

func TestMobileHeaderControlsStayCompact(t *testing.T) {
	index, err := staticFS.ReadFile("static/index.html")
	if err != nil {
		t.Fatal(err)
	}
	indexHTML := string(index)
	for _, needle := range []string{
		`id="dimBtn" class="button" type="button" aria-label="Dim mode"`,
		`id="shiftBtn" class="button" type="button" aria-label="Screen shift mode"`,
		`id="wakeBtn" class="button" type="button" aria-label="Keep screen awake"`,
		`id="pauseBtn" class="button" type="button" aria-label="Pause updates"`,
	} {
		if !strings.Contains(indexHTML, needle) {
			t.Fatalf("index.html missing compact mobile control %q", needle)
		}
	}

	data, err := staticFS.ReadFile("static/styles.css")
	if err != nil {
		t.Fatal(err)
	}
	css := string(data)
	for _, needle := range []string{
		`grid-template-columns: repeat(4, var(--top-action-size));`,
		`.topbar > :first-child {`,
		`min-width: 0;`,
		`width: var(--top-action-size);`,
		`touch-action: manipulation;`,
	} {
		if !strings.Contains(css, needle) {
			t.Fatalf("styles.css missing compact header rule %q", needle)
		}
	}
}

func TestScreenShiftModeMovesDashboardSlightly(t *testing.T) {
	data, err := staticFS.ReadFile("static/styles.css")
	if err != nil {
		t.Fatal(err)
	}
	css := string(data)
	for _, needle := range []string{
		`body.shift .shell {`,
		`animation: screen-shift 120s steps(1, end) infinite;`,
		`@keyframes screen-shift {`,
		`translate3d(2px, 1px, 0)`,
		`translate3d(-2px, -1px, 0)`,
	} {
		if !strings.Contains(css, needle) {
			t.Fatalf("styles.css missing screen shift rule %q", needle)
		}
	}

	app, err := staticFS.ReadFile("static/app.js")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(app), `shift: true,`) {
		t.Fatal("app.js default state does not enable screen shift for always-on display fallback")
	}
}

func TestDashboardRendersPrimaryMetricSparklines(t *testing.T) {
	index, err := staticFS.ReadFile("static/index.html")
	if err != nil {
		t.Fatal(err)
	}
	indexHTML := string(index)
	for _, needle := range []string{
		`<div class="core-grid" id="cpuCores" aria-live="polite"></div>`,
		`<div class="sparkline" id="memTrend" aria-hidden="true"></div>`,
		`<div class="sparkline" id="gpuTrend" aria-hidden="true"></div>`,
		`<div class="sparkline" id="netTrend" aria-hidden="true"></div>`,
	} {
		if !strings.Contains(indexHTML, needle) {
			t.Fatalf("index.html missing primary metric bottom-row markup %q", needle)
		}
	}

	app, err := staticFS.ReadFile("static/app.js")
	if err != nil {
		t.Fatal(err)
	}
	appJS := string(app)
	for _, needle := range []string{
		`historyPoints: [],`,
		`const sparklineSampleLimit = 24;`,
		`recordHistoryFrame(metrics.timestamp, {`,
		`function recordHistoryFrame(timestamp, frame) {`,
		`renderSparkline("netTrend", historySeries("net_rx", endBucket, sparklineSampleLimit).map(netRingSample), netRingWarnPercent);`,
		`function historySeries(key, endBucket, count, span = 1) {`,
		`function renderSparkline(id, samples, warnThreshold) {`,
		`Array(Math.max(0, sparklineSampleLimit - recentSamples.length)).fill(null)`,
		`function sparklineBar(sample, warnThreshold) {`,
		`bar.className = "sparkline-bar";`,
		`bar.classList.add("unavailable");`,
		`Math.max(6, Math.round(value))`,
		`colorFor(value, warnThreshold)`,
	} {
		if !strings.Contains(appJS, needle) {
			t.Fatalf("app.js missing primary metric sparkline behavior %q", needle)
		}
	}

	data, err := staticFS.ReadFile("static/styles.css")
	if err != nil {
		t.Fatal(err)
	}
	css := string(data)
	for _, needle := range []string{
		`.sparkline {`,
		`grid-template-columns: repeat(24, minmax(0, 1fr));`,
		`height: 24px;`,
		`.sparkline-bar {`,
		`height: var(--h, 3px);`,
		`.sparkline-bar.unavailable {`,
		`background: #394656;`,
	} {
		if !strings.Contains(css, needle) {
			t.Fatalf("styles.css missing primary metric sparkline style %q", needle)
		}
	}
}

// The dashboard's font is a Latin subset, so any other character is drawn by
// whatever fonts the viewing device happens to have: a box on a device with none
// that covers it, and a mismatched face or a clipped shape on one that does.
// Icons therefore come from the SVG sprite in index.html. A character added here
// must be in static/fonts/jetbrains-mono.woff2.
func TestDashboardStaysInsideTheBundledFont(t *testing.T) {
	const inFont = "°·×—…↑↓"
	escape := regexp.MustCompile(`\\u([0-9a-fA-F]{4})`)
	for _, name := range []string{"static/index.html", "static/app.js", "static/styles.css"} {
		data, err := staticFS.ReadFile(name)
		if err != nil {
			t.Fatal(err)
		}
		text := escape.ReplaceAllStringFunc(string(data), func(match string) string {
			code, err := strconv.ParseUint(match[2:], 16, 32)
			if err != nil {
				t.Fatal(err)
			}
			return string(rune(code))
		})
		for line, content := range strings.Split(text, "\n") {
			for _, r := range content {
				if r > 0x7e && !strings.ContainsRune(inFont, r) {
					t.Errorf("%s:%d: %q (U+%04X) is not in the bundled font; use an icon from the sprite in index.html", name, line+1, r, r)
				}
			}
		}
	}
}

func TestDashboardIconsResolveInTheSprite(t *testing.T) {
	index, err := staticFS.ReadFile("static/index.html")
	if err != nil {
		t.Fatal(err)
	}
	html := string(index)
	uses := regexp.MustCompile(`<use href="#(icon-[a-z-]+)">`).FindAllStringSubmatch(html, -1)
	if len(uses) == 0 {
		t.Fatal("index.html draws no icons from the sprite")
	}
	for _, use := range uses {
		if !strings.Contains(html, `<symbol id="`+use[1]+`"`) {
			t.Errorf("index.html uses %s, which the sprite does not define", use[1])
		}
	}
}
