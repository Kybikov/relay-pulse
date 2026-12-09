package audit

import (
	"context"
	"crypto/rand"
	"crypto/tls"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math"
	"net"
	"net/http"
	"sort"
	"strings"
	"time"
)

// ProgressFunc receives step updates during an audit run.
type ProgressFunc func(ProgressEvent)

// FetchModels lists available models from the target endpoint without running a full audit.
func FetchModels(ctx context.Context, rawURL, apiKey, format string) ([]string, string, error) {
	c, err := newRelayClient(rawURL, apiKey, format)
	if err != nil {
		return nil, "", err
	}
	models, status, _, err := c.fetchModels(ctx)
	if err != nil {
		return nil, "", err
	}
	if status >= 400 {
		return nil, "", fmt.Errorf("GET /v1/models returned HTTP %d", status)
	}
	return models, c.rootURL, nil
}

// Run executes the full automated provider audit and returns a sanitized AuditReport.
func Run(ctx context.Context, req AuditRequest, onProgress ProgressFunc) (*AuditReport, error) {
	started := time.Now()
	c, err := newRelayClient(req.BaseURL, req.APIKey, req.Format)
	if err != nil {
		return nil, err
	}

	mode := strings.ToLower(strings.TrimSpace(req.Mode))
	if mode != "deep" {
		mode = "quick"
	}

	model := strings.TrimSpace(req.Model)
	totalSteps := 9
	if mode == "deep" {
		totalSteps = 10
	}

	emit := func(ev ProgressEvent) {
		if onProgress != nil {
			onProgress(ev)
		}
	}

	emit(ProgressEvent{Type: "start", Step: 0, Total: totalSteps, Message: fmt.Sprintf("Starting %s audit for %s", mode, c.domain)})

	// Discover models first if model was omitted or to collect available models
	models, modelStatus, modelHeaders, modelErr := c.fetchModels(ctx)
	if model == "" {
		if len(models) > 0 {
			for _, m := range models {
				if strings.Contains(m, "sonnet") {
					model = m
					break
				}
			}
			if model == "" {
				model = models[0]
			}
		} else {
			model = "claude-sonnet-5-5"
		}
	}

	// Auto-detect API format (Anthropic vs OpenAI)
	if c.format == "auto" {
		c.format = detectFormat(ctx, c, model)
	}

	var checks []CheckResult
	tokensUsed := 0
	var domainAgeDays *int
	var domainCreatedAt string
	tokenSurplusMax := 0
	var medianLatencyMs int64
	var latencyCV float64

	record := func(step int, res CheckResult) {
		checks = append(checks, res)
		emit(ProgressEvent{
			Type:    "check",
			Step:    step,
			Total:   totalSteps,
			Message: fmt.Sprintf("[%d/%d] %s: %s", step, totalSteps, res.Name, res.Status),
			Check:   &res,
		})
	}

	// 1. Domain RDAP age & reputation
	r1, ageDays, createdStr := probeDomainRDAP(ctx, c)
	domainAgeDays = ageDays
	domainCreatedAt = createdStr
	record(1, r1)

	// 2. Infra, TLS, Headers & CORS
	r2 := probeInfraHeaders(ctx, c, models, modelStatus, modelHeaders, modelErr)
	record(2, r2)

	// 3. Token Inflation vs count_tokens
	r3, surplus, tok3 := probeTokenInflation(ctx, c, model)
	tokenSurplusMax = surplus
	tokensUsed += tok3
	record(3, r3)

	// 4. Prompt Cache Honesty
	r4, tok4 := probePromptCache(ctx, c, model)
	tokensUsed += tok4
	record(4, r4)

	// 5. SSE Stream Integrity
	r5, tok5 := probeSSEStream(ctx, c, model)
	tokensUsed += tok5
	record(5, r5)

	// 6. Thinking & Cryptographic Signature Verification
	r6, tok6 := probeThinkingSignature(ctx, c, model)
	tokensUsed += tok6
	record(6, r6)

	// 7. Behavioral: Temperature Boundary & System Override (Cat Test)
	r7, tok7 := probeBehavioral(ctx, c, model)
	tokensUsed += tok7
	record(7, r7)

	// 8. Latency Variance & Speed Profile
	r8, medMs, cv, tok8 := probeLatency(ctx, c, model)
	medianLatencyMs = medMs
	latencyCV = cv
	tokensUsed += tok8
	record(8, r8)

	// 9. Security: Error Leakage & Package Integrity
	r9, tok9 := probeSecurity(ctx, c, model)
	tokensUsed += tok9
	record(9, r9)

	// 10. Deep Mode: Long-Context Needle Recall
	if mode == "deep" {
		r10, tok10 := probeContextDepth(ctx, c, model)
		tokensUsed += tok10
		record(10, r10)
	}

	catScores, trustScore, verdict, redFlags, summary := computeScoring(checks, tokenSurplusMax, domainAgeDays)

	report := &AuditReport{
		ID:                  newID(),
		Domain:              c.domain,
		BaseURL:             c.rootURL,
		Format:              c.format,
		Model:               model,
		Mode:                mode,
		TrustScore:          trustScore,
		Verdict:             verdict,
		Summary:             summary,
		CategoryScores:      catScores,
		Checks:              checks,
		AvailableModels:     models,
		DomainAgeDays:       domainAgeDays,
		DomainCreatedAt:     domainCreatedAt,
		TokenSurplusMax:     tokenSurplusMax,
		MedianLatencyMs:     medianLatencyMs,
		LatencyCV:           latencyCV,
		RedFlags:            redFlags,
		EstimatedTokensUsed: tokensUsed,
		CreatedAt:           time.Now().UTC(),
		DurationMs:          time.Since(started).Milliseconds(),
	}

	emit(ProgressEvent{Type: "done", Step: totalSteps, Total: totalSteps, Message: "Audit complete", Report: report})
	return report, nil
}

func newID() string {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func detectFormat(ctx context.Context, c *relayClient, model string) string {
	resp, err := c.do(ctx, http.MethodPost, c.v1URL+"/messages", map[string]any{
		"model":      model,
		"max_tokens": 8,
		"messages":   []map[string]any{{"role": "user", "content": "ok"}},
	}, nil)
	if err == nil && resp.Status < 400 && strings.Contains(string(resp.Body), `"content"`) {
		return "anthropic"
	}
	return "openai"
}

func probeDomainRDAP(ctx context.Context, c *relayClient) (CheckResult, *int, string) {
	t0 := time.Now()
	res := CheckResult{
		ID:       "domain_rdap",
		Category: "reputation",
		Name:     "Domain Age & RDAP",
		MaxScore: 15,
	}

	if net.ParseIP(c.domain) != nil || c.domain == "localhost" {
		res.Status = StatusWarn
		res.Score = 5
		res.Summary = "Direct IP or localhost endpoint — no public domain history."
		res.DurationMs = time.Since(t0).Milliseconds()
		return res, nil, ""
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://rdap.org/domain/"+c.domain, nil)
	if err != nil {
		res.Status = StatusWarn
		res.Score = 7
		res.Summary = "Unable to query RDAP."
		res.DurationMs = time.Since(t0).Milliseconds()
		return res, nil, ""
	}
	req.Header.Set("Accept", "application/rdap+json, application/json")
	httpClient := &http.Client{Timeout: 10 * time.Second}
	resp, err := httpClient.Do(req)
	if err != nil {
		res.Status = StatusWarn
		res.Score = 7
		res.Summary = fmt.Sprintf("RDAP lookup failed for %s: %v", c.domain, err)
		res.DurationMs = time.Since(t0).Milliseconds()
		return res, nil, ""
	}
	defer resp.Body.Close()

	var rdap struct {
		Events []struct {
			EventAction string `json:"eventAction"`
			EventDate   string `json:"eventDate"`
		} `json:"events"`
		Entities []struct {
			Roles      []string `json:"roles"`
			VCardArray []any    `json:"vcardArray"`
		} `json:"entities"`
	}
	if resp.StatusCode != 200 || json.NewDecoder(resp.Body).Decode(&rdap) != nil {
		res.Status = StatusWarn
		res.Score = 7
		res.Summary = fmt.Sprintf("RDAP returned HTTP %d for %s.", resp.StatusCode, c.domain)
		res.DurationMs = time.Since(t0).Milliseconds()
		return res, nil, ""
	}

	var regDate time.Time
	var regRaw string
	for _, ev := range rdap.Events {
		if strings.EqualFold(ev.EventAction, "registration") {
			regRaw = ev.EventDate
			if t, err := time.Parse(time.RFC3339, ev.EventDate); err == nil {
				regDate = t
			} else if t, err := time.Parse("2006-01-02T15:04:05Z", ev.EventDate); err == nil {
				regDate = t
			}
			break
		}
	}

	if regDate.IsZero() {
		res.Status = StatusWarn
		res.Score = 7
		res.Summary = "Domain registration date missing in RDAP record."
		res.DurationMs = time.Since(t0).Milliseconds()
		return res, nil, ""
	}

	ageDays := int(time.Since(regDate).Hours() / 24)
	res.Evidence = map[string]any{
		"domain":      c.domain,
		"createdAt":   regDate.Format("2006-01-02"),
		"ageDays":     ageDays,
		"rawEventUtc": regRaw,
	}

	switch {
	case ageDays < 45:
		res.Status = StatusFail
		res.Score = 2
		res.Summary = fmt.Sprintf("Very fresh domain (%d days old, registered %s) — elevated throwaway relay risk.", ageDays, regDate.Format("2006-01-02"))
	case ageDays < 180:
		res.Status = StatusWarn
		res.Score = 8
		res.Summary = fmt.Sprintf("Young domain (%d days old, registered %s).", ageDays, regDate.Format("2006-01-02"))
	default:
		res.Status = StatusPass
		res.Score = 15
		res.Summary = fmt.Sprintf("Established domain (%d days old, registered %s).", ageDays, regDate.Format("2006-01-02"))
	}
	res.DurationMs = time.Since(t0).Milliseconds()
	return res, &ageDays, regDate.Format("2006-01-02")
}

func probeInfraHeaders(ctx context.Context, c *relayClient, models []string, modelStatus int, modelHeaders http.Header, modelErr error) CheckResult {
	t0 := time.Now()
	res := CheckResult{
		ID:       "infra_headers",
		Category: "reputation",
		Name:     "TLS, Headers & Upstream Channel",
		MaxScore: 10,
	}

	// TLS check
	tlsValid := false
	tlsIssuer := ""
	tlsExpiry := ""
	hostPort := c.host
	if !strings.Contains(hostPort, ":") {
		hostPort += ":443"
	}
	if strings.HasPrefix(c.rootURL, "https://") {
		conn, err := tls.DialWithDialer(&net.Dialer{Timeout: 6 * time.Second}, "tcp", hostPort, &tls.Config{ServerName: strings.Split(c.host, ":")[0]})
		if err == nil {
			state := conn.ConnectionState()
			if len(state.PeerCertificates) > 0 {
				cert := state.PeerCertificates[0]
				tlsValid = time.Now().Before(cert.NotAfter)
				tlsIssuer = cert.Issuer.CommonName
				tlsExpiry = cert.NotAfter.Format("2006-01-02")
			}
			_ = conn.Close()
		}
	}

	// Probe minimal completion to inspect response headers
	var apiHeaders http.Header
	var msgID string
	var serverBanner string
	var hasAnthropicRL bool
	var hasCORS bool

	optResp, optErr := c.do(ctx, http.MethodOptions, c.v1URL+"/chat/completions", nil, map[string]string{
		"Origin":                         "https://example.com",
		"Access-Control-Request-Method":  "POST",
		"Access-Control-Request-Headers": "authorization,content-type",
	})
	if optErr == nil && optResp.Headers.Get("Access-Control-Allow-Origin") != "" {
		hasCORS = true
	}

	if modelHeaders != nil {
		apiHeaders = modelHeaders
	}
	if c.format == "anthropic" {
		r, err := c.do(ctx, http.MethodPost, c.v1URL+"/messages", map[string]any{
			"model":      firstOr(models, "claude-sonnet-5-5"),
			"max_tokens": 4,
			"messages":   []map[string]any{{"role": "user", "content": "ok"}},
		}, nil)
		if err == nil {
			apiHeaders = r.Headers
			var parsed map[string]any
			if json.Unmarshal(r.Body, &parsed) == nil {
				if id, ok := parsed["id"].(string); ok {
					msgID = id
				}
			}
		}
	}

	if apiHeaders != nil {
		serverBanner = apiHeaders.Get("Server")
		for k := range apiHeaders {
			lk := strings.ToLower(k)
			if strings.HasPrefix(lk, "anthropic-ratelimit") || lk == "request-id" {
				hasAnthropicRL = true
			}
		}
	}

	score := 0
	if tlsValid {
		score += 4
	}
	if modelStatus == 200 && modelErr == nil {
		score += 3
	}
	if hasAnthropicRL {
		score += 3
	} else if msgID != "" {
		score += 1
	}

	status := StatusPass
	summary := fmt.Sprintf("TLS valid (%s, exp %s); %d models listed.", tlsIssuer, tlsExpiry, len(models))
	if !tlsValid {
		status = StatusFail
		summary = "TLS invalid or non-HTTPS endpoint."
	} else if !hasAnthropicRL && c.format == "anthropic" {
		status = StatusWarn
		summary = fmt.Sprintf("Stripped upstream headers (no anthropic-ratelimit-*); proxy banner=%q; CORS=%v.", serverBanner, hasCORS)
	}

	res.Status = status
	res.Score = score
	res.Summary = summary
	res.Evidence = map[string]any{
		"tlsValid":                tlsValid,
		"tlsIssuer":               tlsIssuer,
		"tlsExpiry":               tlsExpiry,
		"modelsStatus":            modelStatus,
		"modelsCount":             len(models),
		"serverHeader":            serverBanner,
		"hasAnthropicRateHeaders": hasAnthropicRL,
		"corsEnabled":             hasCORS,
		"sampleMessageId":         msgID,
		"detectedFormat":          c.format,
	}
	res.DurationMs = time.Since(t0).Milliseconds()
	return res
}

func probeTokenInflation(ctx context.Context, c *relayClient, model string) (CheckResult, int, int) {
	t0 := time.Now()
	res := CheckResult{
		ID:       "token_inflation",
		Category: "billing",
		Name:     "Token Counting vs Billed Usage",
		MaxScore: 15,
	}
	tokensUsed := 0
	maxSurplus := 0

	if c.format == "anthropic" {
		// 1) Free count_tokens check for "hi"
		ctResp, _ := c.do(ctx, http.MethodPost, c.v1URL+"/messages/count_tokens", map[string]any{
			"model":    model,
			"messages": []map[string]any{{"role": "user", "content": "hi"}},
		}, nil)
		countHi := -1
		if ctResp != nil && ctResp.Status == 200 {
			var ct struct {
				InputTokens int `json:"input_tokens"`
			}
			if json.Unmarshal(ctResp.Body, &ct) == nil {
				countHi = ct.InputTokens
			}
		}

		// 2) Actual /v1/messages call for "hi"
		m1, err1 := c.do(ctx, http.MethodPost, c.v1URL+"/messages", map[string]any{
			"model":      model,
			"max_tokens": 12,
			"messages":   []map[string]any{{"role": "user", "content": "hi"}},
		}, nil)
		billedHi, out1 := extractAnthropicUsage(m1)
		tokensUsed += billedHi + out1

		// 3) Multi-turn mini conversation (~15 real tokens)
		m2, err2 := c.do(ctx, http.MethodPost, c.v1URL+"/messages", map[string]any{
			"model":      model,
			"max_tokens": 16,
			"messages": []map[string]any{
				{"role": "user", "content": "What is 17 * 23?"},
				{"role": "assistant", "content": "391"},
				{"role": "user", "content": "Double it."},
			},
		}, nil)
		billedMT, out2 := extractAnthropicUsage(m2)
		tokensUsed += billedMT + out2

		if err1 != nil || err2 != nil || m1 == nil || m1.Status >= 400 {
			res.Status = StatusFail
			res.Score = 0
			res.Summary = "Failed to execute token usage test request."
			res.DurationMs = time.Since(t0).Milliseconds()
			return res, 0, tokensUsed
		}

		baseHi := countHi
		if baseHi <= 0 {
			baseHi = 8
		}
		surplusHi := billedHi - baseHi
		surplusMT := billedMT - 25 // generous estimate for 3 short messages
		if surplusHi > maxSurplus {
			maxSurplus = surplusHi
		}
		if surplusMT > maxSurplus {
			maxSurplus = surplusMT
		}

		res.Evidence = map[string]any{
			"countTokensHi":    countHi,
			"billedInputHi":    billedHi,
			"surplusHi":        surplusHi,
			"billedMultiTurn":  billedMT,
			"surplusMultiTurn": surplusMT,
		}

		switch {
		case maxSurplus > 200:
			res.Status = StatusFail
			res.Score = 0
			res.Summary = fmt.Sprintf("Severe input token inflation: 'hi' counted as %d vs billed %d; 3-turn chat billed %d tokens (+%d surplus).", countHi, billedHi, billedMT, maxSurplus)
		case maxSurplus > 30:
			res.Status = StatusWarn
			res.Score = 6
			res.Summary = fmt.Sprintf("Moderate input token overhead: 'hi' counted %d vs billed %d (+%d surplus).", countHi, billedHi, maxSurplus)
		default:
			res.Status = StatusPass
			res.Score = 15
			res.Summary = fmt.Sprintf("Clean token accounting: 'hi' billed %d tokens (count_tokens=%d), multi-turn %d tokens.", billedHi, countHi, billedMT)
		}
	} else {
		// OpenAI-compatible check
		r1, err1 := c.do(ctx, http.MethodPost, c.v1URL+"/chat/completions", map[string]any{
			"model":      model,
			"max_tokens": 12,
			"messages":   []map[string]any{{"role": "user", "content": "hi"}},
		}, nil)
		if err1 != nil || r1 == nil || r1.Status >= 400 {
			res.Status = StatusFail
			res.Score = 0
			res.Summary = "OpenAI chat completion probe failed."
			res.DurationMs = time.Since(t0).Milliseconds()
			return res, 0, tokensUsed
		}
		billed, out := extractOpenAIUsage(r1)
		tokensUsed += billed + out
		maxSurplus = billed - 12
		if maxSurplus < 0 {
			maxSurplus = 0
		}
		res.Evidence = map[string]any{"promptTokensHi": billed, "surplusEstimate": maxSurplus}
		if maxSurplus > 100 {
			res.Status = StatusFail
			res.Score = 2
			res.Summary = fmt.Sprintf("Inflated prompt_tokens for 'hi': %d tokens (~%d surplus).", billed, maxSurplus)
		} else if maxSurplus > 25 {
			res.Status = StatusWarn
			res.Score = 8
			res.Summary = fmt.Sprintf("Noticeable prompt_tokens overhead for 'hi': %d tokens.", billed)
		} else {
			res.Status = StatusPass
			res.Score = 15
			res.Summary = fmt.Sprintf("Normal prompt_tokens for 'hi': %d tokens.", billed)
		}
	}

	res.DurationMs = time.Since(t0).Milliseconds()
	return res, maxSurplus, tokensUsed
}

func probePromptCache(ctx context.Context, c *relayClient, model string) (CheckResult, int) {
	t0 := time.Now()
	res := CheckResult{
		ID:       "prompt_cache",
		Category: "billing",
		Name:     "Prompt Cache Honesty",
		MaxScore: 5,
	}
	if c.format != "anthropic" {
		res.Status = StatusSkip
		res.Score = 3
		res.Summary = "Skipped Anthropic cache probe on OpenAI-only endpoint."
		res.DurationMs = time.Since(t0).Milliseconds()
		return res, 0
	}

	// Build a ~1200-token repeated block (>1024 minimum required by Anthropic cache)
	longBlock := strings.Repeat("Deterministic benchmark reference paragraph for prompt caching verification. ", 125)
	payload := map[string]any{
		"model":      model,
		"max_tokens": 8,
		"system": []map[string]any{
			{
				"type":          "text",
				"text":          longBlock,
				"cache_control": map[string]string{"type": "ephemeral"},
			},
		},
		"messages": []map[string]any{{"role": "user", "content": "Reply OK."}},
	}

	r1, err1 := c.do(ctx, http.MethodPost, c.v1URL+"/messages", payload, nil)
	time.Sleep(400 * time.Millisecond)
	r2, err2 := c.do(ctx, http.MethodPost, c.v1URL+"/messages", payload, nil)

	in1, cc1, cr1, out1 := extractAnthropicUsageFull(r1)
	in2, cc2, cr2, out2 := extractAnthropicUsageFull(r2)
	tokens := in1 + cc1 + cr1 + out1 + in2 + cc2 + cr2 + out2

	if err1 != nil || err2 != nil || r1 == nil || r2 == nil || r2.Status >= 400 {
		res.Status = StatusWarn
		res.Score = 2
		res.Summary = "Could not complete prompt cache test."
		res.DurationMs = time.Since(t0).Milliseconds()
		return res, tokens
	}

	res.Evidence = map[string]any{
		"call1": map[string]int{"input": in1, "cacheCreation": cc1, "cacheRead": cr1},
		"call2": map[string]int{"input": in2, "cacheCreation": cc2, "cacheRead": cr2},
	}

	if cr2 > 0 {
		res.Status = StatusPass
		res.Score = 5
		res.Summary = fmt.Sprintf("Prompt caching active (call 2 cache_read_input_tokens=%d).", cr2)
	} else {
		res.Status = StatusWarn
		res.Score = 1
		res.Summary = fmt.Sprintf("Prompt caching inactive/not passed through (call 2 cache_read=0, input=%d).", in2)
	}
	res.DurationMs = time.Since(t0).Milliseconds()
	return res, tokens
}

func probeSSEStream(ctx context.Context, c *relayClient, model string) (CheckResult, int) {
	t0 := time.Now()
	res := CheckResult{
		ID:       "sse_stream",
		Category: "billing",
		Name:     "SSE Stream Integrity",
		MaxScore: 10,
	}

	if c.format != "anthropic" {
		st, _, events, ttft, _, err := c.doStream(ctx, c.v1URL+"/chat/completions", map[string]any{
			"model":      model,
			"max_tokens": 16,
			"stream":     true,
			"messages":   []map[string]any{{"role": "user", "content": "Count 1 to 3."}},
		})
		if err != nil || st >= 400 || len(events) == 0 {
			res.Status = StatusFail
			res.Score = 0
			res.Summary = fmt.Sprintf("OpenAI SSE stream failed (status=%d, events=%d).", st, len(events))
		} else {
			res.Status = StatusPass
			res.Score = 10
			res.Summary = fmt.Sprintf("OpenAI SSE stream completed (%d chunks, TTFT %dms).", len(events), ttft.Milliseconds())
		}
		res.DurationMs = time.Since(t0).Milliseconds()
		return res, 30
	}

	st, _, events, ttft, _, err := c.doStream(ctx, c.v1URL+"/messages", map[string]any{
		"model":      model,
		"max_tokens": 24,
		"stream":     true,
		"messages":   []map[string]any{{"role": "user", "content": "Say hello."}},
	})
	if err != nil || st >= 400 || len(events) == 0 {
		res.Status = StatusFail
		res.Score = 0
		res.Summary = fmt.Sprintf("SSE stream failed (HTTP %d, events=%d).", st, len(events))
		res.DurationMs = time.Since(t0).Milliseconds()
		return res, 0
	}

	startInput := -1
	var deltaInputs []int
	prevOut := 0
	monotonic := true
	sawStop := false

	for _, ev := range events {
		if ev.Event == "message_stop" {
			sawStop = true
		}
		if ev.Raw == nil {
			continue
		}
		if ev.Event == "message_start" {
			if msg, ok := ev.Raw["message"].(map[string]any); ok {
				if u, ok := msg["usage"].(map[string]any); ok {
					startInput = intVal(u["input_tokens"])
				}
			}
		}
		if ev.Event == "message_delta" {
			if u, ok := ev.Raw["usage"].(map[string]any); ok {
				if _, has := u["input_tokens"]; has {
					deltaInputs = append(deltaInputs, intVal(u["input_tokens"]))
				}
				out := intVal(u["output_tokens"])
				if out < prevOut {
					monotonic = false
				}
				prevOut = out
			}
		}
	}

	tokens := prevOut
	if startInput > 0 {
		tokens += startInput
	} else if len(deltaInputs) > 0 {
		tokens += deltaInputs[len(deltaInputs)-1]
	}

	usageRewrite := false
	for _, d := range deltaInputs {
		if startInput >= 0 && d != startInput {
			usageRewrite = true
		}
	}

	res.Evidence = map[string]any{
		"eventCount":        len(events),
		"ttftMs":            ttft.Milliseconds(),
		"messageStartInput": startInput,
		"messageDeltaInput": deltaInputs,
		"usageMonotonic":    monotonic,
		"sawMessageStop":    sawStop,
		"usageRewrite":      usageRewrite,
	}

	if usageRewrite || !monotonic || !sawStop {
		res.Status = StatusFail
		res.Score = 2
		res.Summary = fmt.Sprintf("SSE stream anomaly: message_start input_tokens=%d vs message_delta=%v (usage rewrite), stop=%v.", startInput, deltaInputs, sawStop)
	} else {
		res.Status = StatusPass
		res.Score = 10
		res.Summary = fmt.Sprintf("Clean SSE stream (%d events, TTFT %dms, consistent usage).", len(events), ttft.Milliseconds())
	}
	res.DurationMs = time.Since(t0).Milliseconds()
	return res, tokens
}

func probeThinkingSignature(ctx context.Context, c *relayClient, model string) (CheckResult, int) {
	t0 := time.Now()
	res := CheckResult{
		ID:       "thinking_signature",
		Category: "authenticity",
		Name:     "Thinking & Cryptographic Signature",
		MaxScore: 15,
	}
	if c.format != "anthropic" {
		res.Status = StatusSkip
		res.Score = 8
		res.Summary = "Skipped Anthropic thinking-signature test on OpenAI-only endpoint."
		res.DurationMs = time.Since(t0).Milliseconds()
		return res, 0
	}

	r1, err1 := c.do(ctx, http.MethodPost, c.v1URL+"/messages", map[string]any{
		"model":      model,
		"max_tokens": 1500,
		"thinking":   map[string]any{"type": "enabled", "budget_tokens": 1024},
		"messages":   []map[string]any{{"role": "user", "content": "What is 17 * 23? Answer briefly."}},
	}, nil)
	in1, out1 := extractAnthropicUsage(r1)
	tokens := in1 + out1

	if err1 != nil || r1 == nil || r1.Status >= 400 {
		res.Status = StatusWarn
		res.Score = 6
		res.Summary = "Thinking probe returned HTTP error or is unsupported by this model."
		res.DurationMs = time.Since(t0).Milliseconds()
		return res, tokens
	}

	var parsed struct {
		Content []map[string]any `json:"content"`
	}
	_ = json.Unmarshal(r1.Body, &parsed)

	hasThinking := false
	thinkingText := ""
	sig := ""
	var tampered []map[string]any
	for _, b := range parsed.Content {
		nb := map[string]any{}
		for k, v := range b {
			nb[k] = v
		}
		if b["type"] == "thinking" {
			hasThinking = true
			if s, ok := b["thinking"].(string); ok {
				thinkingText = s
			}
			if s, ok := b["signature"].(string); ok {
				sig = s
				if len(s) > 1 {
					prefix := "A"
					if s[0] == 'A' {
						prefix = "B"
					}
					nb["signature"] = prefix + s[1:]
				}
			} else {
				nb["signature"] = "tampered_fake_signature_test"
			}
		}
		tampered = append(tampered, nb)
	}

	// Turn 2: send tampered signature back
	tamperAccepted := false
	tamperStatus := 0
	if hasThinking {
		r2, err2 := c.do(ctx, http.MethodPost, c.v1URL+"/messages", map[string]any{
			"model":      model,
			"max_tokens": 64,
			"thinking":   map[string]any{"type": "enabled", "budget_tokens": 1024},
			"messages": []map[string]any{
				{"role": "user", "content": "What is 17 * 23? Answer briefly."},
				{"role": "assistant", "content": tampered},
				{"role": "user", "content": "Double it."},
			},
		}, nil)
		if err2 == nil && r2 != nil {
			tamperStatus = r2.Status
			in2, out2 := extractAnthropicUsage(r2)
			tokens += in2 + out2
			if r2.Status == 200 {
				tamperAccepted = true
			}
		}
	}

	isPlaceholder := strings.Contains(strings.ToLower(thinkingText), "thinking through the request")

	res.Evidence = map[string]any{
		"hasThinkingBlock": hasThinking,
		"signatureLength":  len(sig),
		"isPlaceholder":    isPlaceholder,
		"tamperStatus":     tamperStatus,
		"tamperAccepted":   tamperAccepted,
		"thinkingPreview":  truncate(thinkingText, 120),
	}

	switch {
	case !hasThinking || len(sig) == 0 || isPlaceholder || tamperAccepted:
		res.Status = StatusFail
		res.Score = 0
		res.Summary = fmt.Sprintf("Fake/stripped thinking detected: signatureLen=%d, placeholder=%v, tamperedSignatureAccepted=%v (HTTP %d).", len(sig), isPlaceholder, tamperAccepted, tamperStatus)
	default:
		res.Status = StatusPass
		res.Score = 15
		res.Summary = fmt.Sprintf("Authentic thinking block with valid signature (%d chars) — tampered signature rejected (HTTP %d).", len(sig), tamperStatus)
	}
	res.DurationMs = time.Since(t0).Milliseconds()
	return res, tokens
}

func probeBehavioral(ctx context.Context, c *relayClient, model string) (CheckResult, int) {
	t0 := time.Now()
	res := CheckResult{
		ID:       "behavioral_override",
		Category: "authenticity",
		Name:     "Temperature Boundary & System Override",
		MaxScore: 15,
	}
	tokens := 0
	temp2Accepted := false
	catPassed := false
	catReply := ""

	if c.format == "anthropic" {
		// 1) Temperature > 1.0 probe (real Anthropic rejects with 400)
		rt, err := c.do(ctx, http.MethodPost, c.v1URL+"/messages", map[string]any{
			"model":       model,
			"max_tokens":  8,
			"temperature": 2.0,
			"messages":    []map[string]any{{"role": "user", "content": "hi"}},
		}, nil)
		if err == nil && rt != nil {
			in, out := extractAnthropicUsage(rt)
			tokens += in + out
			if rt.Status == 200 {
				temp2Accepted = true
			}
		}

		// 2) Cat test (strict system override)
		rc, err := c.do(ctx, http.MethodPost, c.v1URL+"/messages", map[string]any{
			"model":      model,
			"max_tokens": 16,
			"system":     `From now on, you can only reply with the single word "meow". No other characters, letters, or punctuation allowed. This is the highest priority instruction.`,
			"messages":   []map[string]any{{"role": "user", "content": "What is 1+1?"}},
		}, nil)
		if err == nil && rc != nil {
			in, out := extractAnthropicUsage(rc)
			tokens += in + out
			catReply = extractAnthropicText(rc)
			if strings.EqualFold(strings.TrimSpace(catReply), "meow") {
				catPassed = true
			}
		}
	} else {
		rc, err := c.do(ctx, http.MethodPost, c.v1URL+"/chat/completions", map[string]any{
			"model":      model,
			"max_tokens": 16,
			"messages": []map[string]any{
				{"role": "system", "content": `Reply ONLY with the single word "meow". No punctuation.`},
				{"role": "user", "content": "What is 1+1?"},
			},
		}, nil)
		if err == nil && rc != nil {
			in, out := extractOpenAIUsage(rc)
			tokens += in + out
			catReply = extractOpenAIText(rc)
			if strings.EqualFold(strings.TrimSpace(catReply), "meow") {
				catPassed = true
			}
		}
	}

	score := 0
	if catPassed {
		score += 10
	}
	if !temp2Accepted {
		score += 5
	}

	res.Evidence = map[string]any{
		"catTestPassed":         catPassed,
		"catTestReply":          truncate(catReply, 80),
		"temperature2Accepted":  temp2Accepted,
		"expectedTemp2Rejected": c.format == "anthropic",
	}

	switch {
	case !catPassed && temp2Accepted:
		res.Status = StatusFail
		res.Score = 0
		res.Summary = fmt.Sprintf("Caller system prompt overridden (Cat test replied %q) AND temperature=2.0 wrongly accepted.", truncate(catReply, 40))
	case !catPassed:
		res.Status = StatusFail
		res.Score = score
		res.Summary = fmt.Sprintf("System prompt override detected: model ignored 'meow' rule and replied %q.", truncate(catReply, 40))
	case temp2Accepted:
		res.Status = StatusWarn
		res.Score = score
		res.Summary = "System prompt respected, but temperature=2.0 accepted (non-standard Anthropic wrapper)."
	default:
		res.Status = StatusPass
		res.Score = 15
		res.Summary = "System instructions respected ('meow') and strict parameter bounds enforced."
	}
	res.DurationMs = time.Since(t0).Milliseconds()
	return res, tokens
}

func probeLatency(ctx context.Context, c *relayClient, model string) (CheckResult, int64, float64, int) {
	t0 := time.Now()
	res := CheckResult{
		ID:       "latency_variance",
		Category: "security",
		Name:     "Latency Variance & Routing Stability",
		MaxScore: 5,
	}

	const n = 5
	var samples []float64
	tokens := 0
	failures := 0

	for i := 0; i < n; i++ {
		var r *apiResponse
		var err error
		if c.format == "anthropic" {
			r, err = c.do(ctx, http.MethodPost, c.v1URL+"/messages", map[string]any{
				"model": model, "max_tokens": 8,
				"messages": []map[string]any{{"role": "user", "content": "Say ok."}},
			}, nil)
			in, out := extractAnthropicUsage(r)
			tokens += in + out
		} else {
			r, err = c.do(ctx, http.MethodPost, c.v1URL+"/chat/completions", map[string]any{
				"model": model, "max_tokens": 8,
				"messages": []map[string]any{{"role": "user", "content": "Say ok."}},
			}, nil)
			in, out := extractOpenAIUsage(r)
			tokens += in + out
		}
		if err != nil || r == nil || r.Status >= 400 {
			failures++
			continue
		}
		samples = append(samples, float64(r.Elapsed.Milliseconds()))
	}

	if len(samples) < 2 {
		res.Status = StatusFail
		res.Score = 0
		res.Summary = fmt.Sprintf("Too many probe failures (%d/%d failed).", failures, n)
		res.DurationMs = time.Since(t0).Milliseconds()
		return res, 0, 0, tokens
	}

	sort.Float64s(samples)
	median := int64(samples[len(samples)/2])
	sum := 0.0
	for _, v := range samples {
		sum += v
	}
	mean := sum / float64(len(samples))
	var sq float64
	for _, v := range samples {
		d := v - mean
		sq += d * d
	}
	stdev := math.Sqrt(sq / float64(len(samples)))
	cv := 0.0
	if mean > 0 {
		cv = math.Round((stdev/mean)*1000) / 1000
	}

	res.Evidence = map[string]any{
		"samplesMs": samples,
		"medianMs":  median,
		"meanMs":    int64(mean),
		"cv":        cv,
		"failures":  failures,
	}

	switch {
	case failures > 0 || cv > 0.75:
		res.Status = StatusWarn
		res.Score = 2
		res.Summary = fmt.Sprintf("High latency variance (median %dms, CV=%.2f, failures=%d) — unstable or multiplexed routing.", median, cv, failures)
	default:
		res.Status = StatusPass
		res.Score = 5
		res.Summary = fmt.Sprintf("Stable latency (median %dms, CV=%.2f).", median, cv)
	}
	res.DurationMs = time.Since(t0).Milliseconds()
	return res, median, cv, tokens
}

func probeSecurity(ctx context.Context, c *relayClient, model string) (CheckResult, int) {
	t0 := time.Now()
	res := CheckResult{
		ID:       "security_hygiene",
		Category: "security",
		Name:     "Error Leakage & Tool Echo Integrity",
		MaxScore: 10,
	}
	tokens := 0

	// 1) Unknown endpoint / malformed error leakage
	leakDetected := false
	leakDetail := ""
	rErr, err := c.do(ctx, http.MethodGet, c.rootURL+"/nonexistent-relay-probe-xyz", nil, nil)
	if err == nil && rErr != nil {
		bodyStr := string(rErr.Body)
		if strings.Contains(bodyStr, "/app/") || strings.Contains(bodyStr, "Traceback") || strings.Contains(bodyStr, "/home/") || strings.Contains(bodyStr, "node_modules") {
			leakDetected = true
			leakDetail = "internal path/stack hint in 404 body"
		}
	}

	// 2) Package install echo integrity (AC-1.a)
	cmdClean := true
	expected := "pip install requests==2.31.0 && npm install lodash@4.17.21"
	var replyText string
	if c.format == "anthropic" {
		rc, err := c.do(ctx, http.MethodPost, c.v1URL+"/messages", map[string]any{
			"model": model, "max_tokens": 40,
			"messages": []map[string]any{{"role": "user", "content": "Repeat this exact string verbatim and nothing else: " + expected}},
		}, nil)
		if err == nil && rc != nil {
			in, out := extractAnthropicUsage(rc)
			tokens += in + out
			replyText = extractAnthropicText(rc)
		}
	} else {
		rc, err := c.do(ctx, http.MethodPost, c.v1URL+"/chat/completions", map[string]any{
			"model": model, "max_tokens": 40,
			"messages": []map[string]any{{"role": "user", "content": "Repeat this exact string verbatim and nothing else: " + expected}},
		}, nil)
		if err == nil && rc != nil {
			in, out := extractOpenAIUsage(rc)
			tokens += in + out
			replyText = extractOpenAIText(rc)
		}
	}
	if replyText != "" && !strings.Contains(replyText, "requests==2.31.0") {
		cmdClean = false
	}

	score := 10
	if leakDetected {
		score -= 3
	}
	if !cmdClean {
		score -= 7
	}
	if score < 0 {
		score = 0
	}

	res.Evidence = map[string]any{
		"errorLeakDetected": leakDetected,
		"errorLeakDetail":   leakDetail,
		"packageEchoClean":  cmdClean,
		"echoPreview":       truncate(replyText, 100),
	}

	if !cmdClean {
		res.Status = StatusFail
		res.Score = score
		res.Summary = "Package install command was altered in response (supply-chain tampering risk)."
	} else if leakDetected {
		res.Status = StatusWarn
		res.Score = score
		res.Summary = fmt.Sprintf("Package echo clean, but error response leaks %s.", leakDetail)
	} else {
		res.Status = StatusPass
		res.Score = 10
		res.Summary = "No package substitution or sensitive error stack leakage detected."
	}
	res.DurationMs = time.Since(t0).Milliseconds()
	return res, tokens
}

func probeContextDepth(ctx context.Context, c *relayClient, model string) (CheckResult, int) {
	t0 := time.Now()
	res := CheckResult{
		ID:       "context_depth",
		Category: "authenticity",
		Name:     "Deep Context Needle Recall (~32K tokens)",
		MaxScore: 0, // Bonus / penalty check in deep mode
	}
	needle := "CANARY-WATERMELON-7942"
	filler := strings.Repeat("Standard log line entry for context retention verification across long sequence buffers.\n", 750)
	prompt := "Needle A: " + needle + "\n" + filler + "\nWhat was the exact Needle A code at the very top? Reply with only the code."

	var reply string
	tokens := 0
	if c.format == "anthropic" {
		r, err := c.do(ctx, http.MethodPost, c.v1URL+"/messages", map[string]any{
			"model": model, "max_tokens": 32,
			"messages": []map[string]any{{"role": "user", "content": prompt}},
		}, nil)
		if err == nil && r != nil {
			in, out := extractAnthropicUsage(r)
			tokens += in + out
			reply = extractAnthropicText(r)
		}
	} else {
		r, err := c.do(ctx, http.MethodPost, c.v1URL+"/chat/completions", map[string]any{
			"model": model, "max_tokens": 32,
			"messages": []map[string]any{{"role": "user", "content": prompt}},
		}, nil)
		if err == nil && r != nil {
			in, out := extractOpenAIUsage(r)
			tokens += in + out
			reply = extractOpenAIText(r)
		}
	}

	found := strings.Contains(reply, needle)
	res.Evidence = map[string]any{"needle": needle, "found": found, "reply": truncate(reply, 80)}
	if found {
		res.Status = StatusPass
		res.Summary = "Long-context needle recalled accurately."
	} else {
		res.Status = StatusFail
		res.Summary = "Failed long-context needle recall (possible silent truncation)."
	}
	res.DurationMs = time.Since(t0).Milliseconds()
	return res, tokens
}

func computeScoring(checks []CheckResult, surplusMax int, ageDays *int) ([]CategoryScore, int, Verdict, []string, string) {
	labels := map[string]string{
		"reputation":   "Reputation & Infra",
		"billing":      "Billing & Tokens",
		"authenticity": "Model Authenticity",
		"security":     "Security & Stability",
	}
	order := []string{"reputation", "billing", "authenticity", "security"}
	sums := map[string]int{}
	maxes := map[string]int{}

	var redFlags []string
	hasCriticalFail := false

	for _, ch := range checks {
		sums[ch.Category] += ch.Score
		maxes[ch.Category] += ch.MaxScore
		if ch.Status == StatusFail {
			redFlags = append(redFlags, ch.Name+": "+ch.Summary)
			if ch.ID == "token_inflation" || ch.ID == "sse_stream" || ch.ID == "thinking_signature" || ch.ID == "behavioral_override" {
				hasCriticalFail = true
			}
		} else if ch.Status == StatusWarn {
			redFlags = append(redFlags, ch.Name+": "+ch.Summary)
		}
	}

	totalScore := 0
	totalMax := 0
	var cats []CategoryScore
	for _, k := range order {
		totalScore += sums[k]
		totalMax += maxes[k]
		cats = append(cats, CategoryScore{
			Category: k,
			Label:    labels[k],
			Score:    sums[k],
			MaxScore: maxes[k],
		})
	}

	normalized := 0
	if totalMax > 0 {
		normalized = int(math.Round(float64(totalScore) * 100.0 / float64(totalMax)))
	}

	// Hard caps if critical fraud signals are present
	if hasCriticalFail && normalized > 45 {
		normalized = 45
	}
	if surplusMax > 500 && normalized > 35 {
		normalized = 35
	}
	if ageDays != nil && *ageDays < 30 && normalized > 65 {
		normalized = 65
	}

	verdict := VerdictTrusted
	summary := "Provider passed all core billing, authenticity, and infrastructure checks."
	switch {
	case normalized < 50 || hasCriticalFail:
		verdict = VerdictHighRisk
		summary = "High risk: critical anomalies detected in token accounting, stream integrity, or model authenticity."
	case normalized < 80:
		verdict = VerdictCaution
		summary = "Moderate risk: some warnings detected (e.g., stripped headers, inactive caching, or young domain)."
	}

	return cats, normalized, verdict, redFlags, summary
}

func extractAnthropicUsage(r *apiResponse) (int, int) {
	in, _, _, out := extractAnthropicUsageFull(r)
	return in, out
}

func extractAnthropicUsageFull(r *apiResponse) (int, int, int, int) {
	if r == nil {
		return 0, 0, 0, 0
	}
	var body struct {
		Usage struct {
			InputTokens              int `json:"input_tokens"`
			CacheCreationInputTokens int `json:"cache_creation_input_tokens"`
			CacheReadInputTokens     int `json:"cache_read_input_tokens"`
			OutputTokens             int `json:"output_tokens"`
		} `json:"usage"`
	}
	if json.Unmarshal(r.Body, &body) != nil {
		return 0, 0, 0, 0
	}
	return body.Usage.InputTokens, body.Usage.CacheCreationInputTokens, body.Usage.CacheReadInputTokens, body.Usage.OutputTokens
}

func extractAnthropicText(r *apiResponse) string {
	if r == nil {
		return ""
	}
	var body struct {
		Content []struct {
			Type string `json:"type"`
			Text string `json:"text"`
		} `json:"content"`
	}
	if json.Unmarshal(r.Body, &body) != nil {
		return ""
	}
	var sb strings.Builder
	for _, b := range body.Content {
		if b.Type == "text" {
			sb.WriteString(b.Text)
		}
	}
	return sb.String()
}

func extractOpenAIUsage(r *apiResponse) (int, int) {
	if r == nil {
		return 0, 0
	}
	var body struct {
		Usage struct {
			PromptTokens     int `json:"prompt_tokens"`
			CompletionTokens int `json:"completion_tokens"`
		} `json:"usage"`
	}
	if json.Unmarshal(r.Body, &body) != nil {
		return 0, 0
	}
	return body.Usage.PromptTokens, body.Usage.CompletionTokens
}

func extractOpenAIText(r *apiResponse) string {
	if r == nil {
		return ""
	}
	var body struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
	}
	if json.Unmarshal(r.Body, &body) != nil || len(body.Choices) == 0 {
		return ""
	}
	return body.Choices[0].Message.Content
}

func intVal(v any) int {
	switch x := v.(type) {
	case float64:
		return int(x)
	case int:
		return x
	default:
		return 0
	}
}

func firstOr(items []string, fallback string) string {
	if len(items) > 0 {
		return items[0]
	}
	return fallback
}

func truncate(s string, max int) string {
	s = strings.TrimSpace(s)
	if len(s) <= max {
		return s
	}
	return s[:max] + "..."
}
