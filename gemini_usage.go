package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Google Gemini usage surface (local 7-day token history + quota windows).
//
// Supports both Gemini CLI (@google/gemini-cli) and Google Antigravity
// (Antigravity CLI / App), both of which live under ~/.gemini:
//
//   - Gemini CLI transcripts:  <config>/tmp/<project>/chats/*.jsonl (and legacy *.json)
//   - Antigravity transcripts: <config>/antigravity-cli/brain/<id>/.system_generated/logs/transcript.jsonl
//                              <config>/antigravity/brain/<id>/.system_generated/logs/transcript.jsonl
//   - Antigravity quota file:  <config>/antigravity-cli/quota.json (or antigravity/quota.json, quota.json)
//                              written by an Antigravity statusLine hook from its native quota JSON
//   - Gemini CLI live quota:   opt-in -gemini-quota-poll via <config>/oauth_creds.json
//
// Just like claudeUsageScanner and codexUsageScanner, steady-state 30 s passes
// do not re-read unchanged transcripts: JSONL files advance a transcriptCursor
// and legacy JSON files skip reads while (size, mtime) are unchanged.

type geminiTokensSummary struct {
	Input    int64 `json:"input"`
	Output   int64 `json:"output"`
	Cached   int64 `json:"cached"`
	Thoughts int64 `json:"thoughts"`
	Tool     int64 `json:"tool"`
	Total    int64 `json:"total"`
}

type geminiMessageRecord struct {
	ID        string               `json:"id"`
	Timestamp string               `json:"timestamp"`
	Type      string               `json:"type"`
	Tokens    *geminiTokensSummary `json:"tokens"`
}

type geminiConversationFile struct {
	Messages []geminiMessageRecord `json:"messages"`
}

type geminiSetCheckpoint struct {
	Set *struct {
		Messages []geminiMessageRecord `json:"messages"`
	} `json:"$set"`
}

type antigravityTranscriptEvent struct {
	StepIndex           int64  `json:"step_index"`
	Type                string `json:"type"`
	CreatedAt           string `json:"created_at"`
	InputTokens         int64  `json:"input_tokens"`
	CacheReadTokens     int64  `json:"cache_read_tokens"`
	CacheCreationTokens int64  `json:"cache_creation_tokens"`
	OutputTokens        int64  `json:"output_tokens"`
}

type geminiUsageRecord struct {
	id    string
	at    time.Time
	total int64
}

type geminiChatKind uint8

const (
	geminiKindJSONL geminiChatKind = iota + 1
	geminiKindJSON
	geminiKindAntigravityJSONL
)

type geminiChatFile struct {
	path string
	kind geminiChatKind
}

func geminiTokenCount(tokens *geminiTokensSummary) int64 {
	if tokens == nil {
		return 0
	}
	if tokens.Total > 0 {
		return tokens.Total
	}
	// In Gemini API usageMetadata, promptTokenCount (input) already includes
	// cachedContentTokenCount (cached), so avoid double-counting cached when
	// input is present.
	if tokens.Input > 0 {
		return sumNonNegativeTokens(tokens.Input, tokens.Output, tokens.Thoughts, tokens.Tool)
	}
	return sumNonNegativeTokens(tokens.Cached, tokens.Output, tokens.Thoughts, tokens.Tool)
}

func geminiRecordFromMessage(msg geminiMessageRecord) (geminiUsageRecord, bool) {
	if msg.Type != "gemini" || msg.Tokens == nil {
		return geminiUsageRecord{}, false
	}
	at, err := time.Parse(time.RFC3339Nano, strings.TrimSpace(msg.Timestamp))
	if err != nil {
		return geminiUsageRecord{}, false
	}
	total := geminiTokenCount(msg.Tokens)
	if total <= 0 {
		return geminiUsageRecord{}, false
	}
	return geminiUsageRecord{
		id:    strings.TrimSpace(msg.ID),
		at:    at.In(time.Local),
		total: total,
	}, true
}

// recentGeminiChatFiles collects recent Gemini CLI chat files under
// <configDir>/tmp/*/chats/ and Antigravity transcript.jsonl files under
// <configDir>/antigravity{,-cli}/brain/*/.system_generated/logs/.
func recentGeminiChatFiles(configDir string, since time.Time) ([]geminiChatFile, error) {
	var files []geminiChatFile

	tmpRoot := filepath.Join(configDir, "tmp")
	err := filepath.WalkDir(tmpRoot, func(path string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if entry.IsDir() {
			return nil
		}
		ext := strings.ToLower(filepath.Ext(entry.Name()))
		if ext != ".jsonl" && ext != ".json" {
			return nil
		}
		rel, err := filepath.Rel(tmpRoot, path)
		if err != nil || !pathHasSegment(rel, "chats") {
			return nil
		}
		info, err := entry.Info()
		if err != nil {
			return err
		}
		if !info.ModTime().Before(since) {
			kind := geminiKindJSON
			if ext == ".jsonl" {
				kind = geminiKindJSONL
			}
			files = append(files, geminiChatFile{path: path, kind: kind})
		}
		return nil
	})
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}

	for _, subdir := range []string{"antigravity-cli", "antigravity"} {
		brainRoot := filepath.Join(configDir, subdir, "brain")
		entries, err := os.ReadDir(brainRoot)
		if err != nil {
			if errors.Is(err, os.ErrNotExist) {
				continue
			}
			return nil, err
		}
		for _, entry := range entries {
			if !entry.IsDir() {
				continue
			}
			// Read only transcript.jsonl (never transcript_full.jsonl) to avoid double counting.
			p := filepath.Join(brainRoot, entry.Name(), ".system_generated", "logs", "transcript.jsonl")
			info, err := os.Stat(p)
			if err != nil {
				if errors.Is(err, os.ErrNotExist) {
					continue
				}
				return nil, err
			}
			if !info.IsDir() && !info.ModTime().Before(since) {
				files = append(files, geminiChatFile{path: p, kind: geminiKindAntigravityJSONL})
			}
		}
	}

	sort.Slice(files, func(i, j int) bool {
		return files[i].path < files[j].path
	})
	return files, nil
}

func pathHasSegment(relPath, target string) bool {
	parts := strings.Split(filepath.ToSlash(relPath), "/")
	// Exclude the filename itself (the last element).
	for i := 0; i < len(parts)-1; i++ {
		if parts[i] == target {
			return true
		}
	}
	return false
}

// geminiChatState caches parsed records for one session file (append-only
// JSONL via transcriptCursor, or legacy JSON via size+mtime).
type geminiChatState struct {
	kind    geminiChatKind
	path    string
	cursor  transcriptCursor
	size    int64
	modTime time.Time
	records []geminiUsageRecord
	byID    map[string]int
}

func (s *geminiChatState) reset() {
	s.records = nil
	s.byID = nil
}

func (s *geminiChatState) dropBefore(start time.Time) {
	kept := s.records[:0]
	for _, record := range s.records {
		if !record.at.Before(start) {
			kept = append(kept, record)
		}
	}
	if len(kept) == len(s.records) {
		return
	}
	clear(s.records[len(kept):])
	s.records = kept
	if s.byID != nil {
		clear(s.byID)
		for i, record := range s.records {
			if record.id != "" {
				s.byID[record.id] = i
			}
		}
	}
}

func (s *geminiChatState) upsert(record geminiUsageRecord) {
	if record.id != "" {
		if idx, ok := s.byID[record.id]; ok {
			// Gemini CLI's pushMessage (and Antigravity step updates) can append
			// an updated copy of the same record; keep one entry per id.
			s.records[idx] = record
			return
		}
		if s.byID == nil {
			s.byID = make(map[string]int)
		}
		s.byID[record.id] = len(s.records)
	}
	s.records = append(s.records, record)
}

var (
	geminiTokensMarker       = []byte(`"tokens"`)
	geminiSetMarker          = []byte(`"$set"`)
	antigravityPlannerMarker = []byte(`"PLANNER_RESPONSE"`)
)

func (s *geminiChatState) addGeminiLine(line []byte) {
	if !bytes.Contains(line, geminiTokensMarker) {
		return
	}
	var msg geminiMessageRecord
	if err := json.Unmarshal(line, &msg); err == nil && msg.Type == "gemini" {
		if record, ok := geminiRecordFromMessage(msg); ok {
			s.upsert(record)
		}
		return
	}
	// Legacy full-history checkpoint inside JSONL ($set.messages).
	if bytes.Contains(line, geminiSetMarker) {
		var checkpoint geminiSetCheckpoint
		if err := json.Unmarshal(line, &checkpoint); err == nil && checkpoint.Set != nil {
			for _, m := range checkpoint.Set.Messages {
				if record, ok := geminiRecordFromMessage(m); ok {
					s.upsert(record)
				}
			}
		}
	}
}

func (s *geminiChatState) addAntigravityLine(line []byte) {
	if !bytes.Contains(line, antigravityPlannerMarker) {
		return
	}
	var event antigravityTranscriptEvent
	if err := json.Unmarshal(line, &event); err != nil {
		return
	}
	if event.Type != "PLANNER_RESPONSE" {
		return
	}
	at, err := time.Parse(time.RFC3339Nano, strings.TrimSpace(event.CreatedAt))
	if err != nil {
		return
	}
	// Antigravity reports non-cached input_tokens and cache_read_tokens separately.
	total := sumNonNegativeTokens(
		event.InputTokens,
		event.CacheReadTokens,
		event.CacheCreationTokens,
		event.OutputTokens,
	)
	if total <= 0 {
		return
	}
	id := "agy:" + s.path + "#" + strconv.FormatInt(event.StepIndex, 10)
	s.upsert(geminiUsageRecord{
		id:    id,
		at:    at.In(time.Local),
		total: total,
	})
}

func (s *geminiChatState) refreshJSON(path string) error {
	info, err := os.Stat(path)
	if err != nil {
		return err
	}
	if !s.modTime.IsZero() && info.Size() == s.size && info.ModTime().Equal(s.modTime) {
		return nil
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	var conv geminiConversationFile
	if err := json.Unmarshal(data, &conv); err != nil {
		// Tolerate a partially written legacy JSON file without failing the
		// entire pass; the next pass retries when mtime/size changes.
		return nil
	}
	s.reset()
	for _, msg := range conv.Messages {
		if record, ok := geminiRecordFromMessage(msg); ok {
			s.upsert(record)
		}
	}
	s.size = info.Size()
	s.modTime = info.ModTime()
	return nil
}

// geminiUsageScanner keeps per-session cursors and records between sampler passes.
type geminiUsageScanner struct {
	mu    sync.Mutex
	files map[string]*geminiChatState
}

// scanGeminiTokenUsage runs a one-shot full scan over Gemini CLI and Antigravity
// transcripts (used by tests; the resident sampler keeps a geminiUsageScanner).
func scanGeminiTokenUsage(configDir string, now time.Time) ([]TokenUsageDay, time.Time, error) {
	var scanner geminiUsageScanner
	return scanner.scan(configDir, now)
}

func (s *geminiUsageScanner) scan(configDir string, now time.Time) ([]TokenUsageDay, time.Time, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	days, start, end := emptyTokenUsageDays(now)
	files, err := recentGeminiChatFiles(configDir, start)
	if err != nil {
		return days, time.Time{}, fmt.Errorf("Gemini sessions: %w", err)
	}
	if len(files) == 0 {
		s.files = nil
		return days, time.Time{}, nil
	}
	if s.files == nil {
		s.files = make(map[string]*geminiChatState)
	}
	paths := make([]string, len(files))
	for i, f := range files {
		paths[i] = f.path
	}
	pruneTranscriptStates(s.files, paths)
	for _, f := range files {
		state := s.files[f.path]
		if state == nil || state.kind != f.kind {
			state = &geminiChatState{kind: f.kind, path: f.path}
			s.files[f.path] = state
		}
		switch f.kind {
		case geminiKindJSONL:
			if err := readNewTranscriptLines(f.path, &state.cursor, state.reset, state.addGeminiLine); err != nil {
				return days, time.Time{}, fmt.Errorf("Gemini session %s: %w", filepath.Base(f.path), err)
			}
		case geminiKindAntigravityJSONL:
			if err := readNewTranscriptLines(f.path, &state.cursor, state.reset, state.addAntigravityLine); err != nil {
				return days, time.Time{}, fmt.Errorf("Antigravity transcript %s: %w", filepath.Base(f.path), err)
			}
		case geminiKindJSON:
			if err := state.refreshJSON(f.path); err != nil {
				return days, time.Time{}, fmt.Errorf("Gemini session %s: %w", filepath.Base(f.path), err)
			}
		}
	}
	index := tokenDayIndex(days)
	seen := make(map[string]struct{})
	var newest time.Time
	for _, f := range files {
		state := s.files[f.path]
		state.dropBefore(start)
		for _, record := range state.records {
			if !record.at.Before(end) {
				continue
			}
			if record.id != "" {
				if _, ok := seen[record.id]; ok {
					continue
				}
				seen[record.id] = struct{}{}
			}
			if record.total == 0 {
				continue
			}
			if i, ok := index[record.at.Format("2006-01-02")]; ok {
				days[i].Tokens = saturatingTokenAdd(days[i].Tokens, record.total)
			}
			if record.at.After(newest) {
				newest = record.at
			}
		}
	}
	return days, newest, nil
}

// --- Antigravity quota snapshot file ------------------------------------------
//
// Antigravity CLI pipes live quota JSON into its statusLine hook:
//   {"quota": {"gemini-weekly": {"remaining_fraction": 0.9378, "reset_time": "...", "reset_in_seconds": 560580}}}
// A lightweight statusLine helper mirrors that payload (plus updated_at) into
// <configDir>/antigravity-cli/quota.json (or antigravity/quota.json / quota.json).

type antigravityQuotaEntry struct {
	RemainingFraction *float64 `json:"remaining_fraction"`
	ResetTime         string   `json:"reset_time"`
	ResetInSeconds    *float64 `json:"reset_in_seconds"`
	Disabled          bool     `json:"disabled"`
}

type antigravityQuotaFile struct {
	UpdatedAt json.RawMessage                  `json:"updated_at"`
	Quota     map[string]antigravityQuotaEntry `json:"quota"`
}

func readGeminiQuotaSnapshot(configDir string) ([]QuotaRow, time.Time, error) {
	candidates := []string{
		filepath.Join(configDir, "antigravity-cli", "quota.json"),
		filepath.Join(configDir, "antigravity", "quota.json"),
		filepath.Join(configDir, "quota.json"),
	}
	var bestRows []QuotaRow
	var bestAt time.Time
	var firstErr error
	for _, path := range candidates {
		info, err := os.Stat(path)
		if err != nil {
			if errors.Is(err, os.ErrNotExist) {
				continue
			}
			if firstErr == nil {
				firstErr = fmt.Errorf("quota.json: %w", err)
			}
			continue
		}
		data, err := os.ReadFile(path)
		if err != nil {
			if firstErr == nil {
				firstErr = fmt.Errorf("quota.json: %w", err)
			}
			continue
		}
		rows, at, err := parseAntigravityQuotaSnapshot(data, info.ModTime().UTC())
		if err != nil {
			if firstErr == nil {
				firstErr = fmt.Errorf("quota.json: %w", err)
			}
			continue
		}
		if len(rows) > 0 && (bestAt.IsZero() || at.After(bestAt)) {
			bestRows = rows
			bestAt = at
		}
	}
	if len(bestRows) > 0 {
		return bestRows, bestAt, nil
	}
	return nil, time.Time{}, firstErr
}

func parseAntigravityQuotaSnapshot(data []byte, fallbackTime time.Time) ([]QuotaRow, time.Time, error) {
	var file antigravityQuotaFile
	if err := json.Unmarshal(data, &file); err != nil {
		return nil, time.Time{}, err
	}
	at := parseFlexibleTimestamp(file.UpdatedAt)
	if at.IsZero() {
		at = fallbackTime
	}
	rows := antigravityQuotaRows(file.Quota, at)
	return rows, at, nil
}

func parseFlexibleTimestamp(raw json.RawMessage) time.Time {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		return time.Time{}
	}
	var num float64
	if err := json.Unmarshal(trimmed, &num); err == nil && num > 0 {
		if num < 1e12 {
			return time.Unix(int64(num), 0).UTC()
		}
		return quotaEpochMSTime(&num).UTC()
	}
	var text string
	if err := json.Unmarshal(trimmed, &text); err == nil {
		if parsed, err := time.Parse(time.RFC3339Nano, strings.TrimSpace(text)); err == nil {
			return parsed.UTC()
		}
	}
	return time.Time{}
}

func antigravityQuotaRows(buckets map[string]antigravityQuotaEntry, snapAt time.Time) []QuotaRow {
	if len(buckets) == 0 {
		return nil
	}
	rows := make([]QuotaRow, 0, len(buckets))
	for rawKey, entry := range buckets {
		key := strings.TrimSpace(rawKey)
		if key == "" || entry.Disabled || entry.RemainingFraction == nil {
			continue
		}
		if math.IsNaN(*entry.RemainingFraction) || math.IsInf(*entry.RemainingFraction, 0) {
			continue
		}
		remaining := math.Max(0, math.Min(1, *entry.RemainingFraction))
		resetAt := normalizeGeminiResetTime(entry.ResetTime)
		if resetAt == "" && entry.ResetInSeconds != nil && *entry.ResetInSeconds > 0 && !snapAt.IsZero() {
			resetAt = snapAt.Add(time.Duration(*entry.ResetInSeconds * float64(time.Second))).UTC().Format(time.RFC3339)
		}
		id := geminiBucketSlug(key)
		label, winSecs := antigravityBucketMeta(key, entry.ResetInSeconds)
		rows = append(rows, QuotaRow{
			ID:            id,
			Label:         label,
			Percent:       math.Round((1-remaining)*1000) / 10,
			ResetsAt:      resetAt,
			WindowSeconds: winSecs,
		})
	}
	sort.Slice(rows, func(i, j int) bool {
		ri, rj := antigravityRowRank(rows[i]), antigravityRowRank(rows[j])
		if ri != rj {
			return ri < rj
		}
		if rows[i].Label != rows[j].Label {
			return rows[i].Label < rows[j].Label
		}
		return rows[i].ID < rows[j].ID
	})
	return rows
}

func antigravityRowRank(row QuotaRow) int {
	switch row.WindowSeconds {
	case quotaFiveHourSeconds:
		return 0
	case geminiQuotaWindowSeconds:
		return 1
	case quotaWeekSeconds:
		return 2
	default:
		return 3
	}
}

func antigravityBucketMeta(key string, resetInSecs *float64) (label string, windowSecs int64) {
	lower := strings.ToLower(strings.TrimSpace(key))
	switch {
	case strings.Contains(lower, "5h") || strings.Contains(lower, "session"):
		windowSecs = quotaFiveHourSeconds
	case strings.Contains(lower, "weekly") || strings.Contains(lower, "7d") || strings.Contains(lower, "week"):
		windowSecs = quotaWeekSeconds
	case strings.Contains(lower, "daily") || strings.Contains(lower, "24h") || strings.Contains(lower, "day"):
		windowSecs = geminiQuotaWindowSeconds
	case resetInSecs != nil && *resetInSecs > float64(geminiQuotaWindowSeconds):
		windowSecs = quotaWeekSeconds
	case resetInSecs != nil && *resetInSecs > float64(quotaFiveHourSeconds):
		windowSecs = geminiQuotaWindowSeconds
	case resetInSecs != nil && *resetInSecs > 0:
		windowSecs = quotaFiveHourSeconds
	}

	parts := strings.FieldsFunc(lower, func(r rune) bool { return r == '-' || r == '_' || r == ' ' })
	if len(parts) == 2 && (parts[1] == "weekly" || parts[1] == "7d") {
		return "Weekly (" + titleWord(parts[0]) + ")", windowSecs
	}
	if len(parts) == 2 && (parts[1] == "5h" || parts[1] == "session") {
		return titleWord(parts[0]) + " (5h)", windowSecs
	}
	if len(parts) == 2 && (parts[1] == "daily" || parts[1] == "24h") {
		return titleWord(parts[0]) + " (24h)", windowSecs
	}
	for i, p := range parts {
		parts[i] = titleWord(p)
	}
	if len(parts) == 0 {
		return key, windowSecs
	}
	return strings.Join(parts, " "), windowSecs
}

func titleWord(s string) string {
	if s == "" {
		return ""
	}
	if strings.EqualFold(s, "3p") {
		return "3P"
	}
	return strings.ToUpper(s[:1]) + s[1:]
}

func geminiBucketSlug(key string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(strings.TrimSpace(key)) {
		switch {
		case r >= 'a' && r <= 'z', r >= '0' && r <= '9':
			b.WriteRune(r)
		default:
			b.WriteRune('_')
		}
	}
	slug := strings.Trim(b.String(), "_")
	if slug == "" {
		return "quota"
	}
	return slug
}

// GeminiUsageStatus is the read-only /api/gemini-usage response. It mirrors
// CodexUsageStatus: configured:false hides the Gemini section; local sessions
// populate token_days; Antigravity quota.json snapshots and opt-in Gemini CLI
// live polling populate quota rows.
type GeminiUsageStatus struct {
	Configured      bool            `json:"configured"`
	Source          string          `json:"source"` // "live" | "snapshot" | "sessions" | "none"
	Rows            []QuotaRow      `json:"rows"`
	TokenDays       []TokenUsageDay `json:"token_days"`
	FetchedAt       *time.Time      `json:"fetched_at,omitempty"`
	AgeSeconds      int             `json:"age_seconds,omitempty"`
	QuotaAt         *time.Time      `json:"quota_at,omitempty"`
	QuotaAgeSeconds int             `json:"quota_age_seconds,omitempty"`
	Stale           bool            `json:"stale"`
	Error           string          `json:"error,omitempty"`
}

// GeminiQuotaPollOptions configures optional live Google Cloud Code Assist
// quota polling for GeminiUsageChecker.
type GeminiQuotaPollOptions struct {
	Enabled      bool
	Project      string
	BaseURL      string
	Interval     time.Duration
	StartupDelay time.Duration
	HTTPClient   *http.Client
	Logf         func(format string, args ...any)
	State        *quotaStateStore
}

// GeminiUsageChecker owns Gemini CLI + Antigravity's incremental transcript
// scanner, Antigravity quota.json reading, and optional live quota polling.
type GeminiUsageChecker struct {
	configDir   string
	pollOptions GeminiQuotaPollOptions
	baseURL     string
	interval    time.Duration
	startup     time.Duration
	httpClient  *http.Client
	logf        func(format string, args ...any)

	scanner geminiUsageScanner

	mu        sync.RWMutex
	cached    GeminiUsageStatus
	liveRows  []QuotaRow
	liveAt    time.Time
	pollError string

	// Poll-loop state, mutated only by the poll loop goroutine after construction.
	sched        quotaProviderState
	projectID    string
	projectFP    string
	lastStateErr string

	pollMu  sync.Mutex
	stop    chan struct{}
	stopped chan struct{}
	started bool
}

func newGeminiUsageChecker(configDir string) *GeminiUsageChecker {
	return newGeminiUsageCheckerWithOptions(configDir, GeminiQuotaPollOptions{})
}

func newGeminiUsageCheckerWithOptions(configDir string, opts GeminiQuotaPollOptions) *GeminiUsageChecker {
	if opts.BaseURL == "" {
		opts.BaseURL = geminiCodeAssistBaseURL
	}
	if opts.Interval <= 0 {
		opts.Interval = quotaPollInterval
	}
	if opts.StartupDelay <= 0 {
		opts.StartupDelay = quotaPollStartupDelay
	}
	if opts.HTTPClient == nil {
		opts.HTTPClient = &http.Client{Timeout: quotaRequestTimeout}
	}
	if opts.Logf == nil {
		opts.Logf = func(string, ...any) {}
	}
	status := GeminiUsageStatus{
		Configured: false,
		Source:     "none",
		Rows:       []QuotaRow{},
		TokenDays:  []TokenUsageDay{},
	}
	if configDir != "" {
		status.Configured = true
		status.TokenDays, _, _ = emptyTokenUsageDays(time.Now())
	}
	c := &GeminiUsageChecker{
		configDir:   configDir,
		pollOptions: opts,
		baseURL:     strings.TrimRight(opts.BaseURL, "/"),
		interval:    opts.Interval,
		startup:     opts.StartupDelay,
		httpClient:  opts.HTTPClient,
		logf:        opts.Logf,
		cached:      status,
		projectID:   strings.TrimSpace(opts.Project),
	}
	if configDir != "" && opts.Enabled && opts.State != nil {
		c.restoreState()
	}
	return c
}

func (c *GeminiUsageChecker) Status(now time.Time) GeminiUsageStatus {
	if c == nil {
		return GeminiUsageStatus{Configured: false, Source: "none", Rows: []QuotaRow{}, TokenDays: []TokenUsageDay{}}
	}
	if now.IsZero() {
		now = time.Now()
	}
	c.mu.RLock()
	status := c.cached
	rows := make([]QuotaRow, len(status.Rows))
	copy(rows, status.Rows)
	status.Rows = rows
	if !c.liveAt.IsZero() && (status.QuotaAt == nil || !status.QuotaAt.After(c.liveAt)) {
		at := c.liveAt
		status.Source = "live"
		liveRows := make([]QuotaRow, len(c.liveRows))
		copy(liveRows, c.liveRows)
		status.Rows = liveRows
		status.QuotaAt = &at
		status.FetchedAt = &at
		if status.Error == geminiNoUsageYetError {
			status.Error = ""
		}
	}
	if c.pollError != "" {
		if status.Error != "" {
			status.Error += "; "
		}
		status.Error += c.pollError
	}
	c.mu.RUnlock()

	status.AgeSeconds = 0
	status.QuotaAgeSeconds = 0
	status.Stale = false
	if status.FetchedAt != nil && !status.FetchedAt.After(now) {
		age := now.Sub(*status.FetchedAt)
		status.AgeSeconds = int(age.Seconds())
		status.Stale = age > quotaStaleAfter
	}
	if status.QuotaAt != nil && !status.QuotaAt.After(now) {
		status.QuotaAgeSeconds = int(now.Sub(*status.QuotaAt).Seconds())
	}
	return status
}

const geminiNoUsageYetError = "no Gemini usage data yet; run a Gemini CLI or Antigravity session"

// Refresh runs the local transcript scan and Antigravity quota snapshot read
// outside request handling. On a transient scan error the previous snapshot
// remains available with the error attached.
func (c *GeminiUsageChecker) Refresh(now time.Time) {
	if c == nil || c.configDir == "" {
		return
	}
	if now.IsZero() {
		now = time.Now()
	}
	days, newest, err := c.scanner.scan(c.configDir, now)
	if err != nil {
		c.mu.Lock()
		c.cached.Error = err.Error()
		c.mu.Unlock()
		return
	}
	snapRows, snapAt, snapErr := readGeminiQuotaSnapshot(c.configDir)

	status := GeminiUsageStatus{
		Configured: true,
		Source:     "none",
		Rows:       []QuotaRow{},
		TokenDays:  days,
	}
	if len(snapRows) > 0 {
		status.Source = "snapshot"
		status.Rows = snapRows
		fetched := now.UTC()
		status.FetchedAt = &fetched
		if !snapAt.IsZero() {
			qAt := snapAt.UTC()
			status.QuotaAt = &qAt
		}
	} else if !newest.IsZero() {
		status.Source = "sessions"
		fetched := now.UTC()
		status.FetchedAt = &fetched
	}
	if snapErr != nil {
		status.Error = snapErr.Error()
	} else if status.Source == "none" {
		status.Error = geminiNoUsageYetError
	}
	c.mu.Lock()
	c.cached = status
	c.mu.Unlock()
}

// resolveGeminiConfigDir follows Gemini CLI's own GEMINI_CLI_HOME override
// (which selects the parent home holding .gemini), while giving the service an
// explicit flag/env slot for LocalSystem deployments. Any existing .gemini
// directory activates the provider (covering Gemini CLI and Antigravity).
//
// When no explicit path or $HOME/.gemini exists (for instance a Windows
// LocalSystem service upgraded in place via self-update, whose command line
// already carries -claude-config-dir or -codex-config-dir), siblings lets the
// agent look for .gemini beside those already-configured user dotdirs.
func resolveGeminiConfigDir(explicit string, siblings ...string) string {
	return resolveGeminiConfigDirFrom(explicit, os.Getenv, homeDir, siblings...)
}

func resolveGeminiConfigDirFrom(explicit string, getenv func(string) string, home func() string, siblings ...string) string {
	for _, candidate := range []string{
		strings.TrimSpace(explicit),
		strings.TrimSpace(getenv("SYSMON_GEMINI_CONFIG_DIR")),
	} {
		if candidate != "" {
			return existingDir(candidate)
		}
	}
	if cliHome := strings.TrimSpace(getenv("GEMINI_CLI_HOME")); cliHome != "" {
		return existingDir(filepath.Join(cliHome, ".gemini"))
	}
	if base := strings.TrimSpace(home()); base != "" {
		if dir := existingDir(filepath.Join(base, ".gemini")); dir != "" {
			return dir
		}
	}
	for _, sibling := range siblings {
		sibling = strings.TrimSpace(sibling)
		if sibling == "" {
			continue
		}
		if dir := existingDir(filepath.Join(filepath.Dir(sibling), ".gemini")); dir != "" {
			return dir
		}
	}
	return ""
}

func resolveGeminiProject(explicit string) string {
	return resolveGeminiProjectFrom(explicit, os.Getenv)
}

func resolveGeminiProjectFrom(explicit string, getenv func(string) string) string {
	for _, candidate := range []string{
		strings.TrimSpace(explicit),
		strings.TrimSpace(getenv("SYSMON_GEMINI_PROJECT")),
		strings.TrimSpace(getenv("GOOGLE_CLOUD_PROJECT")),
		strings.TrimSpace(getenv("GOOGLE_CLOUD_PROJECT_ID")),
	} {
		if candidate != "" {
			return candidate
		}
	}
	return ""
}
