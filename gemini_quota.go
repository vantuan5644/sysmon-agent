package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
)

// Opt-in live Gemini CLI quota poller.
//
// Reads the OAuth access token Gemini CLI stores in <config>/oauth_creds.json
// per poll, resolves the Cloud Code Assist project once per token (when no
// explicit project is set), and calls retrieveUserQuota on the 5-minute
// cadence. Follows the same invariants as Claude's poller (quota.go):
//   - The access token is never logged, persisted, or returned by any route.
//   - Only Gemini CLI refreshes expired tokens; the agent never exchanges
//     refresh_token so it cannot race the CLI.
//   - A 401/403 remembers only a 16-hex SHA-256 fingerprint and stops sending
//     that token until oauth_creds.json changes or quotaRejectedTokenRetry passes.
//   - Never starts under -self-check.

const (
	geminiCodeAssistBaseURL  = "https://cloudcode-pa.googleapis.com/v1internal"
	geminiQuotaWindowSeconds = int64(24 * 60 * 60)
)

var errGeminiTokenRejected = errors.New("token rejected; run any Gemini CLI session")

type geminiQuotaBucket struct {
	ModelID           string   `json:"modelId"`
	RemainingFraction *float64 `json:"remainingFraction"`
	ResetTime         string   `json:"resetTime"`
	TokenType         string   `json:"tokenType"`
}

type geminiRetrieveUserQuotaResponse struct {
	Buckets []geminiQuotaBucket `json:"buckets"`
}

type geminiLoadCodeAssistResponse struct {
	CloudAICompanionProject string `json:"cloudaicompanionProject"`
}

// Start launches the optional live Gemini quota poll loop. Safe to call when
// polling is disabled or Gemini is unconfigured; idempotent. Must never run
// under -self-check.
func (c *GeminiUsageChecker) Start() {
	if c == nil || c.configDir == "" || !c.pollOptions.Enabled {
		return
	}
	c.pollMu.Lock()
	if c.started {
		c.pollMu.Unlock()
		return
	}
	c.started = true
	c.stop = make(chan struct{})
	c.stopped = make(chan struct{})
	c.pollMu.Unlock()

	go c.loop()
}

// Stop signals the live quota poll loop to exit and waits for it.
func (c *GeminiUsageChecker) Stop() {
	if c == nil {
		return
	}
	c.pollMu.Lock()
	if !c.started {
		c.pollMu.Unlock()
		return
	}
	stop := c.stop
	stopped := c.stopped
	c.started = false
	c.pollMu.Unlock()

	close(stop)
	<-stopped
}

func (c *GeminiUsageChecker) loop() {
	defer close(c.stopped)
	select {
	case <-c.stop:
		return
	case <-time.After(quotaInitialWait(c.startup, c.sched.NextAt, time.Now())):
	}
	var lastFailure string
	for {
		backoff, err := c.pollOnce()
		var line string
		line, lastFailure = geminiPollLogLine(lastFailure, err)
		if line != "" {
			c.logf("%s", line)
		}
		wait := c.interval
		if backoff > 0 {
			wait = backoff
		}
		select {
		case <-c.stop:
			return
		case <-time.After(wait):
		}
	}
}

func geminiPollLogLine(previousFailure string, err error) (line string, nextFailure string) {
	if err != nil {
		reason := err.Error()
		if reason == previousFailure {
			return "", reason
		}
		return "gemini quota poll failed: " + reason, reason
	}
	if previousFailure != "" {
		return "gemini quota poll recovered", ""
	}
	return "", ""
}

func (c *GeminiUsageChecker) pollOnce() (time.Duration, error) {
	now := time.Now()
	token, err := readGeminiAccessToken(c.configDir)
	if err != nil {
		c.cachePollError(err.Error())
		return quotaPollRetryOnCredential, err
	}
	fingerprint := quotaTokenFingerprint(token)
	if c.sched.RejectedFP != "" && fingerprint == c.sched.RejectedFP {
		retryAt := c.sched.RejectedAt.Add(quotaRejectedTokenRetry)
		if now.Before(retryAt) {
			wait := quotaTokenRecheck
			if until := retryAt.Sub(now); until < wait {
				wait = until
			}
			c.cachePollError(errGeminiTokenRejected.Error())
			return wait, errGeminiTokenRejected
		}
	}

	ctx, cancel := context.WithTimeout(context.Background(), quotaRequestTimeout)
	defer cancel()

	projectID := strings.TrimSpace(c.pollOptions.Project)
	if projectID == "" {
		if c.projectFP == fingerprint && c.projectID != "" {
			projectID = c.projectID
		} else {
			discovered, statusCode, retryAfter, loadErr := c.loadCodeAssistProject(ctx, token, now)
			if loadErr != nil {
				return c.handlePollHTTPOutcome(now, fingerprint, statusCode, retryAfter, loadErr)
			}
			c.projectID = discovered
			c.projectFP = fingerprint
			projectID = discovered
		}
	}

	reqBody := map[string]any{}
	if projectID != "" {
		reqBody["project"] = projectID
	}
	bodyBytes, statusCode, retryAfter, err := c.postCodeAssist(ctx, token, "retrieveUserQuota", reqBody, now)
	if err != nil {
		return c.handlePollHTTPOutcome(now, fingerprint, statusCode, retryAfter, err)
	}

	var payload geminiRetrieveUserQuotaResponse
	if err := json.Unmarshal(bodyBytes, &payload); err != nil {
		return c.pollFailed(now, fmt.Errorf("decode quota payload: %w", err), 0)
	}
	rows := geminiQuotaRows(payload.Buckets)
	if len(rows) == 0 {
		return c.pollFailed(now, errors.New("quota payload carried no windows"), 0)
	}

	c.mu.Lock()
	c.liveRows = rows
	c.liveAt = time.Now().UTC()
	c.pollError = ""
	c.mu.Unlock()

	c.sched.Failures = 0
	c.sched.RejectedFP = ""
	c.sched.RejectedAt = time.Time{}
	c.sched.NextAt = now.Add(c.interval).UTC()
	c.saveState()
	return 0, nil
}

func (c *GeminiUsageChecker) handlePollHTTPOutcome(now time.Time, fingerprint string, statusCode int, retryAfter time.Duration, err error) (time.Duration, error) {
	switch statusCode {
	case http.StatusTooManyRequests:
		return c.pollFailed(now, errors.New("rate limited"), retryAfter)
	case http.StatusUnauthorized, http.StatusForbidden:
		c.sched.RejectedFP = fingerprint
		c.sched.RejectedAt = now.UTC()
		c.sched.Failures++
		c.sched.NextAt = now.Add(quotaTokenRecheck).UTC()
		c.cachePollError(errGeminiTokenRejected.Error())
		c.saveState()
		return quotaTokenRecheck, errGeminiTokenRejected
	default:
		return c.pollFailed(now, err, retryAfter)
	}
}

func (c *GeminiUsageChecker) loadCodeAssistProject(ctx context.Context, token string, now time.Time) (string, int, time.Duration, error) {
	reqBody := map[string]any{
		"metadata": map[string]string{
			"ideType":    "IDE_UNSPECIFIED",
			"platform":   "PLATFORM_UNSPECIFIED",
			"pluginType": "GEMINI",
		},
	}
	bodyBytes, statusCode, retryAfter, err := c.postCodeAssist(ctx, token, "loadCodeAssist", reqBody, now)
	if err != nil {
		return "", statusCode, retryAfter, err
	}
	var resp geminiLoadCodeAssistResponse
	if err := json.Unmarshal(bodyBytes, &resp); err != nil {
		return "", http.StatusOK, 0, fmt.Errorf("decode loadCodeAssist payload: %w", err)
	}
	return strings.TrimSpace(resp.CloudAICompanionProject), http.StatusOK, 0, nil
}

func (c *GeminiUsageChecker) postCodeAssist(ctx context.Context, token, method string, payload any, now time.Time) ([]byte, int, time.Duration, error) {
	encoded, err := json.Marshal(payload)
	if err != nil {
		return nil, 0, 0, err
	}
	url := c.baseURL + ":" + method
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(encoded))
	if err != nil {
		return nil, 0, 0, err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return nil, 0, 0, err
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusTooManyRequests {
		retryAfter, _ := parseRetryAfter(resp.Header.Get("Retry-After"), now)
		return nil, resp.StatusCode, retryAfter, errors.New("rate limited")
	}
	if resp.StatusCode == http.StatusUnauthorized || resp.StatusCode == http.StatusForbidden {
		return nil, resp.StatusCode, 0, errGeminiTokenRejected
	}
	if resp.StatusCode != http.StatusOK {
		return nil, resp.StatusCode, 0, fmt.Errorf("quota endpoint returned HTTP %d", resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, quotaMaxPayloadBytes))
	if err != nil {
		return nil, resp.StatusCode, 0, fmt.Errorf("read quota response: %w", err)
	}
	return body, resp.StatusCode, 0, nil
}

func (c *GeminiUsageChecker) pollFailed(now time.Time, err error, retryAfter time.Duration) (time.Duration, error) {
	c.sched.Failures++
	wait := quotaFailureBackoff(c.sched.Failures, c.interval)
	if retryAfter > wait {
		wait = retryAfter
	}
	c.sched.NextAt = now.Add(wait).UTC()
	c.cachePollError("Gemini quota poll: " + err.Error())
	c.saveState()
	return wait, err
}

func (c *GeminiUsageChecker) restoreState() {
	saved := c.pollOptions.State.Gemini()
	c.sched = quotaProviderState{
		NextAt:     saved.NextAt,
		Failures:   saved.Failures,
		RejectedFP: saved.RejectedFP,
		RejectedAt: saved.RejectedAt,
	}
	if len(saved.Rows) > 0 && !saved.FetchedAt.IsZero() {
		c.liveRows, c.liveAt = saved.Rows, saved.FetchedAt.UTC()
	}
	if saved.RejectedFP != "" {
		c.pollError = errGeminiTokenRejected.Error()
	}
}

func (c *GeminiUsageChecker) saveState() {
	if c.pollOptions.State == nil {
		return
	}
	c.mu.RLock()
	snapshot := c.sched
	snapshot.Rows, snapshot.FetchedAt = c.liveRows, c.liveAt
	c.mu.RUnlock()
	err := c.pollOptions.State.SetGemini(snapshot)
	reason := ""
	if err != nil {
		reason = err.Error()
	}
	if reason != "" && reason != c.lastStateErr {
		c.logf("gemini quota state not saved: %s", reason)
	}
	c.lastStateErr = reason
}

func (c *GeminiUsageChecker) cachePollError(reason string) {
	c.mu.Lock()
	c.pollError = reason
	c.mu.Unlock()
}

// readGeminiAccessToken reads the OAuth access token Gemini CLI writes to
// <configDir>/oauth_creds.json. expiry_date is epoch milliseconds.
func readGeminiAccessToken(configDir string) (string, error) {
	data, err := os.ReadFile(filepath.Join(configDir, "oauth_creds.json"))
	if err != nil {
		return "", fmt.Errorf("cannot read credentials: %w", err)
	}
	var creds struct {
		AccessToken string   `json:"access_token"`
		ExpiryDate  *float64 `json:"expiry_date"`
	}
	if err := json.Unmarshal(data, &creds); err != nil {
		return "", fmt.Errorf("cannot parse credentials: %w", err)
	}
	token := strings.TrimSpace(creds.AccessToken)
	if token == "" {
		return "", errors.New("no OAuth token (API key or Vertex AI?)")
	}
	if creds.ExpiryDate != nil && *creds.ExpiryDate > 0 {
		var expires time.Time
		if *creds.ExpiryDate < 1e12 {
			// Guard against seconds-formatted timestamps in custom fixtures.
			expires = time.Unix(int64(*creds.ExpiryDate), 0)
		} else {
			expires = quotaEpochMSTime(creds.ExpiryDate)
		}
		if !expires.IsZero() && time.Now().After(expires) {
			return "", errors.New("token expired; run any Gemini CLI session")
		}
	}
	return token, nil
}

// geminiQuotaRows mirrors Gemini CLI's ModelQuotaDisplay grouping: models are
// grouped into Pro, Flash, and Flash Lite tiers (or by modelId for anything
// else), keeping the tightest bucket (lowest remainingFraction) in each group.
func geminiQuotaRows(buckets []geminiQuotaBucket) []QuotaRow {
	type grouped struct {
		id        string
		label     string
		remaining float64
		resetTime string
	}
	byGroup := make(map[string]grouped)
	for _, b := range buckets {
		modelID := strings.TrimSpace(b.ModelID)
		if modelID == "" || b.RemainingFraction == nil || math.IsNaN(*b.RemainingFraction) || math.IsInf(*b.RemainingFraction, 0) {
			continue
		}
		remaining := math.Max(0, math.Min(1, *b.RemainingFraction))
		id, label := geminiTierGroup(modelID)
		existing, ok := byGroup[id]
		if !ok || remaining < existing.remaining {
			byGroup[id] = grouped{
				id:        id,
				label:     label,
				remaining: remaining,
				resetTime: normalizeGeminiResetTime(b.ResetTime),
			}
		}
	}
	if len(byGroup) == 0 {
		return []QuotaRow{}
	}

	order := []string{"pro", "flash", "flash_lite"}
	rows := make([]QuotaRow, 0, len(byGroup))
	seen := make(map[string]bool, len(order))
	for _, id := range order {
		if g, ok := byGroup[id]; ok {
			rows = append(rows, QuotaRow{
				ID:            g.id,
				Label:         g.label,
				Percent:       math.Round((1-g.remaining)*1000) / 10,
				ResetsAt:      g.resetTime,
				WindowSeconds: geminiQuotaWindowSeconds,
			})
			seen[id] = true
		}
	}
	var extras []grouped
	for id, g := range byGroup {
		if !seen[id] {
			extras = append(extras, g)
		}
	}
	sort.Slice(extras, func(i, j int) bool {
		if extras[i].label == extras[j].label {
			return extras[i].id < extras[j].id
		}
		return extras[i].label < extras[j].label
	})
	for _, g := range extras {
		rows = append(rows, QuotaRow{
			ID:            g.id,
			Label:         g.label,
			Percent:       math.Round((1-g.remaining)*1000) / 10,
			ResetsAt:      g.resetTime,
			WindowSeconds: geminiQuotaWindowSeconds,
		})
	}
	return rows
}

func geminiTierGroup(modelID string) (id string, label string) {
	lower := strings.ToLower(strings.TrimSpace(modelID))
	switch {
	case strings.Contains(lower, "flash-lite"), strings.Contains(lower, "flash_lite"):
		return "flash_lite", "Flash Lite"
	case strings.Contains(lower, "flash"):
		return "flash", "Flash"
	case strings.Contains(lower, "pro"):
		return "pro", "Pro"
	default:
		var b strings.Builder
		for _, r := range lower {
			switch {
			case r >= 'a' && r <= 'z', r >= '0' && r <= '9':
				b.WriteRune(r)
			default:
				b.WriteRune('_')
			}
		}
		slug := strings.Trim(b.String(), "_")
		if slug == "" {
			slug = "model"
		}
		return "model_" + slug, strings.TrimSpace(modelID)
	}
}

func normalizeGeminiResetTime(raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return ""
	}
	if parsed, err := time.Parse(time.RFC3339Nano, raw); err == nil && parsed.Unix() > 0 {
		return parsed.UTC().Format(time.RFC3339)
	}
	return ""
}
