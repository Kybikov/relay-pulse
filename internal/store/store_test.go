package store

import (
	"path/filepath"
	"testing"
	"time"

	"llm-relay-checker/internal/audit"
)

func TestStoreSaveSearchAndAggregate(t *testing.T) {
	dbPath := filepath.Join(t.TempDir(), "db.json")
	st, err := New(dbPath)
	if err != nil {
		t.Fatal(err)
	}

	r1 := audit.AuditReport{
		ID:              "r1",
		Domain:          "fableaiapi.com",
		BaseURL:         "https://api.fableaiapi.com",
		Model:           "claude-sonnet-5-5",
		TrustScore:      25,
		Verdict:         audit.VerdictHighRisk,
		TokenSurplusMax: 1600,
		RedFlags:        []string{"Token inflation"},
		CreatedAt:       time.Now().UTC(),
	}
	r2 := audit.AuditReport{
		ID:         "r2",
		Domain:     "anthropic.com",
		BaseURL:    "https://api.anthropic.com",
		Model:      "claude-sonnet-5-5",
		TrustScore: 98,
		Verdict:    audit.VerdictTrusted,
		CreatedAt:  time.Now().UTC().Add(time.Second),
	}

	if err := st.Save(r1); err != nil {
		t.Fatal(err)
	}
	if err := st.Save(r2); err != nil {
		t.Fatal(err)
	}

	res := st.Search("fable", "", "recent")
	if res.Total != 1 || len(res.Providers) != 1 || res.Providers[0].Domain != "fableaiapi.com" {
		t.Fatalf("unexpected search result: %+v", res)
	}
	if len(res.Providers[0].ModelScores) != 1 || res.Providers[0].ModelScores[0].Model != "claude-sonnet-5-5" {
		t.Fatalf("expected per-model score summary, got %+v", res.Providers[0].ModelScores)
	}

	trusted := st.Search("", "TRUSTED", "score_desc")
	if trusted.Total != 1 || trusted.Reports[0].ID != "r2" {
		t.Fatalf("unexpected verdict filter result: %+v", trusted)
	}

	ok, err := st.Delete("r1")
	if err != nil || !ok {
		t.Fatalf("delete failed: ok=%v err=%v", ok, err)
	}
}
