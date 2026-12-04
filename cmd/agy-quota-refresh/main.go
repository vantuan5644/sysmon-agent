package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"
)

const (
	defaultInterval       = 5 * time.Minute
	minInterval           = 1 * time.Minute
	defaultTimeout        = 20 * time.Second
	minTimeout            = 2 * time.Second
	maxTimeout            = 2 * time.Minute
	defaultDaemonMinAge   = 2 * time.Minute
	maxBackoffInterval    = 30 * time.Minute
	maxStatusLineBytes    = 1 << 20
	maxLogBytes           = 256 << 10
	statusLineOutEnvVar   = "SYSMON_AGY_QUOTA_OUT"
	agyNoAutoUpdateEnvVar = "AGY_CLI_DISABLE_AUTO_UPDATE"
	epochZeroResetTime    = "1970-01-01T00:00:00Z"
	daemonWakeCheckPeriod = 30 * time.Second
)

func main() {
	writeStatusLine := flag.String("write-statusline", "", "read Antigravity statusLine JSON from stdin and atomically write a sanitized quota.json to this path")
	writeStatusLineEnv := flag.Bool("write-statusline-env", false, "like -write-statusline, reading the destination path from "+statusLineOutEnvVar)
	agyBin := flag.String("agy", "", "path to the agy CLI executable (defaults to PATH or standard install location)")
	outPath := flag.String("out", "", "path to quota.json (defaults to <gemini-dir>/antigravity-cli/quota.json)")
	timeout := flag.Duration("timeout", defaultTimeout, "maximum wait for one agy refresh (2s to 2m)")
	daemon := flag.Bool("daemon", false, "run continuously and refresh quota.json on -interval")
	interval := flag.Duration("interval", defaultInterval, "refresh interval in -daemon mode (minimum 1m)")
	minAge := flag.Duration("min-age", -1, "skip refresh when quota.json is already newer than this duration (default 0 one-shot, 2m in -daemon mode)")
	logPath := flag.String("log", "", "optional log file path (truncated automatically above 256 KiB)")
	verbose := flag.Bool("verbose", false, "log successful refreshes in addition to errors")
	flag.Parse()

	if *writeStatusLine != "" || *writeStatusLineEnv {
		dest := strings.TrimSpace(*writeStatusLine)
		if dest == "" {
			dest = strings.TrimSpace(os.Getenv(statusLineOutEnvVar))
		}
		if dest != "" {
			_ = runStatusLineSink(os.Stdin, dest, time.Now)
		}
		return
	}

	logger, closeLog := configureLogger(*logPath)
	defer closeLog()

	if *timeout < minTimeout || *timeout > maxTimeout {
		logger.Fatalf("timeout %s must be between %s and %s", *timeout, minTimeout, maxTimeout)
	}
	if *daemon && *interval < minInterval {
		logger.Fatalf("interval %s must be at least %s", *interval, minInterval)
	}

	effectiveMinAge := *minAge
	if effectiveMinAge < 0 {
		if *daemon {
			effectiveMinAge = defaultDaemonMinAge
		} else {
			effectiveMinAge = 0
		}
	}

	resolvedOut, err := resolveQuotaPath(*outPath, os.Getenv, os.UserHomeDir)
	if err != nil {
		logger.Fatalf("resolve quota.json path: %v", err)
	}
	resolvedAgy, err := resolveAgyBinary(*agyBin)
	if err != nil {
		logger.Fatalf("resolve agy binary: %v", err)
	}
	selfExe, err := os.Executable()
	if err != nil {
		logger.Fatalf("resolve executable path: %v", err)
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	refresh := func(runCtx context.Context) error {
		return refreshQuotaOnce(runCtx, selfExe, resolvedAgy, resolvedOut, *timeout)
	}

	if !*daemon {
		if effectiveMinAge > 0 {
			if age, ok := readSnapshotAge(resolvedOut, time.Now()); ok && age < effectiveMinAge {
				if *verbose {
					logger.Printf("quota.json is fresh (%s old < %s); skipping", age.Round(time.Second), effectiveMinAge)
				}
				return
			}
		}
		started := time.Now()
		if err := refresh(ctx); err != nil {
			logger.Fatalf("refresh failed: %v", err)
		}
		if *verbose {
			logger.Printf("refreshed %s in %s", resolvedOut, time.Since(started).Round(time.Millisecond))
		}
		return
	}

	release, acquired := acquireInstanceLock("SysmonAgyQuotaRefresh")
	if !acquired {
		logger.Printf("another agy-quota-refresh daemon is already running; exiting")
		return
	}
	defer release()

	logger.Printf("starting agy-quota-refresh daemon (interval=%s, min-age=%s, out=%s)", *interval, effectiveMinAge, resolvedOut)
	runDaemon(ctx, daemonConfig{
		interval:   *interval,
		minAge:     effectiveMinAge,
		wakePeriod: daemonWakeCheckPeriod,
		outPath:    resolvedOut,
		verbose:    *verbose,
		now:        time.Now,
		logf:       logger.Printf,
		refresh:    refresh,
	})
	logger.Printf("agy-quota-refresh daemon stopped")
}

func configureLogger(path string) (*log.Logger, func()) {
	path = strings.TrimSpace(path)
	if path == "" {
		return log.New(os.Stderr, "", log.LstdFlags), func() {}
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return log.New(os.Stderr, "", log.LstdFlags), func() {}
	}
	if info, err := os.Stat(path); err == nil && info.Size() > maxLogBytes {
		_ = os.Truncate(path, 0)
	}
	f, err := os.OpenFile(path, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600)
	if err != nil {
		return log.New(os.Stderr, "", log.LstdFlags), func() {}
	}
	return log.New(f, "", log.LstdFlags), func() { _ = f.Close() }
}

func resolveQuotaPath(explicit string, getenv func(string) string, homeDir func() (string, error)) (string, error) {
	if trimmed := strings.TrimSpace(explicit); trimmed != "" {
		return filepath.Clean(trimmed), nil
	}
	var geminiDir string
	if dir := strings.TrimSpace(getenv("SYSMON_GEMINI_CONFIG_DIR")); dir != "" {
		geminiDir = dir
	} else if cliHome := strings.TrimSpace(getenv("GEMINI_CLI_HOME")); cliHome != "" {
		geminiDir = filepath.Join(cliHome, ".gemini")
	} else {
		home, err := homeDir()
		if err != nil || strings.TrimSpace(home) == "" {
			return "", errors.New("cannot determine user home directory; pass -out")
		}
		geminiDir = filepath.Join(home, ".gemini")
	}
	return filepath.Join(geminiDir, "antigravity-cli", "quota.json"), nil
}

func resolveAgyBinary(explicit string) (string, error) {
	if trimmed := strings.TrimSpace(explicit); trimmed != "" {
		if _, err := os.Stat(trimmed); err != nil {
			return "", fmt.Errorf("agy binary %q: %w", trimmed, err)
		}
		return trimmed, nil
	}
	if found, err := exec.LookPath("agy"); err == nil {
		return found, nil
	}
	if fallback := defaultAgyBinaryFallback(); fallback != "" {
		if _, err := os.Stat(fallback); err == nil {
			return fallback, nil
		}
	}
	return "", errors.New("agy CLI not found on PATH; pass -agy with its executable path")
}

// sanitizeStatusLineSnapshot filters an Antigravity statusLine JSON payload down
// to updated_at, optional plan_tier, and cleaned quota buckets (omitting email,
// workspace paths, titles, and sentinel 1970 reset_time values).
func sanitizeStatusLineSnapshot(raw []byte, now time.Time) ([]byte, bool, error) {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 {
		return nil, false, nil
	}
	var payload struct {
		PlanTier string                     `json:"plan_tier"`
		Quota    map[string]json.RawMessage `json:"quota"`
	}
	if err := json.Unmarshal(trimmed, &payload); err != nil {
		return nil, false, err
	}
	if len(payload.Quota) == 0 {
		return nil, false, nil
	}
	cleaned := make(map[string]map[string]any, len(payload.Quota))
	for k, v := range payload.Quota {
		var entry map[string]any
		if err := json.Unmarshal(v, &entry); err != nil || len(entry) == 0 {
			continue
		}
		if rt, ok := entry["reset_time"].(string); ok && strings.TrimSpace(rt) == epochZeroResetTime {
			delete(entry, "reset_time")
		}
		cleaned[k] = entry
	}
	if len(cleaned) == 0 {
		return nil, false, nil
	}
	snapshot := struct {
		UpdatedAt int64                     `json:"updated_at"`
		PlanTier  string                    `json:"plan_tier,omitempty"`
		Quota     map[string]map[string]any `json:"quota"`
	}{
		UpdatedAt: now.UTC().UnixMilli(),
		PlanTier:  strings.TrimSpace(payload.PlanTier),
		Quota:     cleaned,
	}
	encoded, err := json.MarshalIndent(snapshot, "", "  ")
	if err != nil {
		return nil, false, err
	}
	encoded = append(encoded, '\n')
	return encoded, true, nil
}

func runStatusLineSink(r io.Reader, dest string, now func() time.Time) error {
	raw, err := io.ReadAll(io.LimitReader(r, maxStatusLineBytes))
	if err != nil {
		return err
	}
	encoded, ok, err := sanitizeStatusLineSnapshot(raw, now())
	if err != nil || !ok {
		return err
	}
	return writeFileAtomic(dest, encoded, 0o600)
}

func writeFileAtomic(path string, data []byte, perm os.FileMode) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(dir, ".quota-*.tmp")
	if err != nil {
		return err
	}
	tmpName := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpName)
		}
	}()
	if runtime.GOOS != "windows" {
		if err := tmp.Chmod(perm); err != nil {
			_ = tmp.Close()
			return err
		}
	}
	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	if err := os.Rename(tmpName, path); err != nil {
		return err
	}
	cleanup = false
	return nil
}

func buildStatusLineCommand(selfExe, goos string) string {
	if goos == "windows" {
		// Antigravity invokes statusLine.command via Go's exec.Command("cmd", "/c", command),
		// which escapes embedded double quotes into \". Keep native backslashes and no quotes.
		return selfExe + " -write-statusline-env"
	}
	escaped := strings.ReplaceAll(selfExe, "'", `'\''`)
	return "'" + escaped + "' -write-statusline-env"
}

func buildStatusLineSettings(selfExe, tmpDir, goos string) ([]byte, error) {
	cmd := buildStatusLineCommand(selfExe, goos)
	if goos == "windows" && strings.ContainsAny(selfExe, " \t&()^%!;,=") {
		// Wrap paths with spaces/metacharacters in a temp .cmd trampoline whose
		// path has no spaces (falling back to the short 8.3 path when needed).
		wrapperPath := filepath.Join(tmpDir, "sink.cmd")
		script := "@echo off\r\n\"" + selfExe + "\" -write-statusline-env\r\n"
		if err := os.WriteFile(wrapperPath, []byte(script), 0o600); err != nil {
			return nil, fmt.Errorf("write statusLine wrapper: %w", err)
		}
		cmd = shortPathOrOriginal(wrapperPath)
	}
	settings := map[string]any{
		"statusLine": map[string]any{
			"type":               "command",
			"command":            cmd,
			"enabled":            true,
			"stack_with_default": false,
		},
		"showTips":      false,
		"notifications": false,
	}
	return json.Marshal(settings)
}

func refreshQuotaOnce(ctx context.Context, selfExe, agyBin, outPath string, timeout time.Duration) error {
	tmpDir, err := os.MkdirTemp("", "agy-quota-refresh-*")
	if err != nil {
		return fmt.Errorf("create temp dir: %w", err)
	}
	defer os.RemoveAll(tmpDir)

	settingsData, err := buildStatusLineSettings(selfExe, tmpDir, runtime.GOOS)
	if err != nil {
		return fmt.Errorf("encode settings: %w", err)
	}
	settingsPath := filepath.Join(tmpDir, "settings.json")
	if err := os.WriteFile(settingsPath, settingsData, 0o600); err != nil {
		return fmt.Errorf("write temp settings: %w", err)
	}
	tmpQuotaPath := filepath.Join(tmpDir, "quota.json")

	runCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	if err := runAgyInPTY(runCtx, agyBin, settingsPath, tmpQuotaPath); err != nil {
		return err
	}

	data, err := os.ReadFile(tmpQuotaPath)
	if err != nil {
		return fmt.Errorf("read refreshed quota: %w", err)
	}
	if !isValidQuotaSnapshot(data) {
		return errors.New("refreshed quota snapshot was empty or invalid")
	}
	if err := writeFileAtomic(outPath, data, 0o600); err != nil {
		return fmt.Errorf("write %s: %w", outPath, err)
	}
	return nil
}

// agyEnvironment is the environment agy runs in: environ with the status-line
// destination set and agy's auto-updater switched off.
//
// agy checks for an update at most every 15 minutes and does it in a second
// agy process with a console of its own. Started from this windowless daemon,
// that console became a real terminal window on Windows for about 160 ms,
// taking focus from a full-screen game every third refresh (2026-12-03). agy
// honours the switch only for the value "true"; "1" is ignored. Interactive
// agy sessions still update the CLI.
func agyEnvironment(environ []string, tmpQuotaPath string) []string {
	set := []struct{ key, value string }{
		{statusLineOutEnvVar, tmpQuotaPath},
		{agyNoAutoUpdateEnvVar, "true"},
	}
	out := make([]string, 0, len(environ)+len(set))
	for _, kv := range environ {
		name, _, _ := strings.Cut(kv, "=")
		replaced := false
		for _, s := range set {
			// Windows environment names are case-insensitive.
			if name == s.key || (runtime.GOOS == "windows" && strings.EqualFold(name, s.key)) {
				replaced = true
				break
			}
		}
		if !replaced {
			out = append(out, kv)
		}
	}
	for _, s := range set {
		out = append(out, s.key+"="+s.value)
	}
	return out
}

func isValidQuotaSnapshot(data []byte) bool {
	var snap struct {
		Quota map[string]json.RawMessage `json:"quota"`
	}
	return json.Unmarshal(data, &snap) == nil && len(snap.Quota) > 0
}

func readSnapshotAge(path string, now time.Time) (time.Duration, bool) {
	info, err := os.Stat(path)
	if err != nil {
		return 0, false
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return 0, false
	}
	var snap struct {
		UpdatedAt json.RawMessage            `json:"updated_at"`
		Quota     map[string]json.RawMessage `json:"quota"`
	}
	if err := json.Unmarshal(data, &snap); err != nil || len(snap.Quota) == 0 {
		return 0, false
	}
	at := parseSnapshotTimestamp(snap.UpdatedAt)
	if at.IsZero() {
		at = info.ModTime().UTC()
	}
	if at.After(now) {
		return 0, true
	}
	return now.Sub(at), true
}

func parseSnapshotTimestamp(raw json.RawMessage) time.Time {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		return time.Time{}
	}
	var num float64
	if err := json.Unmarshal(trimmed, &num); err == nil && num > 0 {
		if num < 1e12 {
			return time.Unix(int64(num), 0).UTC()
		}
		sec := int64(num) / 1000
		nsec := (int64(num) % 1000) * int64(time.Millisecond)
		return time.Unix(sec, nsec).UTC()
	}
	var text string
	if err := json.Unmarshal(trimmed, &text); err == nil {
		if parsed, err := time.Parse(time.RFC3339Nano, strings.TrimSpace(text)); err == nil {
			return parsed.UTC()
		}
	}
	return time.Time{}
}

func nextBackoff(failures int, base time.Duration) time.Duration {
	if base <= 0 {
		base = defaultInterval
	}
	if failures <= 0 {
		return base
	}
	wait := base
	for i := 1; i < failures && wait < maxBackoffInterval; i++ {
		wait *= 2
	}
	if wait > maxBackoffInterval {
		wait = maxBackoffInterval
	}
	if wait < base {
		return base
	}
	return wait
}

type daemonConfig struct {
	interval   time.Duration
	minAge     time.Duration
	wakePeriod time.Duration
	outPath    string
	verbose    bool
	now        func() time.Time
	logf       func(format string, args ...any)
	refresh    func(context.Context) error
}

func runDaemon(ctx context.Context, cfg daemonConfig) {
	if cfg.now == nil {
		cfg.now = time.Now
	}
	if cfg.logf == nil {
		cfg.logf = func(string, ...any) {}
	}
	if cfg.wakePeriod <= 0 {
		cfg.wakePeriod = daemonWakeCheckPeriod
	}

	var (
		failures    int
		lastFailure string
		nextDue     = cfg.now()
	)

	attempt := func() {
		now := cfg.now()
		if cfg.minAge > 0 {
			if age, ok := readSnapshotAge(cfg.outPath, now); ok && age < cfg.minAge {
				nextDue = now.Add(cfg.interval - age)
				if nextDue.Before(now.Add(cfg.wakePeriod)) {
					nextDue = now.Add(cfg.wakePeriod)
				}
				return
			}
		}
		started := cfg.now()
		err := cfg.refresh(ctx)
		if ctx.Err() != nil {
			return
		}
		doneAt := cfg.now()
		if err != nil {
			failures++
			wait := nextBackoff(failures, cfg.interval)
			nextDue = doneAt.Add(wait)
			reason := err.Error()
			if reason != lastFailure {
				cfg.logf("quota refresh failed (retry in %s): %s", wait, reason)
				lastFailure = reason
			}
			return
		}
		if lastFailure != "" {
			cfg.logf("quota refresh recovered")
			lastFailure = ""
		} else if cfg.verbose {
			cfg.logf("quota refreshed in %s", doneAt.Sub(started).Round(time.Millisecond))
		}
		failures = 0
		nextDue = doneAt.Add(cfg.interval)
	}

	attempt()
	ticker := time.NewTicker(cfg.wakePeriod)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			// Compare wall-clock timestamps so waking from OS sleep refreshes promptly.
			if !cfg.now().Before(nextDue) {
				attempt()
			}
		}
	}
}
