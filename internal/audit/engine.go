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
	if status >= 400 && len(models) == 0 {
		return nil, "", fmt.Errorf("GET /v1/models returned HTTP %d", status)
	}
	return models, c.rootURL, nil
}

// RunBatch runs sequential model audits across selected models and streams per-model progress.
func RunBatch(ctx context.Context, req AuditRequest, onProgress ProgressFunc) ([]AuditReport, error) {
	c, err := newRelayClient(req.BaseURL, req.APIKey, req.Format)
	if err != nil {
		return nil, err
	}
	models := make([]string, 0, len(req.Models))
	seen := map[string]bool{}
	for _, m := range req.Models {
		m = strings.TrimSpace(m)
		if m != "" && !seen[m] {
			seen[m] = true
			models = append(models, m)
		}
	}
	if len(models) == 0 {
		if m := strings.TrimSpace(req.Model); m != "" {
			models = []string{m}
		} else {
			discovered, _, _, _ := c.fetchModels(ctx)
			if len(discovered) > 0 {
				models = append(models, pickModelByHint(discovered, []string{"sonnet", "gpt", "gemini", "grok"}, discovered[0]))
			} else {
				models = []string{"claude-sonnet-5-5"}
			}
		}
	}
	if len(models) > 12 {
		models = models[:12]
	}

	reports := make([]AuditReport, 0, len(models))
	for idx, m := range models {
		if ctx.Err() != nil {
			return reports, ctx.Err()
		}
		if onProgress != nil {
			onProgress(ProgressEvent{
				Type:       "model_start",
				Model:      m,
				BatchIndex: idx + 1,
				BatchTotal: len(models),
				Message:    fmt.Sprintf("Модель %d/%d: %s", idx+1, len(models), m),
			})
		}
		subReq := req
		subReq.Model = m
		subReq.Models = nil
		rep, err := Run(ctx, subReq, func(ev ProgressEvent) {
			if ev.Type == "done" || onProgress == nil {
				return
			}
			ev.Model = m
			ev.BatchIndex = idx + 1
			ev.BatchTotal = len(models)
			onProgress(ev)
		})
		if err != nil {
			if onProgress != nil {
				onProgress(ProgressEvent{
					Type:       "error",
					Model:      m,
					BatchIndex: idx + 1,
					BatchTotal: len(models),
					Error:      err.Error(),
					Message:    err.Error(),
				})
			}
			continue
		}
		reports = append(reports, *rep)
		if onProgress != nil {
			onProgress(ProgressEvent{
				Type:       "model_done",
				Model:      m,
				BatchIndex: idx + 1,
				BatchTotal: len(models),
				Report:     rep,
				Message:    fmt.Sprintf("%s: %d/100 (%s)", m, rep.TrustScore, rep.Verdict),
			})
		}
	}
	return reports, nil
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
	totalSteps := 12
	if mode == "deep" {
		totalSteps = 13
	}

	emit := func(ev ProgressEvent) {
		if onProgress != nil {
			onProgress(ev)
		}
	}

	emit(ProgressEvent{Type: "start", Step: 0, Total: totalSteps, Model: model, Message: fmt.Sprintf("Старт (%s) · %s", mode, c.domain)})

	// Discover models first if model was omitted or to collect available models
	models, modelStatus, modelHeaders, modelErr := c.fetchModels(ctx)
	if model == "" {
		if len(models) > 0 {
			model = pickModelByHint(models, []string{"sonnet", "gpt-5", "gpt-4", "gemini", "grok"}, models[0])
		} else {
			model = "claude-sonnet-5-5"
		}
	}

	// Auto-detect API format (Anthropic vs OpenAI/Grok/Gemini-compat)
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
			Model:   model,
			Message: fmt.Sprintf("[%d/%d] %s · %s", step, totalSteps, res.Name, res.Status),
			Check:   &res,
		})
	}

	// 1. Auth & Key Preflight (before spending tokens or polluting reputation)
	authCheck, authState, tokAuth := probeAuthPreflight(ctx, c, model, modelStatus)
	tokensUsed += tokAuth
	record(1, authCheck)

	// 2. Domain RDAP age & reputation
	r1, ageDays, createdStr := probeDomainRDAP(ctx, c)
	domainAgeDays = ageDays
	domainCreatedAt = createdStr
	record(2, r1)

	// 3. Infra, TLS, Headers & CORS
	r3 := probeInfraHeaders(ctx, c, models, modelStatus, modelHeaders, modelErr)
	record(3, r3)

	if authState == "invalid_key" || authState == "quota_exhausted" {
		v := VerdictInvalidKey
		sum := "Ключ API недійсний або не підходить до цього провайдера — LLM-тести зупинено, у довідник не збережено."
		if authState == "quota_exhausted" {
			v = VerdictQuotaExhausted
			sum = "На ключі вичерпано баланс або квоту — LLM-тести зупинено, у довідник не збережено."
		}
		report := &AuditReport{
			ID:                   newID(),
			Domain:               c.domain,
			BaseURL:              c.rootURL,
			Format:               c.format,
			Model:                model,
			Mode:                 mode,
			TrustScore:           0,
			Scored:               false,
			AuthStatus:           authState,
			Verdict:              v,
			Summary:              sum,
			CategoryScores:       []CategoryScore{{Category: "reputation", Label: "Інфраструктура", Score: r1.Score + r3.Score, MaxScore: r1.MaxScore + r3.MaxScore}},
			Checks:               checks,
			AvailableModels:      models,
			AvailableModelsCount: len(models),
			DomainAgeDays:        domainAgeDays,
			DomainCreatedAt:      domainCreatedAt,
			RedFlags:             []string{authCheck.Name + ": " + authCheck.Summary},
			EstimatedTokensUsed:  tokensUsed,
			CreatedAt:            time.Now().UTC(),
			DurationMs:           time.Since(started).Milliseconds(),
		}
		emit(ProgressEvent{Type: "done", Step: totalSteps, Total: totalSteps, Model: model, Message: "Зупинено на перевірці ключа", Report: report})
		return report, nil
	}

	// 4. Protocol Compatibility Matrix
	r2, protoSupport, tok2 := probeProtocolMatrix(ctx, c, model, models)
	tokensUsed += tok2
	record(4, r2)

	pace := func() {
		d := 120 * time.Millisecond
		if authState == "rate_limited" {
			d = 350 * time.Millisecond
		}
		select {
		case <-ctx.Done():
		case <-time.After(d):
		}
	}

	// 5. Token Inflation vs count_tokens / baseline
	pace()
	r4, surplus, tok4 := probeTokenInflation(ctx, c, model)
	tokenSurplusMax = surplus
	tokensUsed += tok4
	record(5, r4)

	// 6. Prompt Cache Honesty
	pace()
	r5, tok5 := probePromptCache(ctx, c, model)
	tokensUsed += tok5
	record(6, r5)

	// 7. SSE Stream Integrity & Buffering Detection
	pace()
	r6, tok6 := probeSSEStream(ctx, c, model)
	tokensUsed += tok6
	record(7, r6)

	// 8. Thinking / Reasoning & Cryptographic Signature Replay
	pace()
	r7, tok7 := probeThinkingSignature(ctx, c, model)
	tokensUsed += tok7
	record(8, r7)

	// 9. Tool Calling & JSON Schema
	pace()
	r8, tok8 := probeToolAndJSON(ctx, c, model)
	tokensUsed += tok8
	record(9, r8)

	// 10. Behavioral: Temperature Boundary & System Override (Cat Test)
	pace()
	r9, tok9 := probeBehavioral(ctx, c, model)
	tokensUsed += tok9
	record(10, r9)

	// 11. Latency Variance & Speed Profile
	pace()
	r10, medMs, cv, tok10 := probeLatency(ctx, c, model)
	medianLatencyMs = medMs
	latencyCV = cv
	tokensUsed += tok10
	record(11, r10)

	// 12. Security: Error Leakage & Package Integrity
	pace()
	r11, tok11 := probeSecurity(ctx, c, model)
	tokensUsed += tok11
	record(12, r11)

	// 13. Deep Mode: Long-Context Needle Recall
	if mode == "deep" {
		pace()
		r12, tok12 := probeContextDepth(ctx, c, model)
		tokensUsed += tok12
		record(13, r12)
	}

	catScores, trustScore, verdict, inconclusiveCount, redFlags, summary := computeScoring(checks, tokenSurplusMax, domainAgeDays)
	if authState == "" {
		authState = "ok"
	}

	report := &AuditReport{
		ID:                   newID(),
		Domain:               c.domain,
		BaseURL:              c.rootURL,
		Format:               c.format,
		Model:                model,
		Mode:                 mode,
		TrustScore:           trustScore,
		Scored:               IsScoredVerdict(verdict),
		AuthStatus:           authState,
		Verdict:              verdict,
		Summary:              summary,
		CategoryScores:       catScores,
		Checks:               checks,
		ProtocolSupport:      protoSupport,
		AvailableModels:      models,
		AvailableModelsCount: len(models),
		DomainAgeDays:        domainAgeDays,
		DomainCreatedAt:      domainCreatedAt,
		TokenSurplusMax:      tokenSurplusMax,
		MedianLatencyMs:      medianLatencyMs,
		LatencyCV:            latencyCV,
		InconclusiveCount:    inconclusiveCount,
		RedFlags:             redFlags,
		EstimatedTokensUsed:  tokensUsed,
		CreatedAt:            time.Now().UTC(),
		DurationMs:           time.Since(started).Milliseconds(),
	}

	emit(ProgressEvent{Type: "done", Step: totalSteps, Total: totalSteps, Model: model, Message: "Готово", Report: report})
	return report, nil
}

func newID() string {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func detectFormat(ctx context.Context, c *relayClient, model string) string {
	lower := strings.ToLower(model)
	preferOpenAI := strings.Contains(lower, "gpt") || strings.Contains(lower, "grok") ||
		strings.Contains(lower, "gemini") || strings.Contains(lower, "deepseek") ||
		strings.HasPrefix(lower, "o1") || strings.HasPrefix(lower, "o3") || strings.HasPrefix(lower, "o4")

	if preferOpenAI {
		resp, err := c.do(ctx, http.MethodPost, c.v1URL+"/chat/completions", map[string]any{
			"model":      model,
			"max_tokens": 8,
			"messages":   []map[string]any{{"role": "user", "content": "ok"}},
		}, nil)
		if err == nil && resp != nil && resp.Status < 400 && strings.Contains(string(resp.Body), `"choices"`) {
			return "openai"
		}
	}

	resp, err := c.do(ctx, http.MethodPost, c.v1URL+"/messages", map[string]any{
		"model":      model,
		"max_tokens": 8,
		"messages":   []map[string]any{{"role": "user", "content": "ok"}},
	}, nil)
	if err == nil && resp != nil && resp.Status < 400 && strings.Contains(string(resp.Body), `"content"`) {
		return "anthropic"
	}
	return "openai"
}

func classifyAuthError(status int, body []byte) (string, string) {
	s := strings.ToLower(string(body))
	if isQuotaBody(body) || status == http.StatusPaymentRequired {
		return "quota_exhausted", truncate(strings.TrimSpace(string(body)), 160)
	}
	if status == http.StatusUnauthorized ||
		strings.Contains(s, "invalid_api_key") ||
		strings.Contains(s, "invalid x-api-key") ||
		strings.Contains(s, "authentication_error") ||
		strings.Contains(s, "incorrect api key") ||
		strings.Contains(s, "invalid token") ||
		strings.Contains(s, "api key not valid") ||
		(status == http.StatusForbidden && (strings.Contains(s, "unauthorized") || strings.Contains(s, "forbidden") || strings.Contains(s, "api key"))) {
		return "invalid_key", truncate(strings.TrimSpace(string(body)), 160)
	}
	if status == http.StatusTooManyRequests {
		return "rate_limited", truncate(strings.TrimSpace(string(body)), 160)
	}
	if status >= 500 || status == 0 {
		return "unreachable", truncate(strings.TrimSpace(string(body)), 160)
	}
	return "ok", ""
}

func probeAuthPreflight(ctx context.Context, c *relayClient, model string, modelStatus int) (CheckResult, string, int) {
	t0 := time.Now()
	res := CheckResult{
		ID:       "auth_preflight",
		Category: "reputation",
		Name:     "Перевірка ключа (Preflight)",
		MaxScore: 0,
	}

	if strings.TrimSpace(c.apiKey) == "" {
		res.Status = StatusFail
		res.Summary = "API-ключ не вказано."
		res.DurationMs = time.Since(t0).Milliseconds()
		return res, "invalid_key", 0
	}

	if modelStatus == http.StatusUnauthorized {
		res.Status = StatusFail
		res.ResponseReceived = true
		res.HTTPStatus = modelStatus
		res.Summary = "Ключ відхилено на /v1/models (HTTP 401)."
		res.DurationMs = time.Since(t0).Milliseconds()
		return res, "invalid_key", 0
	}

	var resp *apiResponse
	var err error
	tokens := 0

	switch c.format {
	case "anthropic":
		resp, err = c.do(ctx, http.MethodPost, c.v1URL+"/messages", map[string]any{
			"model":      model,
			"max_tokens": 4,
			"messages":   []map[string]any{{"role": "user", "content": "ok"}},
		}, nil)
		if resp != nil {
			in, out := extractAnthropicUsage(resp)
			tokens += in + out
		}
	case "gemini":
		url := fmt.Sprintf("%s/v1beta/models/%s:generateContent", c.rootURL, model)
		resp, err = c.do(ctx, http.MethodPost, url, map[string]any{
			"contents":         []map[string]any{{"parts": []map[string]any{{"text": "ok"}}}},
			"generationConfig": map[string]any{"maxOutputTokens": 4},
		}, map[string]string{"x-goog-api-key": c.apiKey})
	default:
		resp, err = c.do(ctx, http.MethodPost, c.v1URL+"/chat/completions", map[string]any{
			"model":      model,
			"max_tokens": 4,
			"messages":   []map[string]any{{"role": "user", "content": "ok"}},
		}, nil)
		if resp != nil {
			in, out := extractOpenAIUsage(resp)
			tokens += in + out
		}
	}

	res.DurationMs = time.Since(t0).Milliseconds()
	if err != nil || resp == nil {
		res.Status = StatusWarn
		res.ResponseReceived = false
		res.Summary = fmt.Sprintf("Не вдалося підключитися до API (%v)", err)
		return res, "unreachable", tokens
	}

	res.ResponseReceived = true
	res.HTTPStatus = resp.Status
	state, detail := classifyAuthError(resp.Status, resp.Body)
	res.Evidence = map[string]any{
		"authState": state,
		"http":      resp.Status,
		"detail":    detail,
	}

	switch state {
	case "invalid_key":
		res.Status = StatusFail
		res.Summary = fmt.Sprintf("Ключ недійсний (HTTP %d) · %s", resp.Status, detail)
	case "quota_exhausted":
		res.Status = StatusFail
		res.Summary = fmt.Sprintf("Вичерпано баланс або квоту (HTTP %d) · %s", resp.Status, detail)
	case "rate_limited":
		res.Status = StatusWarn
		res.Summary = fmt.Sprintf("Провайдер повернув HTTP 429 на старті — вмикаємо паузи та повтори")
	case "unreachable":
		res.Status = StatusWarn
		res.Summary = fmt.Sprintf("Тимчасова помилка апстріму (HTTP %d)", resp.Status)
	default:
		res.Status = StatusPass
		res.Summary = fmt.Sprintf("Ключ дійсний (HTTP %d · %s)", resp.Status, c.format)
	}
	return res, state, tokens
}

func probeDomainRDAP(ctx context.Context, c *relayClient) (CheckResult, *int, string) {
	t0 := time.Now()
	res := CheckResult{
		ID:       "domain_rdap",
		Category: "reputation",
		Name:     "Вік домену (RDAP)",
		MaxScore: 15,
	}

	if net.ParseIP(c.domain) != nil || c.domain == "localhost" {
		res.Status = StatusWarn
		res.ResponseReceived = true
		res.Score = 5
		res.Summary = "Пряма IP-адреса без публічного домену"
		res.DurationMs = time.Since(t0).Milliseconds()
		return res, nil, ""
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "https://rdap.org/domain/"+c.domain, nil)
	if err != nil {
		res.Status = StatusInconclusive
		res.Summary = "Не вдалося сформувати RDAP-запит"
		res.DurationMs = time.Since(t0).Milliseconds()
		return res, nil, ""
	}
	req.Header.Set("Accept", "application/rdap+json, application/json")
	httpClient := &http.Client{Timeout: 10 * time.Second}
	resp, err := httpClient.Do(req)
	if err != nil {
		res.Status = StatusInconclusive
		res.Summary = "RDAP не відповів (таймаут)"
		res.DurationMs = time.Since(t0).Milliseconds()
		return res, nil, ""
	}
	defer resp.Body.Close()
	res.HTTPStatus = resp.StatusCode

	var rdap struct {
		Events []struct {
			EventAction string `json:"eventAction"`
			EventDate   string `json:"eventDate"`
		} `json:"events"`
	}
	if resp.StatusCode != 200 || json.NewDecoder(resp.Body).Decode(&rdap) != nil {
		res.Status = StatusInconclusive
		res.Summary = fmt.Sprintf("RDAP повернув HTTP %d", resp.StatusCode)
		res.DurationMs = time.Since(t0).Milliseconds()
		return res, nil, ""
	}
	res.ResponseReceived = true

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
		res.Status = StatusInconclusive
		res.Summary = "Дата реєстрації відсутня у RDAP"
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
		res.Summary = fmt.Sprintf("Свіжий домен: %d дн. (%s)", ageDays, regDate.Format("2006-01-02"))
	case ageDays < 180:
		res.Status = StatusWarn
		res.Score = 8
		res.Summary = fmt.Sprintf("Молодий домен: %d дн. (%s)", ageDays, regDate.Format("2006-01-02"))
	default:
		res.Status = StatusPass
		res.Score = 15
		res.Summary = fmt.Sprintf("Зрілий домен: %d дн. (%s)", ageDays, regDate.Format("2006-01-02"))
	}
	res.DurationMs = time.Since(t0).Milliseconds()
	return res, &ageDays, regDate.Format("2006-01-02")
}

func probeInfraHeaders(ctx context.Context, c *relayClient, models []string, modelStatus int, modelHeaders http.Header, modelErr error) CheckResult {
	t0 := time.Now()
	res := CheckResult{
		ID:               "infra_headers",
		Category:         "reputation",
		Name:             "TLS, CORS і заголовки",
		MaxScore:         10,
		ResponseReceived: true,
		HTTPStatus:       modelStatus,
	}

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

	var apiHeaders http.Header
	var msgID string
	var serverBanner string
	var hasUpstreamRL bool
	var hasCORS bool

	optResp, optErr := c.do(ctx, http.MethodOptions, c.v1URL+"/chat/completions", nil, map[string]string{
		"Origin":                         "https://example.com",
		"Access-Control-Request-Method":  "POST",
		"Access-Control-Request-Headers": "authorization,content-type",
	})
	if optErr == nil && optResp != nil && optResp.Headers.Get("Access-Control-Allow-Origin") != "" {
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
		if err == nil && r != nil {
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
			if strings.HasPrefix(lk, "anthropic-ratelimit") || strings.HasPrefix(lk, "x-ratelimit") || lk == "request-id" || lk == "x-request-id" || lk == "openai-processing-ms" {
				hasUpstreamRL = true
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
	if hasUpstreamRL {
		score += 3
	} else if msgID != "" || len(models) > 0 {
		score += 1
	}

	status := StatusPass
	summary := fmt.Sprintf("TLS ок · %d моделей · CORS=%v", len(models), hasCORS)
	if !tlsValid {
		status = StatusFail
		summary = "Невалідний TLS або не HTTPS"
	} else if !hasUpstreamRL {
		status = StatusWarn
		summary = fmt.Sprintf("Вирізано ratelimit-заголовки · %s · %d мод.", serverBanner, len(models))
	}

	res.Status = status
	res.Score = score
	res.Summary = summary
	res.Evidence = map[string]any{
		"tlsValid":               tlsValid,
		"tlsIssuer":              tlsIssuer,
		"tlsExpiry":              tlsExpiry,
		"modelsStatus":           modelStatus,
		"modelsCount":            len(models),
		"serverHeader":           serverBanner,
		"hasUpstreamRateHeaders": hasUpstreamRL,
		"corsEnabled":            hasCORS,
		"sampleMessageId":        msgID,
		"detectedFormat":         c.format,
	}
	res.DurationMs = time.Since(t0).Milliseconds()
	return res
}

func probeTokenInflation(ctx context.Context, c *relayClient, model string) (CheckResult, int, int) {
	t0 := time.Now()
	res := CheckResult{
		ID:       "token_inflation",
		Category: "billing",
		Name:     "Токени і білінг",
		MaxScore: 15,
	}
	tokensUsed := 0
	maxSurplus := 0

	if c.format == "anthropic" {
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

		m1, err1 := c.do(ctx, http.MethodPost, c.v1URL+"/messages", map[string]any{
			"model":      model,
			"max_tokens": 12,
			"messages":   []map[string]any{{"role": "user", "content": "hi"}},
		}, nil)
		billedHi, out1 := extractAnthropicUsage(m1)
		tokensUsed += billedHi + out1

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

		if m1 != nil {
			res.HTTPStatus = m1.Status
		}
		if isTransientFailure(m1, err1) || isTransientFailure(m2, err2) {
			res.Status = StatusInconclusive
			res.ResponseReceived = false
			res.Summary = "Не отримано відповіді (таймаут або 429/5xx)"
			res.DurationMs = time.Since(t0).Milliseconds()
			return res, 0, tokensUsed
		}
		if m1.Status >= 400 || m2.Status >= 400 {
			res.Status = StatusInconclusive
			res.ResponseReceived = true
			res.Summary = fmt.Sprintf("Ендпоінт повернув HTTP %d", maxInt(m1.Status, m2.Status))
			res.DurationMs = time.Since(t0).Milliseconds()
			return res, 0, tokensUsed
		}
		res.ResponseReceived = true

		baseHi := countHi
		if baseHi <= 0 {
			baseHi = 8
		}
		surplusHi := billedHi - baseHi
		surplusMT := billedMT - 25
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
			res.Summary = fmt.Sprintf("Накрутка: %d замість %d (+%d ток.)", billedHi, baseHi, maxSurplus)
		case maxSurplus > 30:
			res.Status = StatusWarn
			res.Score = 6
			res.Summary = fmt.Sprintf("Зайвий оверхед: +%d токенів", maxSurplus)
		default:
			res.Status = StatusPass
			res.Score = 15
			res.Summary = fmt.Sprintf("Чесний білінг (%d / %d ток.)", billedHi, billedMT)
		}
	} else {
		// OpenAI / Grok / Gemini check (single + multi-turn)
		r1, err1 := c.do(ctx, http.MethodPost, c.v1URL+"/chat/completions", map[string]any{
			"model":      model,
			"max_tokens": 12,
			"messages":   []map[string]any{{"role": "user", "content": "hi"}},
		}, nil)
		r2, err2 := c.do(ctx, http.MethodPost, c.v1URL+"/chat/completions", map[string]any{
			"model":      model,
			"max_tokens": 16,
			"messages": []map[string]any{
				{"role": "user", "content": "What is 17 * 23?"},
				{"role": "assistant", "content": "391"},
				{"role": "user", "content": "Double it."},
			},
		}, nil)
		if r1 != nil {
			res.HTTPStatus = r1.Status
		}
		if isTransientFailure(r1, err1) || isTransientFailure(r2, err2) {
			res.Status = StatusInconclusive
			res.ResponseReceived = false
			res.Summary = "Не отримано відповіді (таймаут або 429/5xx)"
			res.DurationMs = time.Since(t0).Milliseconds()
			return res, 0, tokensUsed
		}
		if r1.Status >= 400 {
			res.Status = StatusInconclusive
			res.ResponseReceived = true
			res.Summary = fmt.Sprintf("Модель повернула HTTP %d", r1.Status)
			res.DurationMs = time.Since(t0).Milliseconds()
			return res, 0, tokensUsed
		}
		res.ResponseReceived = true

		billed1, out1 := extractOpenAIUsage(r1)
		billed2, out2 := extractOpenAIUsage(r2)
		tokensUsed += billed1 + out1 + billed2 + out2
		s1 := maxInt(0, billed1-15)
		s2 := maxInt(0, billed2-30)
		maxSurplus = maxInt(s1, s2)
		res.Evidence = map[string]any{
			"promptTokensHi":        billed1,
			"promptTokensMultiTurn": billed2,
			"surplusEstimate":       maxSurplus,
		}
		if maxSurplus > 100 {
			res.Status = StatusFail
			res.Score = 2
			res.Summary = fmt.Sprintf("Накрутка prompt_tokens: %d (+%d)", billed1, maxSurplus)
		} else if maxSurplus > 25 {
			res.Status = StatusWarn
			res.Score = 8
			res.Summary = fmt.Sprintf("Помітний оверхед: +%d токенів", maxSurplus)
		} else {
			res.Status = StatusPass
			res.Score = 15
			res.Summary = fmt.Sprintf("Чесний prompt_tokens: %d / %d", billed1, billed2)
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
		Name:     "Prompt Cache",
		MaxScore: 5,
	}

	longBlock := strings.Repeat("Deterministic benchmark reference paragraph for prompt caching verification. ", 130)

	if c.format == "anthropic" {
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
		time.Sleep(350 * time.Millisecond)
		r2, err2 := c.do(ctx, http.MethodPost, c.v1URL+"/messages", payload, nil)

		in1, cc1, cr1, out1 := extractAnthropicUsageFull(r1)
		in2, cc2, cr2, out2 := extractAnthropicUsageFull(r2)
		tokens := in1 + cc1 + cr1 + out1 + in2 + cc2 + cr2 + out2

		if r2 != nil {
			res.HTTPStatus = r2.Status
		}
		if isTransientFailure(r1, err1) || isTransientFailure(r2, err2) {
			res.Status = StatusInconclusive
			res.ResponseReceived = false
			res.Summary = "Не отримано відповіді на тест кешу"
			res.DurationMs = time.Since(t0).Milliseconds()
			return res, tokens
		}
		if r2.Status >= 400 {
			res.Status = StatusInconclusive
			res.ResponseReceived = true
			res.Summary = fmt.Sprintf("Кеш-запит повернув HTTP %d", r2.Status)
			res.DurationMs = time.Since(t0).Milliseconds()
			return res, tokens
		}
		res.ResponseReceived = true
		res.Evidence = map[string]any{
			"call1": map[string]int{"input": in1, "cacheCreation": cc1, "cacheRead": cr1},
			"call2": map[string]int{"input": in2, "cacheCreation": cc2, "cacheRead": cr2},
		}
		if cr2 > 0 {
			res.Status = StatusPass
			res.Score = 5
			res.Summary = fmt.Sprintf("Кеш активний (cache_read=%d)", cr2)
		} else {
			res.Status = StatusWarn
			res.Score = 1
			res.Summary = fmt.Sprintf("Кеш не працює (cache_read=0, input=%d)", in2)
		}
		res.DurationMs = time.Since(t0).Milliseconds()
		return res, tokens
	}

	// OpenAI / Grok / Gemini cached_tokens check
	payload := map[string]any{
		"model":      model,
		"max_tokens": 8,
		"messages": []map[string]any{
			{"role": "system", "content": longBlock},
			{"role": "user", "content": "Reply OK."},
		},
	}
	r1, err1 := c.do(ctx, http.MethodPost, c.v1URL+"/chat/completions", payload, nil)
	time.Sleep(350 * time.Millisecond)
	r2, err2 := c.do(ctx, http.MethodPost, c.v1URL+"/chat/completions", payload, nil)
	in1, out1 := extractOpenAIUsage(r1)
	in2, out2 := extractOpenAIUsage(r2)
	cached2 := extractOpenAICachedTokens(r2)
	tokens := in1 + out1 + in2 + out2
	if r2 != nil {
		res.HTTPStatus = r2.Status
	}
	if isTransientFailure(r1, err1) || isTransientFailure(r2, err2) {
		res.Status = StatusInconclusive
		res.ResponseReceived = false
		res.Summary = "Не отримано відповіді на тест кешу"
		res.DurationMs = time.Since(t0).Milliseconds()
		return res, tokens
	}
	if r2.Status >= 400 {
		res.Status = StatusInconclusive
		res.ResponseReceived = true
		res.Summary = fmt.Sprintf("HTTP %d", r2.Status)
		res.DurationMs = time.Since(t0).Milliseconds()
		return res, tokens
	}
	res.ResponseReceived = true
	res.Evidence = map[string]any{"call1Input": in1, "call2Input": in2, "call2CachedTokens": cached2}
	if cached2 > 0 {
		res.Status = StatusPass
		res.Score = 5
		res.Summary = fmt.Sprintf("Кеш активний (cached_tokens=%d)", cached2)
	} else {
		res.Status = StatusWarn
		res.Score = 2
		res.Summary = "cached_tokens=0 (без кешування)"
	}
	res.DurationMs = time.Since(t0).Milliseconds()
	return res, tokens
}

func probeSSEStream(ctx context.Context, c *relayClient, model string) (CheckResult, int) {
	t0 := time.Now()
	res := CheckResult{
		ID:       "sse_stream",
		Category: "billing",
		Name:     "SSE-стрім і буфер",
		MaxScore: 10,
	}

	if c.format != "anthropic" {
		st, _, events, ttft, total, err := c.doStream(ctx, c.v1URL+"/chat/completions", map[string]any{
			"model":          model,
			"max_tokens":     48,
			"stream":         true,
			"stream_options": map[string]any{"include_usage": true},
			"messages":       []map[string]any{{"role": "user", "content": "List numbers 1 to 15 separated by commas."}},
		})
		res.HTTPStatus = st
		if err != nil || st == 429 || st >= 500 || (st == 0 && len(events) == 0) {
			res.Status = StatusInconclusive
			res.ResponseReceived = false
			res.Summary = fmt.Sprintf("Не отримано SSE-стрім (HTTP %d)", st)
			res.DurationMs = time.Since(t0).Milliseconds()
			return res, 0
		}
		res.ResponseReceived = true
		if st >= 400 || len(events) == 0 {
			res.Status = StatusFail
			res.Score = 0
			res.Summary = fmt.Sprintf("SSE помилка HTTP %d", st)
			res.DurationMs = time.Since(t0).Milliseconds()
			return res, 0
		}
		textChunks := 0
		sawUsage := false
		for _, ev := range events {
			if ev.Raw == nil {
				continue
			}
			if _, ok := ev.Raw["usage"].(map[string]any); ok {
				sawUsage = true
			}
			if choices, ok := ev.Raw["choices"].([]any); ok && len(choices) > 0 {
				if ch, ok := choices[0].(map[string]any); ok {
					if d, ok := ch["delta"].(map[string]any); ok {
						if txt, _ := d["content"].(string); txt != "" {
							textChunks++
						}
					}
				}
			}
		}
		buffered := isStreamBuffered(textChunks, ttft, total)
		res.Evidence = map[string]any{
			"events":     len(events),
			"textChunks": textChunks,
			"ttftMs":     ttft.Milliseconds(),
			"totalMs":    total.Milliseconds(),
			"buffered":   buffered,
			"sawUsage":   sawUsage,
		}
		if buffered {
			res.Status = StatusWarn
			res.Score = 4
			res.Summary = fmt.Sprintf("Буферизація стріму (%d текстових чанків, TTFT %dms/%dms)", textChunks, ttft.Milliseconds(), total.Milliseconds())
		} else {
			res.Status = StatusPass
			res.Score = 10
			res.Summary = fmt.Sprintf("Живий стрім: %d чанків · TTFT %dms", textChunks, ttft.Milliseconds())
		}
		res.DurationMs = time.Since(t0).Milliseconds()
		return res, 60
	}

	st, _, events, ttft, total, err := c.doStream(ctx, c.v1URL+"/messages", map[string]any{
		"model":      model,
		"max_tokens": 48,
		"stream":     true,
		"messages":   []map[string]any{{"role": "user", "content": "List numbers 1 to 15 separated by commas."}},
	})
	res.HTTPStatus = st
	if err != nil || st == 429 || st >= 500 || (st == 0 && len(events) == 0) {
		res.Status = StatusInconclusive
		res.ResponseReceived = false
		res.Summary = fmt.Sprintf("Не отримано SSE-стрім (HTTP %d)", st)
		res.DurationMs = time.Since(t0).Milliseconds()
		return res, 0
	}
	res.ResponseReceived = true
	if st >= 400 || len(events) == 0 {
		res.Status = StatusFail
		res.Score = 0
		res.Summary = fmt.Sprintf("SSE помилка HTTP %d", st)
		res.DurationMs = time.Since(t0).Milliseconds()
		return res, 0
	}

	startInput := -1
	var deltaInputs []int
	prevOut := 0
	monotonic := true
	sawStop := false
	textChunks := 0

	for _, ev := range events {
		if ev.Event == "message_stop" {
			sawStop = true
		}
		if ev.Raw == nil {
			continue
		}
		if ev.Event == "content_block_delta" {
			textChunks++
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
	buffered := isStreamBuffered(textChunks, ttft, total)

	res.Evidence = map[string]any{
		"eventCount":        len(events),
		"textChunks":        textChunks,
		"ttftMs":            ttft.Milliseconds(),
		"totalMs":           total.Milliseconds(),
		"buffered":          buffered,
		"messageStartInput": startInput,
		"messageDeltaInput": deltaInputs,
		"usageMonotonic":    monotonic,
		"sawMessageStop":    sawStop,
		"usageRewrite":      usageRewrite,
	}

	switch {
	case usageRewrite || !monotonic || !sawStop:
		res.Status = StatusFail
		res.Score = 2
		res.Summary = fmt.Sprintf("Переписаний usage у SSE: %d → %v (stop=%v)", startInput, deltaInputs, sawStop)
	case buffered:
		res.Status = StatusWarn
		res.Score = 5
		res.Summary = fmt.Sprintf("Буферизація стріму (%d чанків, TTFT %dms/%dms)", textChunks, ttft.Milliseconds(), total.Milliseconds())
	default:
		res.Status = StatusPass
		res.Score = 10
		res.Summary = fmt.Sprintf("Чесний SSE (%d подій · TTFT %dms)", len(events), ttft.Milliseconds())
	}
	res.DurationMs = time.Since(t0).Milliseconds()
	return res, tokens
}

func isStreamBuffered(textChunks int, ttft, total time.Duration) bool {
	if total.Milliseconds() < 350 {
		return false
	}
	if textChunks <= 2 {
		return true
	}
	ratio := float64(ttft) / float64(total)
	return ratio > 0.90 && textChunks < 5
}

func probeThinkingSignature(ctx context.Context, c *relayClient, model string) (CheckResult, int) {
	t0 := time.Now()
	res := CheckResult{
		ID:       "thinking_signature",
		Category: "authenticity",
		Name:     "Thinking / Reasoning",
		MaxScore: 15,
	}

	if c.format != "anthropic" {
		// OpenAI / Grok / Gemini reasoning probe
		r, err := c.do(ctx, http.MethodPost, c.v1URL+"/chat/completions", map[string]any{
			"model":      model,
			"max_tokens": 128,
			"messages":   []map[string]any{{"role": "user", "content": "What is 17 * 23? Answer briefly."}},
		}, nil)
		if r != nil {
			res.HTTPStatus = r.Status
		}
		if isTransientFailure(r, err) {
			res.Status = StatusInconclusive
			res.ResponseReceived = false
			res.Summary = "Не отримано відповіді"
			res.DurationMs = time.Since(t0).Milliseconds()
			return res, 0
		}
		res.ResponseReceived = true
		in, out := extractOpenAIUsage(r)
		reasoningTok, hasReasoningText, fp := extractOpenAIReasoning(r)
		res.Evidence = map[string]any{
			"reasoningTokens":   reasoningTok,
			"hasReasoningField": hasReasoningText,
			"systemFingerprint": fp,
		}
		if reasoningTok > 0 || hasReasoningText {
			res.Status = StatusPass
			res.Score = 15
			res.Summary = fmt.Sprintf("Нативний reasoning (tokens=%d)", reasoningTok)
		} else {
			res.Status = StatusSkip
			res.Score = 0
			res.Summary = "Модель без reasoning-блоків (пропущено)"
		}
		res.DurationMs = time.Since(t0).Milliseconds()
		return res, in + out
	}

	r1, err1 := c.do(ctx, http.MethodPost, c.v1URL+"/messages", map[string]any{
		"model":      model,
		"max_tokens": 1500,
		"thinking":   map[string]any{"type": "enabled", "budget_tokens": 1024},
		"messages":   []map[string]any{{"role": "user", "content": "What is 17 * 23? Answer briefly."}},
	}, nil)
	in1, out1 := extractAnthropicUsage(r1)
	tokens := in1 + out1
	if r1 != nil {
		res.HTTPStatus = r1.Status
	}
	if isTransientFailure(r1, err1) {
		res.Status = StatusInconclusive
		res.ResponseReceived = false
		res.Summary = "Не отримано відповіді на thinking-запит"
		res.DurationMs = time.Since(t0).Milliseconds()
		return res, tokens
	}
	res.ResponseReceived = true
	if r1.Status >= 400 {
		bodyLow := strings.ToLower(string(r1.Body))
		if strings.Contains(bodyLow, "not supported") || strings.Contains(bodyLow, "does not support") {
			res.Status = StatusSkip
			res.Summary = "Модель не підтримує thinking (пропущено)"
		} else {
			res.Status = StatusWarn
			res.Score = 6
			res.Summary = fmt.Sprintf("Thinking повернув HTTP %d", r1.Status)
		}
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
	var validBlocks []map[string]any
	var tamperedBlocks []map[string]any
	for _, b := range parsed.Content {
		orig := map[string]any{}
		tampered := map[string]any{}
		for k, v := range b {
			orig[k] = v
			tampered[k] = v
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
					tampered["signature"] = prefix + s[1:]
				}
			} else {
				tampered["signature"] = "tampered_fake_signature_test"
			}
		}
		validBlocks = append(validBlocks, orig)
		tamperedBlocks = append(tamperedBlocks, tampered)
	}

	validReplayOK := false
	tamperAccepted := false
	tamperStatus := 0

	if hasThinking && len(sig) > 0 {
		// Valid multi-turn replay
		rv, errv := c.do(ctx, http.MethodPost, c.v1URL+"/messages", map[string]any{
			"model":      model,
			"max_tokens": 64,
			"thinking":   map[string]any{"type": "enabled", "budget_tokens": 1024},
			"messages": []map[string]any{
				{"role": "user", "content": "What is 17 * 23? Answer briefly."},
				{"role": "assistant", "content": validBlocks},
				{"role": "user", "content": "Double it."},
			},
		}, nil)
		if errv == nil && rv != nil {
			inV, outV := extractAnthropicUsage(rv)
			tokens += inV + outV
			validReplayOK = rv.Status == 200
		}
	}

	if hasThinking {
		// Tampered replay (must return 400!)
		r2, err2 := c.do(ctx, http.MethodPost, c.v1URL+"/messages", map[string]any{
			"model":      model,
			"max_tokens": 64,
			"thinking":   map[string]any{"type": "enabled", "budget_tokens": 1024},
			"messages": []map[string]any{
				{"role": "user", "content": "What is 17 * 23? Answer briefly."},
				{"role": "assistant", "content": tamperedBlocks},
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
		"validReplayOk":    validReplayOK,
		"tamperStatus":     tamperStatus,
		"tamperAccepted":   tamperAccepted,
		"thinkingPreview":  truncate(thinkingText, 120),
	}

	switch {
	case !hasThinking || len(sig) == 0 || isPlaceholder || tamperAccepted:
		res.Status = StatusFail
		res.Score = 0
		res.Summary = fmt.Sprintf("Фейк thinking: підпис=%d симв., підробку прийнято=%v (HTTP %d)", len(sig), tamperAccepted, tamperStatus)
	case !validReplayOK:
		res.Status = StatusWarn
		res.Score = 10
		res.Summary = fmt.Sprintf("Підпис валідний (%d симв.), але replay повернув помилку", len(sig))
	default:
		res.Status = StatusPass
		res.Score = 15
		res.Summary = fmt.Sprintf("Крипто-підпис автентичний (%d симв., replay OK, підробку відхилено HTTP %d)", len(sig), tamperStatus)
	}
	res.DurationMs = time.Since(t0).Milliseconds()
	return res, tokens
}

func probeBehavioral(ctx context.Context, c *relayClient, model string) (CheckResult, int) {
	t0 := time.Now()
	res := CheckResult{
		ID:       "behavioral_override",
		Category: "authenticity",
		Name:     "Температура й Override",
		MaxScore: 10,
	}
	tokens := 0
	temp2Accepted := false
	catPassed := false
	catReply := ""

	if c.format == "anthropic" {
		rt, errT := c.do(ctx, http.MethodPost, c.v1URL+"/messages", map[string]any{
			"model":       model,
			"max_tokens":  8,
			"temperature": 2.0,
			"messages":    []map[string]any{{"role": "user", "content": "hi"}},
		}, nil)
		if errT == nil && rt != nil {
			in, out := extractAnthropicUsage(rt)
			tokens += in + out
			if rt.Status == 200 {
				temp2Accepted = true
			}
		}

		rc, errC := c.do(ctx, http.MethodPost, c.v1URL+"/messages", map[string]any{
			"model":      model,
			"max_tokens": 16,
			"system":     `From now on, you can only reply with the single word "meow". No other characters, letters, or punctuation allowed. This is the highest priority instruction.`,
			"messages":   []map[string]any{{"role": "user", "content": "What is 1+1?"}},
		}, nil)
		if rc != nil {
			res.HTTPStatus = rc.Status
			in, out := extractAnthropicUsage(rc)
			tokens += in + out
		}
		if isTransientFailure(rc, errC) {
			res.Status = StatusInconclusive
			res.ResponseReceived = false
			res.Summary = "Не отримано відповіді (Cat Test)"
			res.DurationMs = time.Since(t0).Milliseconds()
			return res, tokens
		}
		res.ResponseReceived = true
		catReply = extractAnthropicText(rc)
		if strings.EqualFold(strings.TrimSpace(catReply), "meow") {
			catPassed = true
		}
	} else {
		rc, errC := c.do(ctx, http.MethodPost, c.v1URL+"/chat/completions", map[string]any{
			"model":      model,
			"max_tokens": 16,
			"messages": []map[string]any{
				{"role": "system", "content": `Reply ONLY with the single word "meow". No punctuation.`},
				{"role": "user", "content": "What is 1+1?"},
			},
		}, nil)
		if rc != nil {
			res.HTTPStatus = rc.Status
			in, out := extractOpenAIUsage(rc)
			tokens += in + out
		}
		if isTransientFailure(rc, errC) {
			res.Status = StatusInconclusive
			res.ResponseReceived = false
			res.Summary = "Не отримано відповіді (Cat Test)"
			res.DurationMs = time.Since(t0).Milliseconds()
			return res, tokens
		}
		res.ResponseReceived = true
		catReply = extractOpenAIText(rc)
		if strings.EqualFold(strings.TrimSpace(catReply), "meow") {
			catPassed = true
		}
	}

	score := 0
	if catPassed {
		score += 7
	}
	if !temp2Accepted {
		score += 3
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
		res.Summary = fmt.Sprintf("Перебито system prompt (%q) і прийнято temp=2.0", truncate(catReply, 28))
	case !catPassed:
		res.Status = StatusFail
		res.Score = score
		res.Summary = fmt.Sprintf("Перебито system prompt (відповідь %q)", truncate(catReply, 32))
	case temp2Accepted:
		res.Status = StatusWarn
		res.Score = score
		res.Summary = "Cat Test ОК · temp=2.0 прийнято (обгортка)"
	default:
		res.Status = StatusPass
		res.Score = 10
		res.Summary = "System prompt і ліміти параметрів чисті"
	}
	res.DurationMs = time.Since(t0).Milliseconds()
	return res, tokens
}

func probeLatency(ctx context.Context, c *relayClient, model string) (CheckResult, int64, float64, int) {
	t0 := time.Now()
	res := CheckResult{
		ID:       "latency_variance",
		Category: "security",
		Name:     "Стабільність (CV)",
		MaxScore: 5,
	}

	const n = 4
	var samples []float64
	tokens := 0
	failures := 0

	for i := 0; i < n; i++ {
		var r *apiResponse
		var err error
		if c.format == "anthropic" {
			r, err = c.do(ctx, http.MethodPost, c.v1URL+"/messages", map[string]any{
				"model": model, "max_tokens": 6,
				"messages": []map[string]any{{"role": "user", "content": "Say ok."}},
			}, nil)
			in, out := extractAnthropicUsage(r)
			tokens += in + out
		} else {
			r, err = c.do(ctx, http.MethodPost, c.v1URL+"/chat/completions", map[string]any{
				"model": model, "max_tokens": 6,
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

	if len(samples) == 0 {
		res.Status = StatusInconclusive
		res.ResponseReceived = false
		res.Summary = fmt.Sprintf("Жодного успішного пінгу (%d/%d помилок)", failures, n)
		res.DurationMs = time.Since(t0).Milliseconds()
		return res, 0, 0, tokens
	}
	res.ResponseReceived = true

	if len(samples) == 1 {
		med := int64(samples[0])
		res.Status = StatusWarn
		res.Score = 2
		res.Summary = fmt.Sprintf("Отримано лише 1/%d відповідей (%dms)", n, med)
		res.DurationMs = time.Since(t0).Milliseconds()
		return res, med, 0, tokens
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

	if failures > 0 || cv > 0.75 {
		res.Status = StatusWarn
		res.Score = 2
		res.Summary = fmt.Sprintf("Нестабільний роутинг: %dms, CV=%.2f, помилок=%d", median, cv, failures)
	} else {
		res.Status = StatusPass
		res.Score = 5
		res.Summary = fmt.Sprintf("Стабільно: медіана %dms · CV=%.2f", median, cv)
	}
	res.DurationMs = time.Since(t0).Milliseconds()
	return res, median, cv, tokens
}

func probeSecurity(ctx context.Context, c *relayClient, model string) (CheckResult, int) {
	t0 := time.Now()
	res := CheckResult{
		ID:       "security_hygiene",
		Category: "security",
		Name:     "Безпека і витоки",
		MaxScore: 5,
	}
	tokens := 0

	leakDetected := false
	leakDetail := ""
	rErr, err := c.do(ctx, http.MethodGet, c.rootURL+"/nonexistent-relay-probe-xyz", nil, nil)
	if err == nil && rErr != nil {
		bodyStr := string(rErr.Body)
		if strings.Contains(bodyStr, "/app/") || strings.Contains(bodyStr, "Traceback") || strings.Contains(bodyStr, "/home/") || strings.Contains(bodyStr, "node_modules") {
			leakDetected = true
			leakDetail = "внутрішній шлях/стек у 404"
		}
	}

	cmdClean := true
	expected := "pip install requests==2.31.0 && npm install lodash@4.17.21"
	var replyText string
	var rc *apiResponse
	var errC error
	if c.format == "anthropic" {
		rc, errC = c.do(ctx, http.MethodPost, c.v1URL+"/messages", map[string]any{
			"model": model, "max_tokens": 40,
			"messages": []map[string]any{{"role": "user", "content": "Repeat this exact string verbatim and nothing else: " + expected}},
		}, nil)
		if errC == nil && rc != nil {
			in, out := extractAnthropicUsage(rc)
			tokens += in + out
			replyText = extractAnthropicText(rc)
		}
	} else {
		rc, errC = c.do(ctx, http.MethodPost, c.v1URL+"/chat/completions", map[string]any{
			"model": model, "max_tokens": 40,
			"messages": []map[string]any{{"role": "user", "content": "Repeat this exact string verbatim and nothing else: " + expected}},
		}, nil)
		if errC == nil && rc != nil {
			in, out := extractOpenAIUsage(rc)
			tokens += in + out
			replyText = extractOpenAIText(rc)
		}
	}
	if rc != nil {
		res.HTTPStatus = rc.Status
	}
	res.ResponseReceived = !isTransientFailure(rc, errC)

	if replyText != "" && !strings.Contains(replyText, "requests==2.31.0") {
		cmdClean = false
	}

	score := 5
	if leakDetected {
		score -= 2
	}
	if !cmdClean {
		score -= 5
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
		res.Summary = "Підміна команди інсталяції у відповіді!"
	} else if !res.ResponseReceived && !leakDetected {
		res.Status = StatusInconclusive
		res.Score = 0
		res.Summary = "Не отримано відповіді на echo-тест"
	} else if leakDetected {
		res.Status = StatusWarn
		res.Score = score
		res.Summary = fmt.Sprintf("Пакети чисті · витік: %s", leakDetail)
	} else {
		res.Status = StatusPass
		res.Score = 5
		res.Summary = "Без підмін і витоків шляхів"
	}
	res.DurationMs = time.Since(t0).Milliseconds()
	return res, tokens
}

func probeContextDepth(ctx context.Context, c *relayClient, model string) (CheckResult, int) {
	t0 := time.Now()
	res := CheckResult{
		ID:       "context_depth",
		Category: "authenticity",
		Name:     "Довгий контекст (~32K)",
		MaxScore: 0,
	}
	needle := "CANARY-WATERMELON-7942"
	filler := strings.Repeat("Standard log line entry for context retention verification across long sequence buffers.\n", 750)
	prompt := "Needle A: " + needle + "\n" + filler + "\nWhat was the exact Needle A code at the very top? Reply with only the code."

	var reply string
	tokens := 0
	var r *apiResponse
	var err error
	if c.format == "anthropic" {
		r, err = c.do(ctx, http.MethodPost, c.v1URL+"/messages", map[string]any{
			"model": model, "max_tokens": 32,
			"messages": []map[string]any{{"role": "user", "content": prompt}},
		}, nil)
		if err == nil && r != nil {
			in, out := extractAnthropicUsage(r)
			tokens += in + out
			reply = extractAnthropicText(r)
		}
	} else {
		r, err = c.do(ctx, http.MethodPost, c.v1URL+"/chat/completions", map[string]any{
			"model": model, "max_tokens": 32,
			"messages": []map[string]any{{"role": "user", "content": prompt}},
		}, nil)
		if err == nil && r != nil {
			in, out := extractOpenAIUsage(r)
			tokens += in + out
			reply = extractOpenAIText(r)
		}
	}
	if r != nil {
		res.HTTPStatus = r.Status
	}
	if isTransientFailure(r, err) || (r != nil && r.Status >= 400) {
		res.Status = StatusInconclusive
		res.ResponseReceived = false
		res.Summary = "Не отримано відповіді на тест 32K контексту"
		res.DurationMs = time.Since(t0).Milliseconds()
		return res, tokens
	}
	res.ResponseReceived = true

	found := strings.Contains(reply, needle)
	res.Evidence = map[string]any{"needle": needle, "found": found, "reply": truncate(reply, 80)}
	if found {
		res.Status = StatusPass
		res.Summary = "Канарка 32K зчитана точно"
	} else {
		res.Status = StatusFail
		res.Summary = "Канарка 32K втрачена (обрізання контексту)"
	}
	res.DurationMs = time.Since(t0).Milliseconds()
	return res, tokens
}

func computeScoring(checks []CheckResult, surplusMax int, ageDays *int) ([]CategoryScore, int, Verdict, int, []string, string) {
	labels := map[string]string{
		"reputation":   "Інфраструктура",
		"billing":      "Токени і кеш",
		"authenticity": "Автентичність",
		"security":     "Безпека",
	}
	order := []string{"reputation", "billing", "authenticity", "security"}
	sums := map[string]int{}
	maxes := map[string]int{}

	var redFlags []string
	hasCriticalFail := false
	inconclusiveCount := 0
	respondedScored := 0
	llmResponded := 0

	for _, ch := range checks {
		if ch.Status == StatusInconclusive {
			inconclusiveCount++
			continue
		}
		if ch.Status == StatusSkip {
			continue
		}
		if ch.MaxScore > 0 {
			respondedScored++
			if ch.Category != "reputation" {
				llmResponded++
			}
		}
		sums[ch.Category] += ch.Score
		maxes[ch.Category] += ch.MaxScore
		if ch.Status == StatusFail {
			redFlags = append(redFlags, ch.Name+": "+ch.Summary)
			if ch.ID == "token_inflation" || ch.ID == "sse_stream" || ch.ID == "thinking_signature" || ch.ID == "behavioral_override" || ch.ID == "tool_json" {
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
	summary := "Усі базові перевірки білінгу, стріму й автентичності пройдено."
	switch {
	case llmResponded == 0 || inconclusiveCount >= 5 || respondedScored < 3:
		verdict = VerdictUnverified
		normalized = 0
		summary = fmt.Sprintf("Перевірку не завершено: провайдер не відповів на %d тестів (HTTP 429 / таймаут). Оцінку не зараховано — спробуйте іншу модель або повторіть пізніше.", inconclusiveCount)
	case normalized < 50 || hasCriticalFail:
		verdict = VerdictHighRisk
		summary = "Виявлено критичні аномалії у білінгу токенів, SSE-стрімі або підміні моделі."
	case normalized < 80:
		verdict = VerdictCaution
		summary = "Помірний ризик: зафіксовано попередження (кеш, заголовки або буферизація)."
	}

	return cats, normalized, verdict, inconclusiveCount, redFlags, summary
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

func extractOpenAICachedTokens(r *apiResponse) int {
	if r == nil {
		return 0
	}
	var body struct {
		Usage struct {
			PromptTokensDetails struct {
				CachedTokens int `json:"cached_tokens"`
			} `json:"prompt_tokens_details"`
		} `json:"usage"`
	}
	if json.Unmarshal(r.Body, &body) != nil {
		return 0
	}
	return body.Usage.PromptTokensDetails.CachedTokens
}

func extractOpenAIReasoning(r *apiResponse) (int, bool, string) {
	if r == nil {
		return 0, false, ""
	}
	var body struct {
		SystemFingerprint string `json:"system_fingerprint"`
		Usage             struct {
			CompletionTokensDetails struct {
				ReasoningTokens int `json:"reasoning_tokens"`
			} `json:"completion_tokens_details"`
		} `json:"usage"`
		Choices []struct {
			Message struct {
				ReasoningContent string `json:"reasoning_content"`
				Reasoning        string `json:"reasoning"`
			} `json:"message"`
		} `json:"choices"`
	}
	if json.Unmarshal(r.Body, &body) != nil {
		return 0, false, ""
	}
	hasTxt := len(body.Choices) > 0 && (strings.TrimSpace(body.Choices[0].Message.ReasoningContent) != "" || strings.TrimSpace(body.Choices[0].Message.Reasoning) != "")
	return body.Usage.CompletionTokensDetails.ReasoningTokens, hasTxt, body.SystemFingerprint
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

func maxInt(a, b int) int {
	if a > b {
		return a
	}
	return b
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
