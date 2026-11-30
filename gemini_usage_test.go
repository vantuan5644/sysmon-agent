package main

import (
	"encoding/json"
	"fmt"
	"math"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestResolveGeminiConfigDirPrecedence(t *testing.T) {
	base := t.TempDir()
	explicitDir := filepath.Join(base, "explicit")
	envDir := filepath.Join(base, "env")
	cliHome := filepath.Join(base, "clihome")
	cliHomeGemini := filepath.Join(cliHome, ".gemini")
	defaultHome := filepath.Join(base, "home")
	defaultGemini := filepath.Join(defaultHome, ".gemini")

	for _, dir := range []string{explicitDir, envDir, cliHomeGemini, defaultGemini} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}

	env := map[string]string{
		"SYSMON_GEMINI_CONFIG_DIR": envDir,
		"GEMINI_CLI_HOME":          cliHome,
	}
	getenv := func(k string) string { return env[k] }
	home := func() string { return defaultHome }

	if got := resolveGeminiConfigDirFrom(explicitDir, getenv, home); got != explicitDir {
		t.Fatalf("explicit = %q, want %q", got, explicitDir)
	}
	if got := resolveGeminiConfigDirFrom("", getenv, home); got != envDir {
		t.Fatalf("SYSMON_GEMINI_CONFIG_DIR = %q, want %q", got, envDir)
	}
	env["SYSMON_GEMINI_CONFIG_DIR"] = ""
	if got := resolveGeminiConfigDirFrom("", getenv, home); got != cliHomeGemini {
		t.Fatalf("GEMINI_CLI_HOME = %q, want %q", got, cliHomeGemini)
	}
	env["GEMINI_CLI_HOME"] = ""
	if got := resolveGeminiConfigDirFrom("", getenv, home); got != defaultGemini {
		t.Fatalf("default home = %q, want %q", got, defaultGemini)
	}
	// An Antigravity-only ~/.gemini directory also activates the Gemini provider.
	if err := os.MkdirAll(filepath.Join(defaultGemini, "antigravity-cli"), 0o755); err != nil {
		t.Fatal(err)
	}
	if got := resolveGeminiConfigDirFrom("", getenv, home); got != defaultGemini {
		t.Fatalf("antigravity dir = %q, want %q", got, defaultGemini)
	}

	// LocalSystem self-update fallback: when $HOME has no .gemini, discover a
	// sibling .gemini beside an already-configured Claude/Codex user dir.
	systemProfile := filepath.Join(base, "systemprofile")
	userProfile := filepath.Join(base, "interactive-user")
	userClaude := filepath.Join(userProfile, ".claude")
	userGemini := filepath.Join(userProfile, ".gemini")
	for _, dir := range []string{systemProfile, userClaude, userGemini} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	sysHome := func() string { return systemProfile }
	if got := resolveGeminiConfigDirFrom("", getenv, sysHome, userClaude); got != userGemini {
		t.Fatalf("sibling fallback = %q, want %q", got, userGemini)
	}
	// An explicit missing path still disables Gemini instead of falling back.
	if got := resolveGeminiConfigDirFrom(filepath.Join(base, "missing"), getenv, sysHome, userClaude); got != "" {
		t.Fatalf("explicit missing = %q, want empty", got)
	}
}

func TestGeminiUnconfiguredStatusSerializesEmptyRowsArray(t *testing.T) {
	checker := newGeminiUsageChecker("")
	data, err := json.Marshal(checker.Status(time.Now()))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(data), `"rows":[]`) {
		t.Fatalf("unconfigured status JSON = %s, want non-null empty rows array", string(data))
	}
}

func TestResolveGeminiProjectPrecedence(t *testing.T) {
	env := map[string]string{
		"SYSMON_GEMINI_PROJECT":   "sysmon-proj",
		"GOOGLE_CLOUD_PROJECT":    "gcp-proj",
		"GOOGLE_CLOUD_PROJECT_ID": "gcp-id-proj",
	}
	getenv := func(k string) string { return env[k] }
	if got := resolveGeminiProjectFrom("flag-proj", getenv); got != "flag-proj" {
		t.Fatalf("explicit = %q, want flag-proj", got)
	}
	if got := resolveGeminiProjectFrom("", getenv); got != "sysmon-proj" {
		t.Fatalf("SYSMON_GEMINI_PROJECT = %q, want sysmon-proj", got)
	}
	env["SYSMON_GEMINI_PROJECT"] = ""
	if got := resolveGeminiProjectFrom("", getenv); got != "gcp-proj" {
		t.Fatalf("GOOGLE_CLOUD_PROJECT = %q, want gcp-proj", got)
	}
	env["GOOGLE_CLOUD_PROJECT"] = ""
	if got := resolveGeminiProjectFrom("", getenv); got != "gcp-id-proj" {
		t.Fatalf("GOOGLE_CLOUD_PROJECT_ID = %q, want gcp-id-proj", got)
	}
}

func TestScanGeminiTokenUsageJSONLAndLegacyJSON(t *testing.T) {
	now := time.Date(2026, 8, 19, 14, 0, 0, 0, time.Local)
	configDir := t.TempDir()
	chatsDir := filepath.Join(configDir, "tmp", "proj-a", "chats")
	subagentDir := filepath.Join(chatsDir, "session-parent")
	otherDir := filepath.Join(configDir, "tmp", "proj-a", "checkpoints")
	for _, dir := range []string{chatsDir, subagentDir, otherDir} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}

	tsToday := now.Add(-1 * time.Hour).Format(time.RFC3339)
	tsTwoDays := now.AddDate(0, 0, -2).Format(time.RFC3339)
	tsOld := now.AddDate(0, 0, -10).Format(time.RFC3339)

	// JSONL session:
	// - msg-1 appears twice (pushMessage update) -> counted once with latest total (500)
	// - msg-2 has no total field -> input (120, which includes cached 40) + output (30) + thoughts (10) = 160
	// - user message ignored
	// - old message outside 7-day window ignored
	// - incomplete tail ignored without error
	jsonlPath := filepath.Join(chatsDir, "session-2026-08-19-abc12345.jsonl")
	jsonlContent := strings.Join([]string{
		`{"sessionId":"s1","projectHash":"proj-a"}`,
		fmt.Sprintf(`{"id":"u1","timestamp":%q,"type":"user","content":"hi"}`, tsToday),
		fmt.Sprintf(`{"id":"msg-1","timestamp":%q,"type":"gemini","tokens":{"input":100,"output":20,"cached":0,"total":120}}`, tsToday),
		fmt.Sprintf(`{"id":"msg-1","timestamp":%q,"type":"gemini","tokens":{"input":400,"output":100,"cached":50,"total":500}}`, tsToday),
		fmt.Sprintf(`{"id":"msg-2","timestamp":%q,"type":"gemini","tokens":{"input":120,"output":30,"cached":40,"thoughts":10}}`, tsTwoDays),
		fmt.Sprintf(`{"id":"msg-old","timestamp":%q,"type":"gemini","tokens":{"total":9999}}`, tsOld),
		`{"id":"partial","type":"gemini"`,
	}, "\n")
	if err := os.WriteFile(jsonlPath, []byte(jsonlContent), 0o600); err != nil {
		t.Fatal(err)
	}

	// Subagent JSONL nested under chats/<parentSessionId>/
	subPath := filepath.Join(subagentDir, "sub-1.jsonl")
	subContent := fmt.Sprintf(`{"id":"sub-msg-1","timestamp":%q,"type":"gemini","tokens":{"total":250}}`+"\n", tsToday)
	if err := os.WriteFile(subPath, []byte(subContent), 0o600); err != nil {
		t.Fatal(err)
	}

	// Legacy session-*.json file
	legacyPath := filepath.Join(chatsDir, "session-legacy.json")
	legacyContent := fmt.Sprintf(`{"sessionId":"legacy","messages":[{"id":"leg-1","timestamp":%q,"type":"gemini","tokens":{"input":200,"output":50,"cached":20,"total":250}},{"id":"leg-1","timestamp":%q,"type":"gemini","tokens":{"total":250}}]}`, tsTwoDays, tsTwoDays)
	if err := os.WriteFile(legacyPath, []byte(legacyContent), 0o600); err != nil {
		t.Fatal(err)
	}

	// Unrelated JSON outside chats/ must be ignored.
	if err := os.WriteFile(filepath.Join(otherDir, "ignored.json"), []byte(legacyContent), 0o600); err != nil {
		t.Fatal(err)
	}

	var scanner geminiUsageScanner
	days, newest, err := scanner.scan(configDir, now)
	if err != nil {
		t.Fatalf("scan: %v", err)
	}
	if newest.IsZero() {
		t.Fatal("expected non-zero newest timestamp")
	}
	if len(days) != tokenUsageDays {
		t.Fatalf("len(days) = %d, want %d", len(days), tokenUsageDays)
	}
	byDate := map[string]int64{}
	for _, d := range days {
		byDate[d.Date] = d.Tokens
	}
	todayKey := now.Format("2006-01-02")
	twoDaysKey := now.AddDate(0, 0, -2).Format("2006-01-02")
	if got := byDate[todayKey]; got != 750 {
		t.Fatalf("today tokens = %d, want 750 (500 + 250)", got)
	}
	if got := byDate[twoDaysKey]; got != 410 {
		t.Fatalf("two-days-ago tokens = %d, want 410 (160 + 250)", got)
	}

	// Append a complete new line to JSONL; incremental scan picks it up cleanly.
	f, err := os.OpenFile(jsonlPath, os.O_WRONLY|os.O_APPEND, 0o600)
	if err != nil {
		t.Fatal(err)
	}
	_, err = fmt.Fprintf(f, "\n"+`{"id":"msg-3","timestamp":%q,"type":"gemini","tokens":{"total":300}}`+"\n", tsToday)
	_ = f.Close()
	if err != nil {
		t.Fatal(err)
	}
	days2, _, err := scanner.scan(configDir, now)
	if err != nil {
		t.Fatalf("incremental scan: %v", err)
	}
	byDate2 := map[string]int64{}
	for _, d := range days2 {
		byDate2[d.Date] = d.Tokens
	}
	if got := byDate2[todayKey]; got != 1050 {
		t.Fatalf("after append today tokens = %d, want 1050", got)
	}
}

func TestGeminiQuotaRowsTierGroupingAndOrdering(t *testing.T) {
	f := func(v float64) *float64 { return &v }
	nan := math.NaN()
	rows := geminiQuotaRows([]geminiQuotaBucket{
		{ModelID: "gemini-2.5-flash", RemainingFraction: f(0.85), ResetTime: "2026-08-20T00:00:00Z"},
		{ModelID: "gemini-2.5-pro", RemainingFraction: f(0.70), ResetTime: "2026-08-20T01:00:00Z"},
		{ModelID: "gemini-3-pro-preview", RemainingFraction: f(0.40), ResetTime: "2026-08-20T02:00:00Z"},
		{ModelID: "gemini-2.5-flash-lite", RemainingFraction: f(0.95), ResetTime: "2026-08-20T03:00:00Z"},
		{ModelID: "gemini-experimental-x", RemainingFraction: f(0.50), ResetTime: "2026-08-20T04:00:00Z"},
		{ModelID: "broken", RemainingFraction: &nan},
		{ModelID: "", RemainingFraction: f(0.1)},
	})
	if len(rows) != 4 {
		t.Fatalf("len(rows) = %d, want 4: %+v", len(rows), rows)
	}
	// Canonical order: Pro (tightest = 60% used), Flash (15%), Flash Lite (5%), extra model (50%).
	if rows[0].ID != "pro" || rows[0].Label != "Pro" || rows[0].Percent != 60 || rows[0].ResetsAt != "2026-08-20T02:00:00Z" || rows[0].WindowSeconds != geminiQuotaWindowSeconds {
		t.Fatalf("row[0] = %+v", rows[0])
	}
	if rows[1].ID != "flash" || rows[1].Label != "Flash" || rows[1].Percent != 15 {
		t.Fatalf("row[1] = %+v", rows[1])
	}
	if rows[2].ID != "flash_lite" || rows[2].Label != "Flash Lite" || rows[2].Percent != 5 {
		t.Fatalf("row[2] = %+v", rows[2])
	}
	if rows[3].ID != "model_gemini_experimental_x" || rows[3].Label != "gemini-experimental-x" || rows[3].Percent != 50 {
		t.Fatalf("row[3] = %+v", rows[3])
	}
}

func TestGeminiQuotaPollLoadCodeAssistCachingAndSecretHygiene(t *testing.T) {
	const secretToken = "ya29.super-secret-gemini-access-token"
	configDir := t.TempDir()
	stateDir := t.TempDir()
	credsPath := filepath.Join(configDir, "oauth_creds.json")
	writeCreds := func(token string, expiry time.Time) {
		body, _ := json.Marshal(map[string]any{
			"access_token": token,
			"expiry_date":  float64(expiry.UnixMilli()),
		})
		if err := os.WriteFile(credsPath, body, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	writeCreds(secretToken, time.Now().Add(time.Hour))

	var loadCalls atomic.Int32
	var quotaCalls atomic.Int32
	var rejectNext atomic.Bool
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer "+secretToken {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		if rejectNext.Load() {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		switch {
		case strings.HasSuffix(r.URL.Path, ":loadCodeAssist"):
			loadCalls.Add(1)
			_, _ = w.Write([]byte(`{"cloudaicompanionProject":"demo-project-123"}`))
		case strings.HasSuffix(r.URL.Path, ":retrieveUserQuota"):
			quotaCalls.Add(1)
			var req struct {
				Project string `json:"project"`
			}
			_ = json.NewDecoder(r.Body).Decode(&req)
			if req.Project != "demo-project-123" {
				t.Errorf("retrieveUserQuota project = %q, want demo-project-123", req.Project)
			}
			_, _ = w.Write([]byte(`{"buckets":[{"modelId":"gemini-2.5-pro","remainingFraction":0.75,"resetTime":"2026-08-20T00:00:00Z"}]}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	store, err := newQuotaStateStore(stateDir)
	if err != nil {
		t.Fatal(err)
	}
	var logs []string
	checker := newGeminiUsageCheckerWithOptions(configDir, GeminiQuotaPollOptions{
		Enabled:      true,
		BaseURL:      srv.URL + "/v1internal",
		Interval:     time.Minute,
		StartupDelay: time.Millisecond,
		HTTPClient:   srv.Client(),
		Logf:         func(format string, args ...any) { logs = append(logs, fmt.Sprintf(format, args...)) },
		State:        store,
	})

	// First poll resolves project via loadCodeAssist then fetches quota.
	if wait, err := checker.pollOnce(); err != nil || wait != 0 {
		t.Fatalf("first pollOnce = (%v, %v), want (0, nil)", wait, err)
	}
	// Second poll reuses cached project ID for the same token fingerprint.
	if wait, err := checker.pollOnce(); err != nil || wait != 0 {
		t.Fatalf("second pollOnce = (%v, %v), want (0, nil)", wait, err)
	}
	if loadCalls.Load() != 1 || quotaCalls.Load() != 2 {
		t.Fatalf("calls: load=%d quota=%d, want load=1 quota=2", loadCalls.Load(), quotaCalls.Load())
	}

	status := checker.Status(time.Now())
	if !status.Configured || status.Source != "live" || len(status.Rows) != 1 || status.Rows[0].Percent != 25 {
		t.Fatalf("status = %+v", status)
	}

	// Simulate 401 rejection: token must not be re-sent on the next poll until file changes.
	rejectNext.Store(true)
	if wait, err := checker.pollOnce(); err == nil || wait != quotaTokenRecheck {
		t.Fatalf("rejected poll = (%v, %v), want (%v, err)", wait, err, quotaTokenRecheck)
	}
	callsAfterReject := quotaCalls.Load()
	if _, err := checker.pollOnce(); err == nil {
		t.Fatal("expected held rejected token to return error without hitting server")
	}
	if quotaCalls.Load() != callsAfterReject {
		t.Fatal("rejected token was re-sent to upstream server")
	}

	// Verify the secret token never appears in status JSON, logs, or persisted state.
	statusJSON, _ := json.Marshal(checker.Status(time.Now()))
	stateBytes, _ := os.ReadFile(filepath.Join(stateDir, quotaStateFile))
	for name, blob := range map[string]string{
		"status": string(statusJSON),
		"state":  string(stateBytes),
		"logs":   strings.Join(logs, "\n"),
	} {
		if strings.Contains(blob, secretToken) {
			t.Fatalf("secret token leaked into %s", name)
		}
	}

	// Expired token fails pre-network with credential retry cadence.
	writeCreds(secretToken, time.Now().Add(-time.Minute))
	if wait, err := checker.pollOnce(); err == nil || wait != quotaPollRetryOnCredential {
		t.Fatalf("expired token poll = (%v, %v), want (%v, err)", wait, err, quotaPollRetryOnCredential)
	}
}

func TestGeminiUsageHTTPRouteAndPeerRelay(t *testing.T) {
	now := time.Now()
	configDir := t.TempDir()
	chatsDir := filepath.Join(configDir, "tmp", "proj", "chats")
	if err := os.MkdirAll(chatsDir, 0o755); err != nil {
		t.Fatal(err)
	}
	line := fmt.Sprintf(`{"id":"m1","timestamp":%q,"type":"gemini","tokens":{"total":1234}}`+"\n", now.Format(time.RFC3339))
	if err := os.WriteFile(filepath.Join(chatsDir, "session-1.jsonl"), []byte(line), 0o600); err != nil {
		t.Fatal(err)
	}

	state := NewMemoryRuntimeState()
	checker := newGeminiUsageChecker(configDir)
	checker.Refresh(now)
	state.SetGeminiUsageChecker(checker)

	handler, err := newHTTPHandlerWithState(fakeCollector{}, staticFS, state)
	if err != nil {
		t.Fatalf("newHTTPHandlerWithState: %v", err)
	}
	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "http://127.0.0.1/api/gemini-usage", nil)
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", rec.Code)
	}
	var got GeminiUsageStatus
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if !got.Configured || got.Source != "sessions" || len(got.TokenDays) != tokenUsageDays {
		t.Fatalf("got = %+v", got)
	}
	if got.TokenDays[len(got.TokenDays)-1].Tokens != 1234 {
		t.Fatalf("today tokens = %d, want 1234", got.TokenDays[len(got.TokenDays)-1].Tokens)
	}
	if peerRelayRoutes["gemini-usage"] != "/api/gemini-usage" {
		t.Fatalf("peerRelayRoutes missing gemini-usage: %+v", peerRelayRoutes)
	}
}

func TestScanAntigravityTranscriptsAndQuotaSnapshot(t *testing.T) {
	now := time.Date(2026, 8, 19, 14, 0, 0, 0, time.Local)
	configDir := t.TempDir()
	cliLogs := filepath.Join(configDir, "antigravity-cli", "brain", "conv-1", ".system_generated", "logs")
	appLogs := filepath.Join(configDir, "antigravity", "brain", "conv-2", ".system_generated", "logs")
	for _, dir := range []string{cliLogs, appLogs} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}

	tsToday := now.Add(-30 * time.Minute).Format(time.RFC3339)
	tsYesterday := now.AddDate(0, 0, -1).Format(time.RFC3339)

	// Antigravity CLI transcript:
	// - step 0 is USER_INPUT (ignored)
	// - step 1 appears twice -> deduplicated, latest (1000 + 2000 + 300 = 3300)
	// - transcript_full.jsonl sits beside it and must NOT be double-counted!
	transcript := strings.Join([]string{
		fmt.Sprintf(`{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","created_at":%q}`, tsToday),
		fmt.Sprintf(`{"step_index":1,"source":"MODEL","type":"PLANNER_RESPONSE","created_at":%q,"input_tokens":500,"cache_read_tokens":0,"output_tokens":50}`, tsToday),
		fmt.Sprintf(`{"step_index":1,"source":"MODEL","type":"PLANNER_RESPONSE","created_at":%q,"input_tokens":1000,"cache_read_tokens":2000,"output_tokens":300}`, tsToday),
	}, "\n") + "\n"
	if err := os.WriteFile(filepath.Join(cliLogs, "transcript.jsonl"), []byte(transcript), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(cliLogs, "transcript_full.jsonl"), []byte(transcript), 0o600); err != nil {
		t.Fatal(err)
	}

	// Antigravity App transcript from yesterday: 400 + 600 + 100 = 1100.
	appTranscript := fmt.Sprintf(`{"step_index":1,"source":"MODEL","type":"PLANNER_RESPONSE","created_at":%q,"input_tokens":400,"cache_read_tokens":600,"output_tokens":100}`+"\n", tsYesterday)
	if err := os.WriteFile(filepath.Join(appLogs, "transcript.jsonl"), []byte(appTranscript), 0o600); err != nil {
		t.Fatal(err)
	}

	// Antigravity quota.json written by statusLine hook.
	snapTime := now.Add(-2 * time.Minute).UTC()
	quotaBody := fmt.Sprintf(`{
		"updated_at": %d,
		"plan_tier": "Pro",
		"quota": {
			"gemini-weekly": {
				"remaining_fraction": 0.9378,
				"reset_time": "2026-08-26T07:50:32Z",
				"reset_in_seconds": 560580
			},
			"gemini-5h": {
				"remaining_fraction": 0.80,
				"reset_in_seconds": 10800
			},
			"3p-5h": {
				"remaining_fraction": 1,
				"reset_time": "1970-01-01T00:00:00Z",
				"reset_in_seconds": 0
			},
			"disabled-bucket": {
				"remaining_fraction": 0.10,
				"disabled": true
			}
		}
	}`, snapTime.UnixMilli())
	if err := os.WriteFile(filepath.Join(configDir, "antigravity-cli", "quota.json"), []byte(quotaBody), 0o600); err != nil {
		t.Fatal(err)
	}

	checker := newGeminiUsageChecker(configDir)
	checker.Refresh(now)
	status := checker.Status(now)

	if !status.Configured || status.Source != "snapshot" {
		t.Fatalf("status = %+v, want configured snapshot", status)
	}
	if status.Error != "" {
		t.Fatalf("unexpected error: %q", status.Error)
	}
	if len(status.Rows) != 3 {
		t.Fatalf("len(rows) = %d, want 3: %+v", len(status.Rows), status.Rows)
	}
	// Ordered 5h sessions first (3P, Gemini), weekly second; epoch-0 reset_time omitted.
	if status.Rows[0].ID != "3p_5h" || status.Rows[0].Label != "3P (5h)" || status.Rows[0].Percent != 0 || status.Rows[0].ResetsAt != "" {
		t.Fatalf("row[0] = %+v", status.Rows[0])
	}
	if status.Rows[1].ID != "gemini_5h" || status.Rows[1].Label != "Gemini (5h)" || status.Rows[1].Percent != 20 || status.Rows[1].WindowSeconds != quotaFiveHourSeconds || status.Rows[1].ResetsAt == "" {
		t.Fatalf("row[1] = %+v", status.Rows[1])
	}
	if status.Rows[2].ID != "gemini_weekly" || status.Rows[2].Label != "Weekly (Gemini)" || status.Rows[2].Percent != 6.2 || status.Rows[2].WindowSeconds != quotaWeekSeconds || status.Rows[2].ResetsAt != "2026-08-26T07:50:32Z" {
		t.Fatalf("row[2] = %+v", status.Rows[2])
	}
	if status.QuotaAgeSeconds < 115 || status.QuotaAgeSeconds > 125 {
		t.Fatalf("QuotaAgeSeconds = %d, want ~120", status.QuotaAgeSeconds)
	}

	byDate := map[string]int64{}
	for _, d := range status.TokenDays {
		byDate[d.Date] = d.Tokens
	}
	if got := byDate[now.Format("2006-01-02")]; got != 3300 {
		t.Fatalf("today tokens = %d, want 3300", got)
	}
	if got := byDate[now.AddDate(0, 0, -1).Format("2006-01-02")]; got != 1100 {
		t.Fatalf("yesterday tokens = %d, want 1100", got)
	}
}
