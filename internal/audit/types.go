package audit

import "time"

// CheckStatus represents the outcome of an individual probe.
type CheckStatus string

const (
	StatusPass         CheckStatus = "pass"
	StatusWarn         CheckStatus = "warn"
	StatusFail         CheckStatus = "fail"
	StatusSkip         CheckStatus = "skip"
	StatusInconclusive CheckStatus = "inconclusive"
	StatusInfo         CheckStatus = "info"
)

// Verdict represents the overall provider trust rating.
type Verdict string

const (
	VerdictTrusted        Verdict = "TRUSTED"
	VerdictCaution        Verdict = "CAUTION"
	VerdictHighRisk       Verdict = "HIGH_RISK"
	VerdictUnverified     Verdict = "UNVERIFIED"
	VerdictInvalidKey     Verdict = "INVALID_KEY"
	VerdictQuotaExhausted Verdict = "QUOTA_EXHAUSTED"
)

// IsScoredVerdict reports whether a verdict represents a completed, scored audit.
func IsScoredVerdict(v Verdict) bool {
	return v == VerdictTrusted || v == VerdictCaution || v == VerdictHighRisk
}

// ProtocolSupport records which LLM API endpoints a provider supports.
type ProtocolSupport struct {
	Anthropic bool `json:"anthropic"`
	OpenAI    bool `json:"openai"`
	Responses bool `json:"responses"`
	Gemini    bool `json:"gemini"`
}

// AuditRequest defines input parameters for a single-model or batch provider audit.
// The APIKey is used strictly in-memory for the active audit and never persisted.
type AuditRequest struct {
	BaseURL string   `json:"baseUrl"`
	APIKey  string   `json:"apiKey"`
	Model   string   `json:"model"`
	Models  []string `json:"models,omitempty"`
	Format  string   `json:"format"` // "auto" | "anthropic" | "openai" | "gemini"
	Mode    string   `json:"mode"`   // "quick" | "deep"
}

// CheckResult holds the result and evidence for a single diagnostic probe.
type CheckResult struct {
	ID               string         `json:"id"`
	Category         string         `json:"category"` // reputation | billing | authenticity | security
	Name             string         `json:"name"`
	Status           CheckStatus    `json:"status"`
	Score            int            `json:"score"`
	MaxScore         int            `json:"maxScore"`
	ResponseReceived bool           `json:"responseReceived"`
	HTTPStatus       int            `json:"httpStatus,omitempty"`
	Summary          string         `json:"summary"`
	Evidence         map[string]any `json:"evidence,omitempty"`
	DurationMs       int64          `json:"durationMs"`
}

// CategoryScore tracks points earned per audit category.
type CategoryScore struct {
	Category string `json:"category"`
	Label    string `json:"label"`
	Score    int    `json:"score"`
	MaxScore int    `json:"maxScore"`
}

// AuditReport is the persisted, secret-free audit report stored in the reputation database.
type AuditReport struct {
	ID                   string          `json:"id"`
	Domain               string          `json:"domain"`
	BaseURL              string          `json:"baseUrl"`
	Format               string          `json:"format"`
	Model                string          `json:"model"`
	Mode                 string          `json:"mode"`
	TrustScore           int             `json:"trustScore"`
	Scored               bool            `json:"scored"`
	AuthStatus           string          `json:"authStatus,omitempty"`
	Verdict              Verdict         `json:"verdict"`
	Summary              string          `json:"summary"`
	CategoryScores       []CategoryScore `json:"categoryScores"`
	Checks               []CheckResult   `json:"checks"`
	ProtocolSupport      ProtocolSupport `json:"protocolSupport"`
	AvailableModels      []string        `json:"availableModels,omitempty"`
	AvailableModelsCount int             `json:"availableModelsCount"`
	DomainAgeDays        *int            `json:"domainAgeDays,omitempty"`
	DomainCreatedAt      string          `json:"domainCreatedAt,omitempty"`
	TokenSurplusMax      int             `json:"tokenSurplusMax"`
	MedianLatencyMs      int64           `json:"medianLatencyMs"`
	LatencyCV            float64         `json:"latencyCv"`
	InconclusiveCount    int             `json:"inconclusiveCount"`
	RedFlags             []string        `json:"redFlags"`
	EstimatedTokensUsed  int             `json:"estimatedTokensUsed"`
	CreatedAt            time.Time       `json:"createdAt"`
	DurationMs           int64           `json:"durationMs"`
}

// ModelScoreSummary tracks reputation metrics for a single model on a provider.
type ModelScoreSummary struct {
	Model             string    `json:"model"`
	LatestReportID    string    `json:"latestReportId"`
	LatestScore       int       `json:"latestScore"`
	AvgScore          int       `json:"avgScore"`
	LatestVerdict     Verdict   `json:"latestVerdict"`
	CheckCount        int       `json:"checkCount"`
	MaxTokenSurplus   int       `json:"maxTokenSurplus"`
	MedianLatencyMs   int64     `json:"medianLatencyMs"`
	InconclusiveCount int       `json:"inconclusiveCount"`
	LastCheckedAt     time.Time `json:"lastCheckedAt"`
}

// ProviderSummary aggregates all stored audits for one provider domain.
type ProviderSummary struct {
	Domain               string              `json:"domain"`
	BaseURL              string              `json:"baseUrl"`
	LatestReportID       string              `json:"latestReportId"`
	LatestModel          string              `json:"latestModel"`
	LatestVerdict        Verdict             `json:"latestVerdict"`
	AvgTrustScore        int                 `json:"avgTrustScore"`
	LatestScore          int                 `json:"latestScore"`
	CheckCount           int                 `json:"checkCount"`
	DomainAgeDays        *int                `json:"domainAgeDays,omitempty"`
	MaxTokenSurplus      int                 `json:"maxTokenSurplus"`
	ProtocolSupport      ProtocolSupport     `json:"protocolSupport"`
	AvailableModels      []string            `json:"availableModels,omitempty"`
	AvailableModelsCount int                 `json:"availableModelsCount"`
	ModelScores          []ModelScoreSummary `json:"modelScores,omitempty"`
	TopRedFlags          []string            `json:"topRedFlags"`
	ModelsTested         []string            `json:"modelsTested"`
	LastCheckedAt        time.Time           `json:"lastCheckedAt"`
}

// ProgressEvent is emitted over SSE while a single or batch audit is running.
type ProgressEvent struct {
	Type       string        `json:"type"` // "start" | "model_start" | "check" | "model_done" | "done" | "batch_done" | "error"
	Step       int           `json:"step"`
	Total      int           `json:"total"`
	Model      string        `json:"model,omitempty"`
	BatchIndex int           `json:"batchIndex,omitempty"`
	BatchTotal int           `json:"batchTotal,omitempty"`
	Message    string        `json:"message"`
	Check      *CheckResult  `json:"check,omitempty"`
	Report     *AuditReport  `json:"report,omitempty"`
	Reports    []AuditReport `json:"reports,omitempty"`
	Error      string        `json:"error,omitempty"`
}
