package audit

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestComputeScoringCapsOnCriticalFraud(t *testing.T) {
	age := 12
	checks := []CheckResult{
		{ID: "domain_rdap", Category: "reputation", Name: "Domain Age", Status: StatusFail, Score: 2, MaxScore: 15, Summary: "12 days old"},
		{ID: "infra_headers", Category: "reputation", Name: "TLS", Status: StatusPass, Score: 10, MaxScore: 10, Summary: "ok"},
		{ID: "token_inflation", Category: "billing", Name: "Tokens", Status: StatusFail, Score: 0, MaxScore: 15, Summary: "surplus +1600"},
		{ID: "sse_stream", Category: "billing", Name: "SSE", Status: StatusFail, Score: 2, MaxScore: 10, Summary: "rewrite"},
		{ID: "thinking_signature", Category: "authenticity", Name: "Thinking", Status: StatusFail, Score: 0, MaxScore: 15, Summary: "empty sig"},
		{ID: "behavioral_override", Category: "authenticity", Name: "Behavior", Status: StatusPass, Score: 15, MaxScore: 15, Summary: "ok"},
		{ID: "security_hygiene", Category: "security", Name: "Security", Status: StatusPass, Score: 10, MaxScore: 10, Summary: "ok"},
	}

	cats, score, verdict, _, flags, _ := computeScoring(checks, 1600, &age)
	if len(cats) != 4 {
		t.Fatalf("expected 4 categories, got %d", len(cats))
	}
	if score > 35 {
		t.Fatalf("expected score capped <= 35 for >500 surplus, got %d", score)
	}
	if verdict != VerdictHighRisk {
		t.Fatalf("expected HIGH_RISK verdict, got %s", verdict)
	}
	if len(flags) == 0 {
		t.Fatalf("expected red flags populated")
	}
}

func TestInconclusiveChecksExcludedFromPenalty(t *testing.T) {
	age := 300
	checks := []CheckResult{
		{ID: "domain_rdap", Category: "reputation", Status: StatusPass, Score: 15, MaxScore: 15, ResponseReceived: true},
		{ID: "infra_headers", Category: "reputation", Status: StatusPass, Score: 10, MaxScore: 10, ResponseReceived: true},
		{ID: "token_inflation", Category: "billing", Status: StatusPass, Score: 15, MaxScore: 15, ResponseReceived: true},
		{ID: "sse_stream", Category: "billing", Status: StatusInconclusive, Score: 0, MaxScore: 10, ResponseReceived: false},
		{ID: "thinking_signature", Category: "authenticity", Status: StatusInconclusive, Score: 0, MaxScore: 15, ResponseReceived: false},
	}
	_, score, verdict, incCount, _, _ := computeScoring(checks, 0, &age)
	if incCount != 2 {
		t.Fatalf("expected 2 inconclusive, got %d", incCount)
	}
	if score != 100 || verdict != VerdictTrusted {
		t.Fatalf("expected 100 TRUSTED when responded checks pass and rest are inconclusive, got %d %s", score, verdict)
	}
}

func TestProtocolMatrixAndToolProbe(t *testing.T) {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /v1/messages", func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		if body["tools"] != nil {
			_ = json.NewEncoder(w).Encode(map[string]any{
				"id": "msg_1",
				"content": []map[string]any{
					{"type": "tool_use", "id": "toolu_01abc", "name": "get_weather", "input": map[string]string{"city": "Berlin"}},
				},
			})
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"id":      "msg_1",
			"content": []map[string]string{{"type": "text", "text": "ok"}},
		})
	})
	mux.HandleFunc("POST /v1/chat/completions", func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"id":      "chatcmpl-1",
			"choices": []map[string]any{{"message": map[string]string{"content": "ok"}}},
		})
	})
	srv := httptest.NewServer(mux)
	defer srv.Close()

	c, err := newRelayClientWithOpts(srv.URL, "sk-test", "anthropic", true)
	if err != nil {
		t.Fatal(err)
	}
	rMat, sup, _ := probeProtocolMatrix(context.Background(), c, "claude-sonnet-5", []string{"claude-sonnet-5", "gpt-5"})
	if !sup.Anthropic || !sup.OpenAI || sup.Gemini || rMat.Status != StatusPass {
		t.Fatalf("unexpected protocol support: %+v status=%s", sup, rMat.Status)
	}
	rTool, _ := probeToolAndJSON(context.Background(), c, "claude-sonnet-5")
	if rTool.Status != StatusPass || !rTool.ResponseReceived {
		t.Fatalf("expected tool probe pass, got %s (%s)", rTool.Status, rTool.Summary)
	}
}

func TestRelayClientAnthropicProbes(t *testing.T) {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/models", func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]any{
			"data": []map[string]string{{"id": "claude-sonnet-5-5"}},
		})
	})
	mux.HandleFunc("POST /v1/messages/count_tokens", func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]int{"input_tokens": 1})
	})
	mux.HandleFunc("POST /v1/messages", func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		if body["stream"] == true {
			w.Header().Set("Content-Type", "text/event-stream")
			_, _ = w.Write([]byte("event: message_start\ndata: {\"type\":\"message_start\",\"message\":{\"usage\":{\"input_tokens\":0}}}\n\n"))
			_, _ = w.Write([]byte("event: message_delta\ndata: {\"type\":\"message_delta\",\"usage\":{\"input_tokens\":87,\"output_tokens\":5}}\n\n"))
			_, _ = w.Write([]byte("event: message_stop\ndata: {\"type\":\"message_stop\"}\n\n"))
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"id":      "msg_01abc",
			"content": []map[string]string{{"type": "text", "text": "2"}},
			"usage":   map[string]int{"input_tokens": 90, "output_tokens": 2},
		})
	})

	srv := httptest.NewServer(mux)
	defer srv.Close()

	c, err := newRelayClientWithOpts(srv.URL, "sk-test", "anthropic", true)
	if err != nil {
		t.Fatal(err)
	}
	rInf, surplus, _ := probeTokenInflation(context.Background(), c, "claude-sonnet-5-5")
	if rInf.Status != StatusWarn && rInf.Status != StatusFail {
		t.Fatalf("expected surplus warning/fail, got %s (surplus=%d)", rInf.Status, surplus)
	}
	rSSE, _ := probeSSEStream(context.Background(), c, "claude-sonnet-5-5")
	if rSSE.Status != StatusFail {
		t.Fatalf("expected SSE rewrite failure, got %s", rSSE.Status)
	}
}

func TestSSRFProtectionBlocksInternalTargets(t *testing.T) {
	blocked := []string{
		"http://127.0.0.1:8000",
		"http://localhost:8090",
		"http://10.0.0.1/v1",
		"http://100.78.193.30",
		"http://192.168.1.10",
		"http://169.254.169.254",
	}
	for _, u := range blocked {
		if _, err := newRelayClient(u, "sk-test", "auto"); err == nil {
			t.Fatalf("expected SSRF block for %s", u)
		}
	}
}

func TestPreflightInvalidKeyClassification(t *testing.T) {
	state, _ := classifyAuthError(401, []byte(`{"error":{"message":"Incorrect API key provided","type":"invalid_request_error","code":"invalid_api_key"}}`))
	if state != "invalid_key" {
		t.Fatalf("expected invalid_key, got %s", state)
	}
	state, _ = classifyAuthError(402, []byte(`{"error":{"message":"Insufficient balance"}}`))
	if state != "quota_exhausted" {
		t.Fatalf("expected quota_exhausted, got %s", state)
	}
	state, _ = classifyAuthError(429, []byte(`{"error":{"message":"Rate limit reached"}}`))
	if state != "rate_limited" {
		t.Fatalf("expected rate_limited, got %s", state)
	}
}

func TestAllInconclusiveReturnsUnverified(t *testing.T) {
	checks := []CheckResult{
		{ID: "domain_rdap", Category: "reputation", Status: StatusWarn, Score: 8, MaxScore: 15, ResponseReceived: true},
		{ID: "infra_headers", Category: "reputation", Status: StatusWarn, Score: 8, MaxScore: 10, ResponseReceived: true},
		{ID: "token_inflation", Category: "billing", Status: StatusInconclusive, MaxScore: 15},
		{ID: "prompt_cache", Category: "billing", Status: StatusInconclusive, MaxScore: 5},
		{ID: "sse_stream", Category: "billing", Status: StatusInconclusive, MaxScore: 10},
		{ID: "thinking_signature", Category: "authenticity", Status: StatusInconclusive, MaxScore: 15},
		{ID: "tool_json", Category: "authenticity", Status: StatusInconclusive, MaxScore: 10},
		{ID: "behavioral_override", Category: "authenticity", Status: StatusInconclusive, MaxScore: 10},
		{ID: "latency_variance", Category: "security", Status: StatusInconclusive, MaxScore: 5},
		{ID: "security_hygiene", Category: "security", Status: StatusInconclusive, MaxScore: 5},
	}
	_, score, verdict, inc, _, _ := computeScoring(checks, 0, nil)
	if verdict != VerdictUnverified {
		t.Fatalf("expected UNVERIFIED when all LLM checks are inconclusive, got %s", verdict)
	}
	if score != 0 {
		t.Fatalf("expected score 0 for UNVERIFIED, got %d", score)
	}
	if inc != 8 {
		t.Fatalf("expected 8 inconclusive checks, got %d", inc)
	}
}
