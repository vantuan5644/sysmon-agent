package main

import (
	"crypto/tls"
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"net/http/httptest"
	"strings"
	"time"
)

// runSelfCheck exercises the handler in process. With pairing required (a
// memory-only store, see main.go) it first checks that an unpaired client is
// refused, then pairs one device through the real PIN route and runs every
// other check as that device, and finally revokes it.
func runSelfCheck(handler http.Handler, pairing *pairingStore) error {
	var revoke func() error
	if pairing != nil {
		paired, deviceID, err := checkPairing(handler, pairing)
		if err != nil {
			return err
		}
		handler = paired
		revoke = func() error { return checkPairingRevoke(paired, deviceID) }
	}
	if err := checkHealthz(handler); err != nil {
		return err
	}
	if err := checkReadyz(handler); err != nil {
		return err
	}
	if err := checkMetrics(handler); err != nil {
		return err
	}
	if err := checkStatus(handler); err != nil {
		return err
	}
	if err := checkUsageAPIs(handler); err != nil {
		return err
	}
	if err := checkSecurityHeaders(handler); err != nil {
		return err
	}
	if err := checkHostAllowlist(handler); err != nil {
		return err
	}
	if err := checkDashboard(handler); err != nil {
		return err
	}
	if err := checkStaticAssets(handler); err != nil {
		return err
	}
	if err := checkSettings(handler); err != nil {
		return err
	}
	if err := checkClientCheck(handler); err != nil {
		return err
	}
	if revoke != nil {
		return revoke()
	}
	return nil
}

// selfCheckCookieHandler sends every self-check request as a paired browser.
type selfCheckCookieHandler struct {
	next   http.Handler
	cookie *http.Cookie
}

func (h selfCheckCookieHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	r.AddCookie(h.cookie)
	h.next.ServeHTTP(w, r)
}

func checkPairing(handler http.Handler, store *pairingStore) (http.Handler, string, error) {
	if rec := serveSelfCheckRequest(handler, http.MethodGet, "/healthz", ""); rec.Code != http.StatusOK {
		return nil, "", fmt.Errorf("pairing: unpaired GET /healthz returned %d, want 200", rec.Code)
	}
	if rec := serveSelfCheckRequest(handler, http.MethodGet, "/", ""); rec.Code != http.StatusOK {
		return nil, "", fmt.Errorf("pairing: unpaired GET / returned %d, want 200", rec.Code)
	}
	for _, path := range []string{"/readyz", "/api/metrics", "/api/status", "/api/settings", "/api/quota", "/api/hosts", "/api/pair/devices"} {
		if rec := serveSelfCheckRequest(handler, http.MethodGet, path, ""); rec.Code != http.StatusUnauthorized {
			return nil, "", fmt.Errorf("pairing: unpaired GET %s returned %d, want 401", path, rec.Code)
		}
	}
	for path, body := range map[string]string{"/api/control": `{"action":"lock_screen"}`, "/api/settings": `{"dim":true}`, "/api/update": " ", "/api/update/check": " "} {
		if rec := serveSelfCheckRequest(handler, http.MethodPost, path, body); rec.Code != http.StatusUnauthorized {
			return nil, "", fmt.Errorf("pairing: unpaired POST %s returned %d, want 401", path, rec.Code)
		}
	}

	// Reads from this machine pass without pairing; through a proxy they do not.
	local := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:9099/api/status", nil)
	local.RemoteAddr = "127.0.0.1:50000"
	if rec := serveSelfCheckHTTPRequest(handler, local); rec.Code != http.StatusOK {
		return nil, "", fmt.Errorf("pairing: loopback GET /api/status returned %d, want 200", rec.Code)
	}
	proxied := httptest.NewRequest(http.MethodGet, "http://127.0.0.1:9099/api/status", nil)
	proxied.RemoteAddr = "127.0.0.1:50000"
	proxied.Header.Set("X-Forwarded-For", "100.64.0.9")
	if rec := serveSelfCheckHTTPRequest(handler, proxied); rec.Code != http.StatusUnauthorized {
		return nil, "", fmt.Errorf("pairing: proxied loopback GET /api/status returned %d, want 401", rec.Code)
	}

	stateRec := serveSelfCheckRequest(handler, http.MethodGet, "/api/pair/state", "")
	var state PairingState
	if stateRec.Code != http.StatusOK || json.Unmarshal(stateRec.Body.Bytes(), &state) != nil {
		return nil, "", fmt.Errorf("pairing: GET /api/pair/state returned %d %q", stateRec.Code, stateRec.Body.String())
	}
	if state.Pairing != pairingModeRequired || state.Paired || state.DashboardBuild != dashboardBuild {
		return nil, "", fmt.Errorf("pairing: unexpected unpaired state %+v", state)
	}

	pin, _, err := store.OpenWindow()
	if err != nil {
		return nil, "", fmt.Errorf("pairing: open window: %w", err)
	}
	body := `{"pin":"` + formatPIN(pin) + `","name":"self-check"}`
	if rec := serveSelfCheckRequest(handler, http.MethodPost, "/api/pair", body); rec.Code != http.StatusForbidden {
		return nil, "", fmt.Errorf("pairing: POST /api/pair over plain network HTTP returned %d, want 403", rec.Code)
	}
	pairReq := httptest.NewRequest(http.MethodPost, "https://"+selfCheckHost+"/api/pair", strings.NewReader(body))
	pairReq.Header.Set("Content-Type", "application/json")
	pairReq.Header.Set("Origin", "https://"+selfCheckHost)
	pairReq.TLS = &tls.ConnectionState{}
	pairRec := serveSelfCheckHTTPRequest(handler, pairReq)
	if pairRec.Code != http.StatusOK {
		return nil, "", fmt.Errorf("pairing: POST /api/pair returned %d %q", pairRec.Code, pairRec.Body.String())
	}
	var paired pairResponse
	if err := json.Unmarshal(pairRec.Body.Bytes(), &paired); err != nil || paired.Device.ID == "" || paired.Token != "" {
		return nil, "", fmt.Errorf("pairing: unexpected pair response %q", pairRec.Body.String())
	}
	var cookie *http.Cookie
	for _, c := range pairRec.Result().Cookies() {
		if c.Name == pairingCookieName {
			cookie = c
		}
	}
	if cookie == nil || !cookie.HttpOnly || !cookie.Secure || cookie.SameSite != http.SameSiteStrictMode || cookie.MaxAge <= 0 {
		return nil, "", fmt.Errorf("pairing: cookie %+v must be HttpOnly, Secure, SameSite=Strict and persistent", cookie)
	}
	if store.WindowOpen() {
		return nil, "", fmt.Errorf("pairing: the window stayed open after a successful pairing")
	}
	return selfCheckCookieHandler{next: handler, cookie: &http.Cookie{Name: cookie.Name, Value: cookie.Value}}, paired.Device.ID, nil
}

func checkPairingRevoke(handler http.Handler, deviceID string) error {
	devicesRec := serveSelfCheckRequest(handler, http.MethodGet, "/api/pair/devices", "")
	if devicesRec.Code != http.StatusOK || !strings.Contains(devicesRec.Body.String(), deviceID) {
		return fmt.Errorf("pairing: GET /api/pair/devices returned %d %q", devicesRec.Code, devicesRec.Body.String())
	}
	if rec := serveSelfCheckRequest(handler, http.MethodDelete, "/api/pair/devices/"+deviceID, " "); rec.Code != http.StatusOK {
		return fmt.Errorf("pairing: DELETE /api/pair/devices/%s returned %d %q", deviceID, rec.Code, rec.Body.String())
	}
	if rec := serveSelfCheckRequest(handler, http.MethodGet, "/api/metrics", ""); rec.Code != http.StatusUnauthorized {
		return fmt.Errorf("pairing: GET /api/metrics after revoking returned %d, want 401", rec.Code)
	}
	return nil
}

func serveSelfCheckHTTPRequest(handler http.Handler, req *http.Request) *httptest.ResponseRecorder {
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

func checkHealthz(handler http.Handler) error {
	rec := serveSelfCheckRequest(handler, http.MethodGet, "/healthz", "")
	if rec.Code != http.StatusOK {
		return fmt.Errorf("GET /healthz returned %d", rec.Code)
	}
	var body map[string]string
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		return fmt.Errorf("GET /healthz JSON: %w", err)
	}
	if body["status"] != "ok" {
		return fmt.Errorf("GET /healthz status = %q", body["status"])
	}
	return nil
}

func checkReadyz(handler http.Handler) error {
	rec := serveSelfCheckRequest(handler, http.MethodGet, "/readyz", "")
	if rec.Code != http.StatusOK {
		return fmt.Errorf("GET /readyz returned %d: %s", rec.Code, strings.TrimSpace(rec.Body.String()))
	}
	var body ReadinessStatus
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		return fmt.Errorf("GET /readyz JSON: %w", err)
	}
	if body.Status != "ok" || !body.Metrics {
		return fmt.Errorf("GET /readyz status = %q metrics=%t", body.Status, body.Metrics)
	}
	if strings.TrimSpace(body.Hostname) == "" {
		return fmt.Errorf("GET /readyz returned empty hostname")
	}
	if err := validateMetricsTimestampFreshness(body.Timestamp, time.Now()); err != nil {
		return fmt.Errorf("GET /readyz timestamp: %w", err)
	}
	if err := validateCollectionErrors(body.CollectionErrors); err != nil {
		return fmt.Errorf("GET /readyz schema: %w", err)
	}
	return nil
}

func checkStatus(handler http.Handler) error {
	rec := serveSelfCheckRequest(handler, http.MethodGet, "/api/status", "")
	if rec.Code != http.StatusOK {
		return fmt.Errorf("GET /api/status returned %d", rec.Code)
	}
	var status AgentStatus
	if err := json.Unmarshal(rec.Body.Bytes(), &status); err != nil {
		return fmt.Errorf("GET /api/status JSON: %w", err)
	}
	if status.Status != "ok" {
		return fmt.Errorf("GET /api/status status = %q", status.Status)
	}
	if status.DashboardBuild != dashboardBuild {
		return fmt.Errorf("GET /api/status dashboard_build = %q", status.DashboardBuild)
	}
	if status.StartedAt.IsZero() {
		return fmt.Errorf("GET /api/status returned empty started_at")
	}
	if status.OS == "" || status.Arch == "" {
		return fmt.Errorf("GET /api/status returned empty runtime metadata")
	}
	if len(status.RefreshOptionsMS) == 0 || len(status.PanelOptions) == 0 {
		return fmt.Errorf("GET /api/status returned empty dashboard option metadata")
	}
	if len(status.Controls) != len(controlActionOrder) {
		return fmt.Errorf("GET /api/status returned %d controls, want %d", len(status.Controls), len(controlActionOrder))
	}
	for i, capability := range status.Controls {
		if capability.Action != controlActionOrder[i] {
			return fmt.Errorf("GET /api/status control %d action = %q, want %q", i, capability.Action, controlActionOrder[i])
		}
		if capability.Label == "" {
			return fmt.Errorf("GET /api/status control %q returned empty label", capability.Action)
		}
	}
	if err := validateDashboardSettings(status.Settings); err != nil {
		return fmt.Errorf("GET /api/status settings: %w", err)
	}
	return nil
}

func checkUsageAPIs(handler http.Handler) error {
	quotaRec := serveSelfCheckRequest(handler, http.MethodGet, "/api/quota", "")
	if quotaRec.Code != http.StatusOK {
		return fmt.Errorf("GET /api/quota returned %d", quotaRec.Code)
	}
	var quota QuotaStatus
	if err := json.Unmarshal(quotaRec.Body.Bytes(), &quota); err != nil {
		return fmt.Errorf("GET /api/quota JSON: %w", err)
	}
	if quota.Configured && len(quota.TokenDays) != tokenUsageDays {
		return fmt.Errorf("GET /api/quota token_days = %d, want %d", len(quota.TokenDays), tokenUsageDays)
	}

	codexRec := serveSelfCheckRequest(handler, http.MethodGet, "/api/codex-usage", "")
	if codexRec.Code != http.StatusOK {
		return fmt.Errorf("GET /api/codex-usage returned %d", codexRec.Code)
	}
	var codex CodexUsageStatus
	if err := json.Unmarshal(codexRec.Body.Bytes(), &codex); err != nil {
		return fmt.Errorf("GET /api/codex-usage JSON: %w", err)
	}
	if codex.Configured && len(codex.TokenDays) != tokenUsageDays {
		return fmt.Errorf("GET /api/codex-usage token_days = %d, want %d", len(codex.TokenDays), tokenUsageDays)
	}

	geminiRec := serveSelfCheckRequest(handler, http.MethodGet, "/api/gemini-usage", "")
	if geminiRec.Code != http.StatusOK {
		return fmt.Errorf("GET /api/gemini-usage returned %d", geminiRec.Code)
	}
	var gemini GeminiUsageStatus
	if err := json.Unmarshal(geminiRec.Body.Bytes(), &gemini); err != nil {
		return fmt.Errorf("GET /api/gemini-usage JSON: %w", err)
	}
	if gemini.Configured && len(gemini.TokenDays) != tokenUsageDays {
		return fmt.Errorf("GET /api/gemini-usage token_days = %d, want %d", len(gemini.TokenDays), tokenUsageDays)
	}
	return nil
}

func checkMetrics(handler http.Handler) error {
	rec := serveSelfCheckRequest(handler, http.MethodGet, "/api/metrics", "")
	if rec.Code != http.StatusOK {
		return fmt.Errorf("GET /api/metrics returned %d: %s", rec.Code, strings.TrimSpace(rec.Body.String()))
	}
	var metrics Metrics
	if err := json.Unmarshal(rec.Body.Bytes(), &metrics); err != nil {
		return fmt.Errorf("GET /api/metrics JSON: %w", err)
	}
	if metrics.Hostname == "" {
		return fmt.Errorf("GET /api/metrics returned empty hostname")
	}
	if metrics.OS == "" {
		return fmt.Errorf("GET /api/metrics returned empty OS")
	}
	if err := validateMetricsTimestampFreshness(metrics.Timestamp, time.Now()); err != nil {
		return fmt.Errorf("GET /api/metrics timestamp: %w", err)
	}
	if err := validateMetricsShape(metrics); err != nil {
		return fmt.Errorf("GET /api/metrics schema: %w", err)
	}
	return nil
}

func validateMetricsTimestampFreshness(timestamp, now time.Time) error {
	if timestamp.IsZero() {
		return fmt.Errorf("is empty")
	}
	if timestamp.After(now.Add(5 * time.Second)) {
		return fmt.Errorf("is in the future: %s", timestamp.Format(time.RFC3339))
	}
	if now.Sub(timestamp) > time.Minute {
		return fmt.Errorf("is stale: %s", timestamp.Format(time.RFC3339))
	}
	return nil
}

func validateMetricsShape(metrics Metrics) error {
	if strings.TrimSpace(metrics.Hostname) == "" {
		return fmt.Errorf("hostname is required")
	}
	if strings.TrimSpace(metrics.OS) == "" {
		return fmt.Errorf("os is required")
	}
	if strings.TrimSpace(metrics.Arch) == "" {
		return fmt.Errorf("arch is required")
	}
	if metrics.Timestamp.IsZero() {
		return fmt.Errorf("timestamp is required")
	}
	if metrics.CollectionDurationMS < 0 {
		return fmt.Errorf("collection_duration_ms must be non-negative")
	}
	if err := validateNumberMetric("cpu_percent", metrics.CPU, false, "%"); err != nil {
		return err
	}
	if err := validateCapacityMetric("memory", metrics.Memory, false); err != nil {
		return err
	}
	// memory_swap is optional -- many hosts run without swap or use zram, and the
	// warming snapshot leaves it unset -- so an unavailable value (even with an
	// empty error) is always accepted. Only validate its shape when present.
	if metrics.MemoryCommit.Available {
		if err := validateCapacityMetric("memory_commit", metrics.MemoryCommit, false); err != nil {
			return err
		}
	}
	for name, metric := range map[string]NumberMetric{
		"pressure.cpu_some":    metrics.Pressure.CPUSome,
		"pressure.memory_some": metrics.Pressure.MemorySome,
		"pressure.memory_full": metrics.Pressure.MemoryFull,
		"pressure.io_some":     metrics.Pressure.IOSome,
		"pressure.io_full":     metrics.Pressure.IOFull,
	} {
		if metric.Available && (!isFinite(metric.Value) || metric.Value < 0 || metric.Value > 100) {
			return fmt.Errorf("%s out of range: %v", name, metric.Value)
		}
	}
	if metrics.MemorySwap.Available {
		if err := validateCapacityMetric("memory_swap", metrics.MemorySwap, false); err != nil {
			return err
		}
	}
	if len(metrics.Disks) == 0 {
		return fmt.Errorf("disks must include at least one local filesystem or unavailable placeholder")
	}
	for i, disk := range metrics.Disks {
		if disk.Name == "" && disk.Mountpoint == "" {
			return fmt.Errorf("disks[%d] must include name or mountpoint", i)
		}
		if err := validateCapacityMetric(fmt.Sprintf("disks[%d].capacity", i), disk.Capacity, true); err != nil {
			return err
		}
	}
	if err := validateNetworkSet(metrics.Network); err != nil {
		return err
	}
	if err := validateTemperatureSet(metrics.Temperatures); err != nil {
		return err
	}
	if err := validateGPUSet(metrics.GPU); err != nil {
		return err
	}
	if err := validateStorageSet(metrics.Storage); err != nil {
		return err
	}
	if err := validateProcessSet(metrics.Processes); err != nil {
		return err
	}
	if err := validateTailscaleStatus(metrics.Tailscale); err != nil {
		return err
	}
	if err := validateCollectionErrors(metrics.CollectionErrors); err != nil {
		return err
	}
	for i, message := range metrics.CollectionNotes {
		if strings.TrimSpace(message) == "" {
			return fmt.Errorf("collection_notes[%d] is empty", i)
		}
	}
	return nil
}

func validateCollectionErrors(errors []string) error {
	for i, message := range errors {
		if strings.TrimSpace(message) == "" {
			return fmt.Errorf("collection_errors[%d] is empty", i)
		}
	}
	return nil
}

func validateNetworkSet(network NetworkSet) error {
	if !network.Available {
		if strings.TrimSpace(network.Error) == "" {
			return fmt.Errorf("network unavailable without an error")
		}
		return nil
	}
	if len(network.Interfaces) == 0 {
		return fmt.Errorf("network available without interfaces")
	}
	for i, iface := range network.Interfaces {
		if strings.TrimSpace(iface.Name) == "" {
			return fmt.Errorf("network.interfaces[%d] missing name", i)
		}
		if err := validateNumberMetric(fmt.Sprintf("network.interfaces[%d].rx_bytes_per_second", i), iface.RXBytesPerSecond, true, "B/s"); err != nil {
			return err
		}
		if err := validateNumberMetric(fmt.Sprintf("network.interfaces[%d].tx_bytes_per_second", i), iface.TXBytesPerSecond, true, "B/s"); err != nil {
			return err
		}
	}
	return nil
}

func validateTemperatureSet(temperatures TemperatureSet) error {
	if !temperatures.Available {
		if strings.TrimSpace(temperatures.Error) == "" {
			return fmt.Errorf("temperatures unavailable without an error")
		}
		return nil
	}
	if len(temperatures.Sensors) == 0 {
		return fmt.Errorf("temperatures available without sensors")
	}
	for i, sensor := range temperatures.Sensors {
		if strings.TrimSpace(sensor.Name) == "" {
			return fmt.Errorf("temperatures.sensors[%d] missing name", i)
		}
		if err := validateNumberMetric(fmt.Sprintf("temperatures.sensors[%d].celsius", i), sensor.Celsius, true, "C"); err != nil {
			return err
		}
	}
	return nil
}

func validateGPUSet(gpu GPUSet) error {
	if !gpu.Available {
		if strings.TrimSpace(gpu.Error) == "" {
			return fmt.Errorf("gpu unavailable without an error")
		}
		return nil
	}
	if len(gpu.Devices) == 0 {
		return fmt.Errorf("gpu available without devices")
	}
	for i, device := range gpu.Devices {
		if strings.TrimSpace(device.Name) == "" {
			return fmt.Errorf("gpu.devices[%d] missing name", i)
		}
		if err := validateNumberMetric(fmt.Sprintf("gpu.devices[%d].usage_percent", i), device.Usage, true, "%"); err != nil {
			return err
		}
		if err := validateCapacityMetric(fmt.Sprintf("gpu.devices[%d].memory", i), device.Memory, true); err != nil {
			return err
		}
		if err := validateNumberMetric(fmt.Sprintf("gpu.devices[%d].temperature_celsius", i), device.Temperature, true, "C"); err != nil {
			return err
		}
	}
	return nil
}

// validateStorageSet tolerantly shape-checks the per-drive storage set,
// mirroring the MemorySwap/process handling: storage is an optional subsystem
// (unavailable on warmup and on platforms that cannot enumerate block devices),
// so an unavailable set is always accepted -- it need not carry an error, just
// like swap. When available it validates that each device carries a name/model
// and that capacity/temperature are well-formed metrics with the right units,
// but both are allowed to be unavailable per-field (a drive with no mounted
// filesystem degrades only capacity, not temperature).
func validateStorageSet(storage StorageSet) error {
	if !storage.Available {
		return nil
	}
	if len(storage.Devices) == 0 {
		return fmt.Errorf("storage available without devices")
	}
	for i, device := range storage.Devices {
		if strings.TrimSpace(device.Name) == "" && strings.TrimSpace(device.Model) == "" {
			return fmt.Errorf("storage.devices[%d] missing name and model", i)
		}
		if err := validateCapacityMetric(fmt.Sprintf("storage.devices[%d].capacity", i), device.Capacity, true); err != nil {
			return err
		}
		if err := validateNumberMetric(fmt.Sprintf("storage.devices[%d].temperature_celsius", i), device.Temperature, true, "C"); err != nil {
			return err
		}
	}
	return nil
}

// validateTailscaleStatus mirrors the other set validators: an unavailable status
// must carry a non-empty error so the dashboard can explain why. When
// available, no further shape is required (booleans have no invalid state).
func validateTailscaleStatus(tailscale TailscaleStatus) error {
	if !tailscale.Available {
		if strings.TrimSpace(tailscale.Error) == "" {
			return fmt.Errorf("tailscale unavailable without an error")
		}
	}
	return nil
}

// validateProcessSet tolerantly shape-checks the optional per-process set,
// mirroring the MemorySwap handling: it degrades as a whole on platforms that cannot
// enumerate processes (and during sampler warmup), so an unavailable set is
// accepted without requiring an error (the field is optional like swap). When
// available it validates that each row carries a PID/name and that every numeric
// field is a well-formed NumberMetric with the right unit, but it does not
// require any field to be present -- per-field degradation is the point.
func validateProcessSet(processes ProcessSet) error {
	if !processes.Available {
		return nil
	}
	for i, proc := range processes.Processes {
		if proc.PID <= 0 {
			return fmt.Errorf("processes.processes[%d] missing pid", i)
		}
		if strings.TrimSpace(proc.Name) == "" {
			return fmt.Errorf("processes.processes[%d] missing name", i)
		}
		if err := validateProcessNumberMetric(fmt.Sprintf("processes.processes[%d].cpu_percent", i), proc.CPU, "%"); err != nil {
			return err
		}
		if err := validateProcessNumberMetric(fmt.Sprintf("processes.processes[%d].memory_bytes", i), proc.Memory, "B"); err != nil {
			return err
		}
		if err := validateProcessNumberMetric(fmt.Sprintf("processes.processes[%d].gpu_memory", i), proc.GPUMemory, "B"); err != nil {
			return err
		}
		if err := validateProcessNumberMetric(fmt.Sprintf("processes.processes[%d].disk_read", i), proc.DiskRead, "B/s"); err != nil {
			return err
		}
		if err := validateProcessNumberMetric(fmt.Sprintf("processes.processes[%d].disk_write", i), proc.DiskWrite, "B/s"); err != nil {
			return err
		}
	}
	for i, app := range processes.Apps {
		if strings.TrimSpace(app.Name) == "" {
			return fmt.Errorf("processes.apps[%d] missing name", i)
		}
		if app.Count <= 0 {
			return fmt.Errorf("processes.apps[%d] count must be positive", i)
		}
		if err := validateProcessNumberMetric(fmt.Sprintf("processes.apps[%d].cpu_percent", i), app.CPU, "%"); err != nil {
			return err
		}
		if err := validateProcessNumberMetric(fmt.Sprintf("processes.apps[%d].memory_bytes", i), app.Memory, "B"); err != nil {
			return err
		}
		if err := validateProcessNumberMetric(fmt.Sprintf("processes.apps[%d].gpu_memory", i), app.GPUMemory, "B"); err != nil {
			return err
		}
		if err := validateProcessNumberMetric(fmt.Sprintf("processes.apps[%d].disk_read", i), app.DiskRead, "B/s"); err != nil {
			return err
		}
		if err := validateProcessNumberMetric(fmt.Sprintf("processes.apps[%d].disk_write", i), app.DiskWrite, "B/s"); err != nil {
			return err
		}
	}
	return nil
}

// validateProcessNumberMetric is the per-field NumberMetric check used inside
// validateProcessSet. Every process/app field is allowed to be unavailable
// (per-field degradation), so unlike validateNumberMetric's strict mode it
// accepts an unavailable value with or without an error string and only sanity
// checks the unit + value range of available entries.
func validateProcessNumberMetric(name string, metric NumberMetric, unit string) error {
	if strings.TrimSpace(metric.Unit) != unit {
		return fmt.Errorf("%s unit = %q, want %q", name, metric.Unit, unit)
	}
	if !metric.Available {
		return nil
	}
	if math.IsNaN(metric.Value) || math.IsInf(metric.Value, 0) {
		return fmt.Errorf("%s has invalid value %v", name, metric.Value)
	}
	if unit == "%" && (metric.Value < 0 || metric.Value > 100) {
		return fmt.Errorf("%s percent out of range: %v", name, metric.Value)
	}
	if metric.Value < 0 {
		return fmt.Errorf("%s negative value: %v", name, metric.Value)
	}
	return nil
}

func validateNumberMetric(name string, metric NumberMetric, allowUnavailable bool, unit string) error {
	if strings.TrimSpace(metric.Unit) != unit {
		return fmt.Errorf("%s unit = %q, want %q", name, metric.Unit, unit)
	}
	if !metric.Available {
		if !allowUnavailable {
			return fmt.Errorf("%s is unavailable: %s", name, metric.Error)
		}
		if strings.TrimSpace(metric.Error) == "" {
			return fmt.Errorf("%s unavailable without an error", name)
		}
		return nil
	}
	if math.IsNaN(metric.Value) || math.IsInf(metric.Value, 0) {
		return fmt.Errorf("%s has invalid value %v", name, metric.Value)
	}
	if unit == "%" && (metric.Value < 0 || metric.Value > 100) {
		return fmt.Errorf("%s percent out of range: %v", name, metric.Value)
	}
	return nil
}

func validateCapacityMetric(name string, metric CapacityMetric, allowUnavailable bool) error {
	if !metric.Available {
		if !allowUnavailable {
			return fmt.Errorf("%s is unavailable: %s", name, metric.Error)
		}
		if strings.TrimSpace(metric.Error) == "" {
			return fmt.Errorf("%s unavailable without an error", name)
		}
		return nil
	}
	if metric.TotalBytes == 0 {
		return fmt.Errorf("%s total_bytes must be greater than zero", name)
	}
	if metric.UsedBytes > metric.TotalBytes {
		return fmt.Errorf("%s used_bytes exceeds total_bytes", name)
	}
	if math.IsNaN(metric.Percent) || math.IsInf(metric.Percent, 0) || metric.Percent < 0 || metric.Percent > 100 {
		return fmt.Errorf("%s percent out of range: %v", name, metric.Percent)
	}
	return nil
}

func checkSecurityHeaders(handler http.Handler) error {
	for _, path := range []string{"/readyz", "/api/status", "/api/quota", "/api/codex-usage", "/api/client-check", "/api/client-checks", "/"} {
		rec := serveSelfCheckRequest(handler, http.MethodGet, path, "")
		if rec.Code != http.StatusOK {
			return fmt.Errorf("GET %s returned %d while checking security headers", path, rec.Code)
		}
		if got := rec.Header().Get("X-Content-Type-Options"); got != "nosniff" {
			return fmt.Errorf("GET %s X-Content-Type-Options = %q", path, got)
		}
		if got := rec.Header().Get("Referrer-Policy"); got != "no-referrer" {
			return fmt.Errorf("GET %s Referrer-Policy = %q", path, got)
		}
		if got := rec.Header().Get("X-Frame-Options"); got != "DENY" {
			return fmt.Errorf("GET %s X-Frame-Options = %q", path, got)
		}
		csp := rec.Header().Get("Content-Security-Policy")
		for _, want := range []string{`default-src 'self'`, `connect-src 'self'`, `worker-src 'self'`, `frame-ancestors 'none'`} {
			if !strings.Contains(csp, want) {
				return fmt.Errorf("GET %s Content-Security-Policy = %q, missing %q", path, csp, want)
			}
		}
	}
	return nil
}

func checkDashboard(handler http.Handler) error {
	rec := serveSelfCheckRequest(handler, http.MethodGet, "/", "")
	if rec.Code != http.StatusOK {
		return fmt.Errorf("GET / returned %d", rec.Code)
	}
	if got := rec.Header().Get("Cache-Control"); got != "no-cache" {
		return fmt.Errorf("GET / Cache-Control = %q", got)
	}
	body := rec.Body.String()
	if !strings.Contains(body, "<title>Sysmon</title>") ||
		!strings.Contains(body, "/app.js") ||
		!strings.Contains(body, "/icon-180.png") {
		return fmt.Errorf("GET / did not return the embedded dashboard")
	}
	return nil
}

func checkStaticAssets(handler http.Handler) error {
	for _, path := range []string{"/app.js", "/boot.js", "/styles.css", "/sw.js", "/manifest.json", "/icon.svg", "/icon-180.png", "/icon-512.png", "/fonts/jetbrains-mono.woff2"} {
		rec := serveSelfCheckRequest(handler, http.MethodGet, path, "")
		if rec.Code != http.StatusOK {
			return fmt.Errorf("GET %s returned %d", path, rec.Code)
		}
		if strings.HasSuffix(path, ".woff2") && rec.Header().Get("Content-Type") != "font/woff2" {
			return fmt.Errorf("GET %s Content-Type = %q", path, rec.Header().Get("Content-Type"))
		}
		if got := rec.Header().Get("Cache-Control"); got != "no-cache" {
			return fmt.Errorf("GET %s Cache-Control = %q", path, got)
		}
		if rec.Body.Len() == 0 {
			return fmt.Errorf("GET %s returned an empty body", path)
		}
	}
	return nil
}

func checkSettings(handler http.Handler) error {
	post := serveSelfCheckRequest(handler, http.MethodPost, "/api/settings", `{"dim":true,"refresh_ms":2000,"panel":"gpu","thresholds":{"cpu_warn":80,"memory_warn":75,"disk_warn":85,"gpu_warn":80,"temp_warn_c":75}}`)
	if post.Code != http.StatusOK {
		return fmt.Errorf("POST /api/settings returned %d: %s", post.Code, strings.TrimSpace(post.Body.String()))
	}
	get := serveSelfCheckRequest(handler, http.MethodGet, "/api/settings", "")
	if get.Code != http.StatusOK {
		return fmt.Errorf("GET /api/settings returned %d", get.Code)
	}
	var settings DashboardSettings
	if err := json.Unmarshal(get.Body.Bytes(), &settings); err != nil {
		return fmt.Errorf("GET /api/settings JSON: %w", err)
	}
	if !settings.Dim || settings.RefreshMS != 2000 || settings.Panel != "gpu" {
		return fmt.Errorf("GET /api/settings did not persist dim/refresh/panel state")
	}
	if settings.Thresholds.CPUWarn != 80 ||
		settings.Thresholds.MemoryWarn != 75 ||
		settings.Thresholds.DiskWarn != 85 ||
		settings.Thresholds.GPUWarn != 80 ||
		settings.Thresholds.TempWarnC != 75 {
		return fmt.Errorf("GET /api/settings did not persist threshold state")
	}
	return nil
}

func checkClientCheck(handler http.Handler) error {
	getInitial := serveSelfCheckRequest(handler, http.MethodGet, "/api/client-check", "")
	if getInitial.Code != http.StatusOK {
		return fmt.Errorf("GET /api/client-check returned %d", getInitial.Code)
	}
	var initial ClientCheck
	if err := json.Unmarshal(getInitial.Body.Bytes(), &initial); err != nil {
		return fmt.Errorf("GET /api/client-check JSON: %w", err)
	}
	if initial.Seen {
		return fmt.Errorf("GET /api/client-check was already seen before dashboard POST")
	}
	getInitialHistory := serveSelfCheckRequest(handler, http.MethodGet, "/api/client-checks", "")
	if getInitialHistory.Code != http.StatusOK {
		return fmt.Errorf("GET /api/client-checks returned %d", getInitialHistory.Code)
	}
	var initialHistory ClientCheckHistory
	if err := json.Unmarshal(getInitialHistory.Body.Bytes(), &initialHistory); err != nil {
		return fmt.Errorf("GET /api/client-checks JSON: %w", err)
	}
	if len(initialHistory.Checks) != 0 {
		return fmt.Errorf("GET /api/client-checks was not empty before dashboard POST")
	}

	post := serveSelfCheckRequestWithUserAgent(handler, http.MethodPost, "/api/client-check", `{"dashboard_build":"sysmon-static-v182","interaction":"status_strip_tap","viewport_width":390,"viewport_height":844,"screen_width":390,"screen_height":844,"device_pixel_ratio":3,"touch_points":5,"display_mode":"standalone","standalone":true,"visibility":"visible","orientation":"portrait-primary"}`, selfCheckDeviceUserAgent)
	if post.Code != http.StatusOK {
		return fmt.Errorf("POST /api/client-check returned %d: %s", post.Code, strings.TrimSpace(post.Body.String()))
	}
	get := serveSelfCheckRequest(handler, http.MethodGet, "/api/client-check", "")
	if get.Code != http.StatusOK {
		return fmt.Errorf("GET /api/client-check after POST returned %d", get.Code)
	}
	var check ClientCheck
	if err := json.Unmarshal(get.Body.Bytes(), &check); err != nil {
		return fmt.Errorf("GET /api/client-check after POST JSON: %w", err)
	}
	if !selfCheckClientMetadataMatches(check) {
		return fmt.Errorf("GET /api/client-check did not report the dashboard client metadata")
	}

	getHistory := serveSelfCheckRequest(handler, http.MethodGet, "/api/client-checks", "")
	if getHistory.Code != http.StatusOK {
		return fmt.Errorf("GET /api/client-checks after POST returned %d", getHistory.Code)
	}
	var history ClientCheckHistory
	if err := json.Unmarshal(getHistory.Body.Bytes(), &history); err != nil {
		return fmt.Errorf("GET /api/client-checks after POST JSON: %w", err)
	}
	if len(history.Checks) != 1 || !selfCheckClientMetadataMatches(history.Checks[0]) {
		return fmt.Errorf("GET /api/client-checks did not report the dashboard client metadata")
	}

	statusRec := serveSelfCheckRequest(handler, http.MethodGet, "/api/status", "")
	if statusRec.Code != http.StatusOK {
		return fmt.Errorf("GET /api/status after client-check POST returned %d", statusRec.Code)
	}
	var status AgentStatus
	if err := json.Unmarshal(statusRec.Body.Bytes(), &status); err != nil {
		return fmt.Errorf("GET /api/status after client-check POST JSON: %w", err)
	}
	if !selfCheckClientMetadataMatches(status.ClientCheck) {
		return fmt.Errorf("GET /api/status client_check did not report the dashboard client metadata")
	}
	if !selfCheckClientMetadataMatches(status.DeviceClientCheck) {
		return fmt.Errorf("GET /api/status device_client_check did not report the dashboard client metadata")
	}
	return nil
}

func selfCheckClientMetadataMatches(check ClientCheck) bool {
	return check.Seen &&
		check.LastSeen != nil &&
		check.DashboardBuild == dashboardBuild &&
		check.Interaction == "status_strip_tap" &&
		strings.Contains(check.UserAgent, "iPhone") &&
		strings.Contains(check.UserAgent, "Mobile") &&
		check.ViewportWidth == 390 &&
		check.ViewportHeight == 844 &&
		check.ScreenWidth == 390 &&
		check.ScreenHeight == 844 &&
		check.DevicePixelRatio == 3 &&
		check.TouchPoints == 5 &&
		check.DisplayMode == "standalone" &&
		check.Standalone &&
		check.Visibility == "visible" &&
		check.Orientation == "portrait-primary"
}

// selfCheckDeviceUserAgent simulates a real handheld client (an iOS Safari UA)
// so the self-check exercises the device_client_check promotion path.
const selfCheckDeviceUserAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"

// selfCheckHost is the Host the self-check's requests name: a .local name,
// which the host allowlist always accepts and which is not loopback, so the
// pairing checks still see a network client.
const selfCheckHost = "sysmon-self-check.local"

// checkHostAllowlist checks the DNS-rebinding guard (host_guard.go): a name
// the agent was not told about gets 421, before any route runs.
func checkHostAllowlist(handler http.Handler) error {
	for _, host := range []string{"rebind.invalid", "rebind.invalid:9099"} {
		req := httptest.NewRequest(http.MethodGet, "http://"+selfCheckHost+"/api/status", nil)
		req.Host = host
		rec := serveSelfCheckHTTPRequest(handler, req)
		if rec.Code != http.StatusMisdirectedRequest {
			return fmt.Errorf("host allowlist: GET /api/status with Host %s returned %d, want 421", host, rec.Code)
		}
		if !strings.Contains(rec.Body.String(), allowedHostsFlagName) {
			return fmt.Errorf("host allowlist: 421 body does not name %s: %q", allowedHostsFlagName, rec.Body.String())
		}
	}
	return nil
}

func serveSelfCheckRequest(handler http.Handler, method, path, body string) *httptest.ResponseRecorder {
	return serveSelfCheckRequestWithUserAgent(handler, method, path, body, "")
}

func serveSelfCheckRequestWithUserAgent(handler http.Handler, method, path, body, userAgent string) *httptest.ResponseRecorder {
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(method, "http://"+selfCheckHost+path, strings.NewReader(body))
	if userAgent != "" {
		req.Header.Set("User-Agent", userAgent)
	}
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Origin", "http://"+selfCheckHost)
	}
	handler.ServeHTTP(rec, req)
	return rec
}
