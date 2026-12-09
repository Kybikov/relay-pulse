package audit

import "time"

// CheckStatus represents the outcome of an individual probe.
type CheckStatus string

const (
	StatusPass CheckStatus = "pass"
	StatusWarn CheckStatus = "warn"
	StatusFail CheckStatus = "fail"
	StatusSkip CheckStatus = "skip"
	StatusInfo CheckStatus = "info"
)

// Verdict represents the overall provider trust rating.
type Verdict string

const (
	VerdictTrusted  Verdict = "TRUSTED"
	VerdictCaution  Verdict = "CAUTION"
	VerdictHighRisk Verdict = "HIGH_RISK"
)

// AuditRequest defines input parameters for a provider audit.
// The APIKey is used strictly in-memory for the active audit and never persisted.
type AuditRequest struct {
	BaseURL string `json:"baseUrl"`
	APIKey  string `json:"apiKey"`
	Model   string `json:"model"`
	Format  string `json:"format"` // "auto" | "anthropic" | "openai"
	Mode    string `json:"mode"`   // "quick" | "deep"
}

// CheckResult holds the result and evidence for a single diagnostic probe.
type CheckResult struct {
	ID         string         `json:"id"`
	Category   string         `json:"category"` // reputation | billing | authenticity | security
	Name       string         `json:"name"`
	Status     CheckStatus    `json:"status"`
	Score      int            `json:"score"`
	MaxScore   int            `json:"maxScore"`
	Summary    string         `json:"summary"`
	Evidence   map[string]any `json:"evidence,omitempty"`
	DurationMs int64          `json:"durationMs"`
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
	ID                  string          `json:"id"`
	Domain              string          `json:"domain"`
	BaseURL             string          `json:"baseUrl"`
	Format              string          `json:"format"`
	Model               string          `json:"model"`
	Mode                string          `json:"mode"`
	TrustScore          int             `json:"trustScore"`
	Verdict             Verdict         `json:"verdict"`
	Summary             string          `json:"summary"`
	CategoryScores      []CategoryScore `json:"categoryScores"`
	Checks              []CheckResult   `json:"checks"`
	AvailableModels     []string        `json:"availableModels,omitempty"`
	DomainAgeDays       *int            `json:"domainAgeDays,omitempty"`
	DomainCreatedAt     string          `json:"domainCreatedAt,omitempty"`
	TokenSurplusMax     int             `json:"tokenSurplusMax"`
	MedianLatencyMs     int64           `json:"medianLatencyMs"`
	LatencyCV           float64         `json:"latencyCv"`
	RedFlags            []string        `json:"redFlags"`
	EstimatedTokensUsed int             `json:"estimatedTokensUsed"`
	CreatedAt           time.Time       `json:"createdAt"`
	DurationMs          int64           `json:"durationMs"`
}

// ProviderSummary aggregates all stored audits for one provider domain.
type ProviderSummary struct {
	Domain          string    `json:"domain"`
	BaseURL         string    `json:"baseUrl"`
	LatestReportID  string    `json:"latestReportId"`
	LatestModel     string    `json:"latestModel"`
	LatestVerdict   Verdict   `json:"latestVerdict"`
	AvgTrustScore   int       `json:"avgTrustScore"`
	LatestScore     int       `json:"latestScore"`
	CheckCount      int       `json:"checkCount"`
	DomainAgeDays   *int      `json:"domainAgeDays,omitempty"`
	MaxTokenSurplus int       `json:"maxTokenSurplus"`
	TopRedFlags     []string  `json:"topRedFlags"`
	ModelsTested    []string  `json:"modelsTested"`
	LastCheckedAt   time.Time `json:"lastCheckedAt"`
}

// ProgressEvent is emitted over SSE while an audit is running.
type ProgressEvent struct {
	Type    string       `json:"type"` // "start" | "check" | "done" | "error"
	Step    int          `json:"step"`
	Total   int          `json:"total"`
	Message string       `json:"message"`
	Check   *CheckResult `json:"check,omitempty"`
	Report  *AuditReport `json:"report,omitempty"`
	Error   string       `json:"error,omitempty"`
}
