package main

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestSanitizeStatusLineSnapshot(t *testing.T) {
	now := time.Date(2026, 12, 2, 18, 20, 0, 0, time.UTC)

	t.Run("strips private fields and sentinel epoch reset time", func(t *testing.T) {
		raw := `{
			"email": "user@example.com",
			"cwd": "C:\\secret\\project",
			"conversation_title": "Private chat",
			"plan_tier": "Google AI Ultra",
			"quota": {
				"3p-5h": {"remaining_fraction": 1, "reset_time": "1970-01-01T00:00:00Z", "reset_in_seconds": 0},
				"gemini-5h": {"remaining_fraction": 0.94, "reset_time": "2026-12-02T21:43:20Z", "reset_in_seconds": 12470}
			}
		}`
		out, ok, err := sanitizeStatusLineSnapshot([]byte(raw), now)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if !ok {
			t.Fatalf("expected valid snapshot")
		}
		text := string(out)
		for _, forbidden := range []string{"user@example.com", "secret", "Private chat", "1970-01-01T00:00:00Z"} {
			if strings.Contains(text, forbidden) {
				t.Fatalf("sanitized snapshot leaked %q:\n%s", forbidden, text)
			}
		}
		var parsed struct {
			UpdatedAt int64                     `json:"updated_at"`
			PlanTier  string                    `json:"plan_tier"`
			Quota     map[string]map[string]any `json:"quota"`
		}
		if err := json.Unmarshal(out, &parsed); err != nil {
			t.Fatalf("unmarshal sanitized output: %v", err)
		}
		if parsed.UpdatedAt != now.UnixMilli() {
			t.Fatalf("updated_at = %d, want %d", parsed.UpdatedAt, now.UnixMilli())
		}
		if parsed.PlanTier != "Google AI Ultra" {
			t.Fatalf("plan_tier = %q, want Google AI Ultra", parsed.PlanTier)
		}
		if _, exists := parsed.Quota["3p-5h"]["reset_time"]; exists {
			t.Fatalf("expected 1970 reset_time to be removed from 3p-5h")
		}
		if parsed.Quota["gemini-5h"]["reset_time"] != "2026-12-02T21:43:20Z" {
			t.Fatalf("gemini-5h reset_time = %v", parsed.Quota["gemini-5h"]["reset_time"])
		}
	})

	t.Run("ignores empty quota payload", func(t *testing.T) {
		out, ok, err := sanitizeStatusLineSnapshot([]byte(`{"plan_tier":"Pro","quota":{}}`), now)
		if err != nil || ok || len(out) != 0 {
			t.Fatalf("got (%q, %v, %v), want empty non-ok nil", out, ok, err)
		}
	})

	t.Run("ignores empty input", func(t *testing.T) {
		out, ok, err := sanitizeStatusLineSnapshot([]byte("   \n"), now)
		if err != nil || ok || len(out) != 0 {
			t.Fatalf("got (%q, %v, %v), want empty non-ok nil", out, ok, err)
		}
	})
}

func TestWriteFileAtomicReplacesExisting(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "nested", "quota.json")
	if err := writeFileAtomic(path, []byte(`{"v":1}`), 0o600); err != nil {
		t.Fatalf("first write: %v", err)
	}
	if err := writeFileAtomic(path, []byte(`{"v":2}`), 0o600); err != nil {
		t.Fatalf("second write: %v", err)
	}
	got, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read back: %v", err)
	}
	if string(got) != `{"v":2}` {
		t.Fatalf("content = %q, want {\"v\":2}", got)
	}
}

func TestReadSnapshotAge(t *testing.T) {
	dir := t.TempDir()
	now := time.Date(2026, 12, 2, 18, 20, 0, 0, time.UTC)

	msPath := filepath.Join(dir, "ms.json")
	snapTime := now.Add(-90 * time.Second)
	body, _ := json.Marshal(map[string]any{
		"updated_at": snapTime.UnixMilli(),
		"quota":      map[string]any{"gemini-5h": map[string]any{"remaining_fraction": 0.9}},
	})
	if err := os.WriteFile(msPath, body, 0o600); err != nil {
		t.Fatal(err)
	}
	age, ok := readSnapshotAge(msPath, now)
	if !ok || age != 90*time.Second {
		t.Fatalf("readSnapshotAge = (%s, %v), want (1m30s, true)", age, ok)
	}

	emptyPath := filepath.Join(dir, "empty.json")
	if err := os.WriteFile(emptyPath, []byte(`{"updated_at":1,"quota":{}}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, ok := readSnapshotAge(emptyPath, now); ok {
		t.Fatalf("expected empty quota to report ok=false")
	}
}

func TestResolveQuotaPath(t *testing.T) {
	home := func() (string, error) { return filepath.Join("C:", "Users", "alice"), nil }

	cases := []struct {
		name     string
		explicit string
		env      map[string]string
		want     string
	}{
		{
			name:     "explicit wins",
			explicit: filepath.Join("D:", "custom", "quota.json"),
			env:      map[string]string{"SYSMON_GEMINI_CONFIG_DIR": "X"},
			want:     filepath.Join("D:", "custom", "quota.json"),
		},
		{
			name: "sysmon gemini config dir",
			env:  map[string]string{"SYSMON_GEMINI_CONFIG_DIR": filepath.Join("E:", "gem")},
			want: filepath.Join("E:", "gem", "antigravity-cli", "quota.json"),
		},
		{
			name: "gemini cli home",
			env:  map[string]string{"GEMINI_CLI_HOME": filepath.Join("E:", "cli-home")},
			want: filepath.Join("E:", "cli-home", ".gemini", "antigravity-cli", "quota.json"),
		},
		{
			name: "default home dir",
			env:  map[string]string{},
			want: filepath.Join("C:", "Users", "alice", ".gemini", "antigravity-cli", "quota.json"),
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, err := resolveQuotaPath(tc.explicit, func(k string) string { return tc.env[k] }, home)
			if err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if got != tc.want {
				t.Fatalf("got %q, want %q", got, tc.want)
			}
		})
	}
}

func TestBuildStatusLineSettings(t *testing.T) {
	winCmd := buildStatusLineCommand(`C:\Users\alice\AppData\Local\SysmonAgent\agy-quota-refresh.exe`, "windows")
	if strings.Contains(winCmd, `"`) {
		t.Fatalf("windows command must not contain double quotes: %q", winCmd)
	}
	if !strings.HasSuffix(winCmd, " -write-statusline-env") {
		t.Fatalf("windows command = %q", winCmd)
	}
	unixCmd := buildStatusLineCommand(`/opt/my app/agy-quota-refresh`, "linux")
	if unixCmd != `'/opt/my app/agy-quota-refresh' -write-statusline-env` {
		t.Fatalf("unix command = %q", unixCmd)
	}
	raw, err := buildStatusLineSettings(`/usr/local/bin/agy-quota-refresh`, t.TempDir(), "linux")
	if err != nil {
		t.Fatalf("buildStatusLineSettings: %v", err)
	}
	var parsed map[string]any
	if err := json.Unmarshal(raw, &parsed); err != nil {
		t.Fatalf("unmarshal settings: %v", err)
	}
	if _, ok := parsed["statusLine"].(map[string]any); !ok {
		t.Fatalf("missing statusLine object in %s", raw)
	}

	// Paths with spaces on Windows get a quote-free .cmd trampoline.
	winTmp := t.TempDir()
	spacedRaw, err := buildStatusLineSettings(`C:\Program Files\Sysmon Agent\agy-quota-refresh.exe`, winTmp, "windows")
	if err != nil {
		t.Fatalf("buildStatusLineSettings (spaced): %v", err)
	}
	var spacedParsed struct {
		StatusLine struct {
			Command string `json:"command"`
		} `json:"statusLine"`
	}
	if err := json.Unmarshal(spacedRaw, &spacedParsed); err != nil {
		t.Fatalf("unmarshal spaced settings: %v", err)
	}
	if !strings.HasSuffix(strings.ToLower(spacedParsed.StatusLine.Command), "/sink.cmd") &&
		!strings.HasSuffix(strings.ToLower(spacedParsed.StatusLine.Command), "sink.cmd") {
		t.Fatalf("expected sink.cmd trampoline, got %q", spacedParsed.StatusLine.Command)
	}
}

func TestNextBackoff(t *testing.T) {
	base := 5 * time.Minute
	want := []struct {
		failures int
		dur      time.Duration
	}{
		{0, 5 * time.Minute},
		{1, 5 * time.Minute},
		{2, 10 * time.Minute},
		{3, 20 * time.Minute},
		{4, 30 * time.Minute},
		{10, 30 * time.Minute},
	}
	for _, tc := range want {
		if got := nextBackoff(tc.failures, base); got != tc.dur {
			t.Fatalf("nextBackoff(%d, %s) = %s, want %s", tc.failures, base, got, tc.dur)
		}
	}
}

func TestRunDaemonSkipsFreshAndRetriesFailures(t *testing.T) {
	dir := t.TempDir()
	outPath := filepath.Join(dir, "quota.json")
	now := time.Date(2026, 12, 2, 18, 20, 0, 0, time.UTC)

	// Fresh snapshot should cause initial attempt to skip refresh.
	freshBody, _ := json.Marshal(map[string]any{
		"updated_at": now.Add(-10 * time.Second).UnixMilli(),
		"quota":      map[string]any{"gemini-5h": map[string]any{"remaining_fraction": 0.9}},
	})
	if err := os.WriteFile(outPath, freshBody, 0o600); err != nil {
		t.Fatal(err)
	}

	ctx, cancel := context.WithCancel(context.Background())
	var calls atomic.Int32
	done := make(chan struct{})
	go func() {
		defer close(done)
		runDaemon(ctx, daemonConfig{
			interval:   50 * time.Millisecond,
			minAge:     time.Minute,
			wakePeriod: 10 * time.Millisecond,
			outPath:    outPath,
			now:        func() time.Time { return now },
			refresh: func(context.Context) error {
				calls.Add(1)
				return errors.New("should not run while fresh")
			},
		})
	}()
	time.Sleep(35 * time.Millisecond)
	cancel()
	<-done
	if calls.Load() != 0 {
		t.Fatalf("expected 0 refreshes while fresh, got %d", calls.Load())
	}

	// Stale snapshot should trigger refresh immediately and log once on repeated failure.
	staleBody, _ := json.Marshal(map[string]any{
		"updated_at": now.Add(-10 * time.Minute).UnixMilli(),
		"quota":      map[string]any{"gemini-5h": map[string]any{"remaining_fraction": 0.9}},
	})
	if err := os.WriteFile(outPath, staleBody, 0o600); err != nil {
		t.Fatal(err)
	}

	ctx2, cancel2 := context.WithCancel(context.Background())
	var calls2 atomic.Int32
	var logs int32
	done2 := make(chan struct{})
	go func() {
		defer close(done2)
		runDaemon(ctx2, daemonConfig{
			interval:   20 * time.Millisecond,
			minAge:     time.Minute,
			wakePeriod: 10 * time.Millisecond,
			outPath:    outPath,
			logf: func(format string, args ...any) {
				atomic.AddInt32(&logs, 1)
				if strings.Contains(format, "recovered") {
					cancel2()
				}
			},
			refresh: func(context.Context) error {
				n := calls2.Add(1)
				if n == 1 {
					return errors.New("boom")
				}
				return nil
			},
		})
	}()
	select {
	case <-done2:
	case <-time.After(2 * time.Second):
		cancel2()
		t.Fatal("daemon did not stop in time")
	}
	if calls2.Load() < 2 {
		t.Fatalf("expected failure + recovery refresh, got %d calls", calls2.Load())
	}
	if atomic.LoadInt32(&logs) < 2 {
		t.Fatalf("expected failure + recovery log entries, got %d", atomic.LoadInt32(&logs))
	}
}

func TestAgyEnvironmentSetsTheSinkAndTurnsAutoUpdateOff(t *testing.T) {
	got := agyEnvironment([]string{
		"PATH=/bin",
		statusLineOutEnvVar + "=/stale/quota.json",
		agyNoAutoUpdateEnvVar + "=1",
		"HOME=/home/u",
	}, "/tmp/quota.json")

	want := []string{
		"PATH=/bin",
		"HOME=/home/u",
		statusLineOutEnvVar + "=/tmp/quota.json",
		// agy ignores "1"; only "true" turns its background updater off.
		agyNoAutoUpdateEnvVar + "=true",
	}
	if len(got) != len(want) {
		t.Fatalf("agyEnvironment = %q, want %q", got, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("agyEnvironment[%d] = %q, want %q (all: %q)", i, got[i], want[i], got)
		}
	}
}
