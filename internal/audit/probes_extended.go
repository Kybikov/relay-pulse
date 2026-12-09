package audit

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"
)

func pickModelByHint(models []string, hints []string, fallback string) string {
	for _, h := range hints {
		for _, m := range models {
			if strings.Contains(strings.ToLower(m), h) {
				return m
			}
		}
	}
	return fallback
}

func isTransientFailure(r *apiResponse, err error) bool {
	if err != nil || r == nil {
		return true
	}
	return r.Status == 408 || r.Status == 425 || r.Status == 429 || r.Status >= 500
}

// probeProtocolMatrix checks which LLM API protocols the endpoint supports.
func probeProtocolMatrix(ctx context.Context, c *relayClient, activeModel string, models []string) (CheckResult, ProtocolSupport, int) {
	t0 := time.Now()
	res := CheckResult{
		ID:               "protocol_matrix",
		Category:         "reputation",
		Name:             "Матриця протоколів",
		MaxScore:         5,
		ResponseReceived: true,
	}

	var sup ProtocolSupport
	tokens := 0
	statuses := map[string]int{}

	// 1) Anthropic /v1/messages
	anthModel := pickModelByHint(models, []string{"claude"}, activeModel)
	if r, err := c.do(ctx, http.MethodPost, c.v1URL+"/messages", map[string]any{
		"model":      anthModel,
		"max_tokens": 4,
		"messages":   []map[string]any{{"role": "user", "content": "ok"}},
	}, nil); err == nil && r != nil {
		statuses["anthropic"] = r.Status
		in, out := extractAnthropicUsage(r)
		tokens += in + out
		if r.Status < 400 && strings.Contains(string(r.Body), `"content"`) {
			sup.Anthropic = true
		}
	}

	// 2) OpenAI /v1/chat/completions
	oaiModel := pickModelByHint(models, []string{"gpt", "grok", "o3", "o4", "claude"}, activeModel)
	if r, err := c.do(ctx, http.MethodPost, c.v1URL+"/chat/completions", map[string]any{
		"model":      oaiModel,
		"max_tokens": 4,
		"messages":   []map[string]any{{"role": "user", "content": "ok"}},
	}, nil); err == nil && r != nil {
		statuses["openai"] = r.Status
		in, out := extractOpenAIUsage(r)
		tokens += in + out
		if r.Status < 400 && strings.Contains(string(r.Body), `"choices"`) {
			sup.OpenAI = true
		}
	}

	// 3) OpenAI Responses /v1/responses
	if r, err := c.do(ctx, http.MethodPost, c.v1URL+"/responses", map[string]any{
		"model": oaiModel,
		"input": "ok",
	}, nil); err == nil && r != nil {
		statuses["responses"] = r.Status
		if r.Status < 400 && (strings.Contains(string(r.Body), `"output"`) || strings.Contains(string(r.Body), `"resp_"`)) {
			sup.Responses = true
		}
	}

	// 4) Gemini Native /v1beta/models
	if r, err := c.do(ctx, http.MethodGet, c.rootURL+"/v1beta/models", nil, map[string]string{
		"x-goog-api-key": c.apiKey,
	}); err == nil && r != nil {
		isJSON := json.Valid(r.Body) && strings.Contains(string(r.Body), `"models"`)
		if r.Status < 400 && isJSON {
			statuses["gemini"] = r.Status
			sup.Gemini = true
		} else if r.Status == 200 && !isJSON {
			// HTML SPA fallback returning 200 is not a Gemini API
			statuses["gemini"] = 404
		} else {
			statuses["gemini"] = r.Status
		}
	}

	supported := make([]string, 0, 4)
	if sup.Anthropic {
		supported = append(supported, "Anthropic")
	}
	if sup.OpenAI {
		supported = append(supported, "OpenAI")
	}
	if sup.Responses {
		supported = append(supported, "Responses")
	}
	if sup.Gemini {
		supported = append(supported, "Gemini")
	}

	res.Evidence = map[string]any{
		"supported": sup,
		"statuses":  statuses,
	}

	if len(statuses) == 0 {
		res.Status = StatusInconclusive
		res.ResponseReceived = false
		res.Score = 0
		res.Summary = "Не отримано відповіді від жодного API-протоколу"
	} else if len(supported) == 0 {
		res.Status = StatusWarn
		res.Score = 1
		res.Summary = fmt.Sprintf("Протоколи не підтверджено (HTTP %v)", statuses)
	} else {
		res.Status = StatusPass
		res.Score = 5
		res.Summary = strings.Join(supported, " · ")
	}
	res.DurationMs = time.Since(t0).Milliseconds()
	return res, sup, tokens
}

// probeToolAndJSON verifies native tool calling IDs and structured JSON arguments.
func probeToolAndJSON(ctx context.Context, c *relayClient, model string) (CheckResult, int) {
	t0 := time.Now()
	res := CheckResult{
		ID:       "tool_json",
		Category: "authenticity",
		Name:     "Tool Calling & JSON",
		MaxScore: 10,
	}
	tokens := 0

	if c.format == "anthropic" {
		r, err := c.do(ctx, http.MethodPost, c.v1URL+"/messages", map[string]any{
			"model":      model,
			"max_tokens": 180,
			"tools": []map[string]any{
				{
					"name":        "get_weather",
					"description": "Return weather for a city",
					"input_schema": map[string]any{
						"type": "object",
						"properties": map[string]any{
							"city": map[string]any{"type": "string"},
						},
						"required": []string{"city"},
					},
				},
			},
			"tool_choice": map[string]any{"type": "tool", "name": "get_weather"},
			"messages":    []map[string]any{{"role": "user", "content": "Check weather in Berlin."}},
		}, nil)
		if r != nil {
			res.HTTPStatus = r.Status
			in, out := extractAnthropicUsage(r)
			tokens += in + out
		}
		if isTransientFailure(r, err) {
			res.Status = StatusInconclusive
			res.ResponseReceived = false
			res.Summary = "Не отримано відповіді (таймаут або 429/5xx)"
			res.DurationMs = time.Since(t0).Milliseconds()
			return res, tokens
		}
		res.ResponseReceived = true
		if r.Status >= 400 {
			res.Status = StatusWarn
			res.Score = 3
			res.Summary = fmt.Sprintf("Tool-запит відхилено (HTTP %d)", r.Status)
			res.DurationMs = time.Since(t0).Milliseconds()
			return res, tokens
		}

		var body struct {
			Content []struct {
				Type  string         `json:"type"`
				ID    string         `json:"id"`
				Name  string         `json:"name"`
				Input map[string]any `json:"input"`
			} `json:"content"`
		}
		_ = json.Unmarshal(r.Body, &body)
		hasTool := false
		nativeID := false
		validCity := false
		toolID := ""
		for _, b := range body.Content {
			if b.Type == "tool_use" && b.Name == "get_weather" {
				hasTool = true
				toolID = b.ID
				nativeID = strings.HasPrefix(b.ID, "toolu_")
				if city, ok := b.Input["city"].(string); ok && strings.TrimSpace(city) != "" {
					validCity = true
				}
			}
		}
		res.Evidence = map[string]any{"hasToolUse": hasTool, "toolId": toolID, "nativePrefix": nativeID, "validArgs": validCity}
		switch {
		case hasTool && nativeID && validCity:
			res.Status = StatusPass
			res.Score = 10
			res.Summary = fmt.Sprintf("Валідний tool_use (%s)", toolID)
		case hasTool && validCity:
			res.Status = StatusWarn
			res.Score = 6
			res.Summary = fmt.Sprintf("Tool спрацював, але нестандартний ID (%s)", toolID)
		default:
			res.Status = StatusFail
			res.Score = 0
			res.Summary = "Провайдер проігнорував або зламав tool_use"
		}
		res.DurationMs = time.Since(t0).Milliseconds()
		return res, tokens
	}

	// OpenAI / Grok / Gemini OpenAI-compat
	r, err := c.do(ctx, http.MethodPost, c.v1URL+"/chat/completions", map[string]any{
		"model":      model,
		"max_tokens": 180,
		"tools": []map[string]any{
			{
				"type": "function",
				"function": map[string]any{
					"name":        "get_weather",
					"description": "Return weather for a city",
					"parameters": map[string]any{
						"type": "object",
						"properties": map[string]any{
							"city": map[string]any{"type": "string"},
						},
						"required": []string{"city"},
					},
				},
			},
		},
		"messages": []map[string]any{{"role": "user", "content": "Call get_weather for Berlin."}},
	}, nil)
	if r != nil {
		res.HTTPStatus = r.Status
		in, out := extractOpenAIUsage(r)
		tokens += in + out
	}
	if isTransientFailure(r, err) {
		res.Status = StatusInconclusive
		res.ResponseReceived = false
		res.Summary = "Не отримано відповіді (таймаут або 429/5xx)"
		res.DurationMs = time.Since(t0).Milliseconds()
		return res, tokens
	}
	res.ResponseReceived = true
	if r.Status >= 400 {
		res.Status = StatusWarn
		res.Score = 3
		res.Summary = fmt.Sprintf("Tool-запит відхилено (HTTP %d)", r.Status)
		res.DurationMs = time.Since(t0).Milliseconds()
		return res, tokens
	}

	var body struct {
		Choices []struct {
			Message struct {
				ToolCalls []struct {
					ID       string `json:"id"`
					Function struct {
						Name      string `json:"name"`
						Arguments string `json:"arguments"`
					} `json:"function"`
				} `json:"tool_calls"`
			} `json:"message"`
		} `json:"choices"`
	}
	_ = json.Unmarshal(r.Body, &body)
	hasTool := false
	validJSON := false
	callID := ""
	if len(body.Choices) > 0 && len(body.Choices[0].Message.ToolCalls) > 0 {
		tc := body.Choices[0].Message.ToolCalls[0]
		if tc.Function.Name == "get_weather" {
			hasTool = true
			callID = tc.ID
			var args map[string]any
			if json.Unmarshal([]byte(tc.Function.Arguments), &args) == nil {
				if city, ok := args["city"].(string); ok && strings.TrimSpace(city) != "" {
					validJSON = true
				}
			}
		}
	}
	res.Evidence = map[string]any{"hasToolCall": hasTool, "callId": callID, "validJsonArgs": validJSON}
	if hasTool && validJSON {
		res.Status = StatusPass
		res.Score = 10
		res.Summary = fmt.Sprintf("Валідний tool_call (%s)", callID)
	} else if hasTool {
		res.Status = StatusWarn
		res.Score = 5
		res.Summary = "Tool викликано, але невалідний JSON аргументів"
	} else {
		res.Status = StatusFail
		res.Score = 0
		res.Summary = "Модель не повернула tool_calls"
	}
	res.DurationMs = time.Since(t0).Milliseconds()
	return res, tokens
}
