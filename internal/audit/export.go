package audit

import (
	"fmt"
	"strings"
)

// RenderMarkdown formats an AuditReport as a clean shareable Markdown document.
func RenderMarkdown(r AuditReport) string {
	var sb strings.Builder
	sb.WriteString(fmt.Sprintf("# LLM Relay Audit Report: %s\n\n", r.Domain))
	sb.WriteString(fmt.Sprintf("- **Verdict:** `%s` (**%d / 100**)\n", r.Verdict, r.TrustScore))
	sb.WriteString(fmt.Sprintf("- **Endpoint:** `%s` (%s)\n", r.BaseURL, r.Format))
	sb.WriteString(fmt.Sprintf("- **Model Tested:** `%s` (%s mode)\n", r.Model, r.Mode))
	if r.DomainAgeDays != nil {
		sb.WriteString(fmt.Sprintf("- **Domain Age:** %d days (registered %s)\n", *r.DomainAgeDays, r.DomainCreatedAt))
	}
	sb.WriteString(fmt.Sprintf("- **Max Input Surplus:** +%d tokens\n", r.TokenSurplusMax))
	sb.WriteString(fmt.Sprintf("- **Latency:** median %dms (CV %.2f)\n", r.MedianLatencyMs, r.LatencyCV))
	sb.WriteString(fmt.Sprintf("- **Checked At:** %s\n\n", r.CreatedAt.Format("2006-01-02 15:04:05 UTC")))
	sb.WriteString(fmt.Sprintf("## Summary\n%s\n\n", r.Summary))

	sb.WriteString("## Category Scores\n")
	for _, cs := range r.CategoryScores {
		sb.WriteString(fmt.Sprintf("- **%s:** %d / %d\n", cs.Label, cs.Score, cs.MaxScore))
	}
	sb.WriteString("\n## Probe Details\n")
	for _, ch := range r.Checks {
		sb.WriteString(fmt.Sprintf("### [%s] %s (%d/%d)\n", strings.ToUpper(string(ch.Status)), ch.Name, ch.Score, ch.MaxScore))
		sb.WriteString(ch.Summary + "\n\n")
	}
	return sb.String()
}
