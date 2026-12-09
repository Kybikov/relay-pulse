package store

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"

	"llm-relay-checker/internal/audit"
)

// Store manages persisted audit reports in an atomic local JSON file.
type Store struct {
	mu      sync.RWMutex
	path    string
	reports []audit.AuditReport
}

type dbPayload struct {
	Version int                 `json:"version"`
	Reports []audit.AuditReport `json:"reports"`
}

// New loads or initializes the reputation database at path.
func New(path string) (*Store, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return nil, err
	}
	s := &Store{path: path}
	if err := s.load(); err != nil {
		return nil, err
	}
	return s, nil
}

func (s *Store) load() error {
	raw, err := os.ReadFile(s.path)
	if errors.Is(err, os.ErrNotExist) {
		s.reports = []audit.AuditReport{}
		return nil
	}
	if err != nil {
		return err
	}
	if len(raw) == 0 {
		s.reports = []audit.AuditReport{}
		return nil
	}
	var payload dbPayload
	if err := json.Unmarshal(raw, &payload); err != nil {
		return err
	}
	s.reports = payload.Reports
	return nil
}

func (s *Store) saveLocked() error {
	payload := dbPayload{Version: 1, Reports: s.reports}
	data, err := json.MarshalIndent(payload, "", "  ")
	if err != nil {
		return err
	}
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, s.path)
}

// Save appends a new audit report (keeping newest first) and flushes to disk.
func (s *Store) Save(report audit.AuditReport) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.reports = append([]audit.AuditReport{report}, s.reports...)
	return s.saveLocked()
}

// Get returns a single report by ID.
func (s *Store) Get(id string) (audit.AuditReport, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	for _, r := range s.reports {
		if r.ID == id {
			return r, true
		}
	}
	return audit.AuditReport{}, false
}

// Delete removes a report by ID.
func (s *Store) Delete(id string) (bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	idx := -1
	for i, r := range s.reports {
		if r.ID == id {
			idx = i
			break
		}
	}
	if idx == -1 {
		return false, nil
	}
	s.reports = append(s.reports[:idx], s.reports[idx+1:]...)
	return true, s.saveLocked()
}

// SearchResult bundles individual matching runs and aggregated per-provider summaries.
type SearchResult struct {
	Providers []audit.ProviderSummary `json:"providers"`
	Reports   []audit.AuditReport     `json:"reports"`
	Total     int                     `json:"total"`
}

// Search filters reports by query string, verdict, and sort order.
func (s *Store) Search(query, verdict, sortBy string) SearchResult {
	s.mu.RLock()
	defer s.mu.RUnlock()

	q := strings.ToLower(strings.TrimSpace(query))
	v := strings.ToUpper(strings.TrimSpace(verdict))

	var matched []audit.AuditReport
	for _, r := range s.reports {
		if v != "" && v != "ALL" && string(r.Verdict) != v {
			continue
		}
		if q != "" {
			hay := strings.ToLower(strings.Join([]string{
				r.Domain, r.BaseURL, r.Model, r.Summary, string(r.Verdict),
				strings.Join(r.RedFlags, " "),
				strings.Join(r.AvailableModels, " "),
			}, " "))
			if !strings.Contains(hay, q) {
				continue
			}
		}
		matched = append(matched, r)
	}

	// Build aggregated provider summaries from matched reports (grouped by base host/domain)
	byDomain := map[string]*audit.ProviderSummary{}
	scoreSums := map[string]int{}
	scoreCounts := map[string]int{}
	seenModels := map[string]map[string]bool{}
	seenFlags := map[string]map[string]bool{}
	perModel := map[string]map[string]*audit.ModelScoreSummary{}
	perModelSums := map[string]map[string]int{}
	perModelScoreCounts := map[string]map[string]int{}

	for _, r := range matched {
		key := strings.ToLower(r.Domain)
		if key == "" {
			key = strings.ToLower(r.BaseURL)
		}
		ps, exists := byDomain[key]
		if !exists {
			ps = &audit.ProviderSummary{
				Domain:               r.Domain,
				BaseURL:              r.BaseURL,
				LatestReportID:       r.ID,
				LatestModel:          r.Model,
				LatestVerdict:        r.Verdict,
				LatestScore:          r.TrustScore,
				DomainAgeDays:        r.DomainAgeDays,
				MaxTokenSurplus:      r.TokenSurplusMax,
				ProtocolSupport:      r.ProtocolSupport,
				AvailableModels:      r.AvailableModels,
				AvailableModelsCount: maxInt(r.AvailableModelsCount, len(r.AvailableModels)),
				LastCheckedAt:        r.CreatedAt,
			}
			if r.Format == "anthropic" {
				ps.ProtocolSupport.Anthropic = true
			} else if r.Format == "openai" {
				ps.ProtocolSupport.OpenAI = true
			} else if r.Format == "gemini" {
				ps.ProtocolSupport.Gemini = true
			}
			byDomain[key] = ps
			seenModels[key] = map[string]bool{}
			seenFlags[key] = map[string]bool{}
			perModel[key] = map[string]*audit.ModelScoreSummary{}
			perModelSums[key] = map[string]int{}
			perModelScoreCounts[key] = map[string]int{}
		}
		ps.CheckCount++
		isScored := audit.IsScoredVerdict(r.Verdict)
		if isScored {
			scoreSums[key] += r.TrustScore
			scoreCounts[key]++
		}
		if r.ProtocolSupport.Anthropic || r.Format == "anthropic" {
			ps.ProtocolSupport.Anthropic = true
		}
		if r.ProtocolSupport.OpenAI || r.Format == "openai" {
			ps.ProtocolSupport.OpenAI = true
		}
		if r.ProtocolSupport.Responses {
			ps.ProtocolSupport.Responses = true
		}
		if r.ProtocolSupport.Gemini || r.Format == "gemini" {
			ps.ProtocolSupport.Gemini = true
		}
		if len(r.AvailableModels) > len(ps.AvailableModels) {
			ps.AvailableModels = r.AvailableModels
			ps.AvailableModelsCount = maxInt(r.AvailableModelsCount, len(r.AvailableModels))
		}
		if r.CreatedAt.After(ps.LastCheckedAt) {
			ps.LastCheckedAt = r.CreatedAt
			ps.BaseURL = r.BaseURL
			if isScored || !audit.IsScoredVerdict(ps.LatestVerdict) {
				ps.LatestReportID = r.ID
				ps.LatestModel = r.Model
				ps.LatestVerdict = r.Verdict
				ps.LatestScore = r.TrustScore
			}
		}
		if r.TokenSurplusMax > ps.MaxTokenSurplus {
			ps.MaxTokenSurplus = r.TokenSurplusMax
		}
		if r.DomainAgeDays != nil && ps.DomainAgeDays == nil {
			ps.DomainAgeDays = r.DomainAgeDays
		}
		if r.Model != "" {
			if !seenModels[key][r.Model] {
				seenModels[key][r.Model] = true
				ps.ModelsTested = append(ps.ModelsTested, r.Model)
			}
			ms, ok := perModel[key][r.Model]
			if !ok {
				ms = &audit.ModelScoreSummary{
					Model:             r.Model,
					LatestReportID:    r.ID,
					LatestScore:       r.TrustScore,
					LatestVerdict:     r.Verdict,
					MaxTokenSurplus:   r.TokenSurplusMax,
					MedianLatencyMs:   r.MedianLatencyMs,
					InconclusiveCount: r.InconclusiveCount,
					LastCheckedAt:     r.CreatedAt,
				}
				perModel[key][r.Model] = ms
			}
			ms.CheckCount++
			if isScored {
				perModelSums[key][r.Model] += r.TrustScore
				perModelScoreCounts[key][r.Model]++
			}
			if r.TokenSurplusMax > ms.MaxTokenSurplus {
				ms.MaxTokenSurplus = r.TokenSurplusMax
			}
			if r.CreatedAt.After(ms.LastCheckedAt) {
				ms.LastCheckedAt = r.CreatedAt
				if isScored || !audit.IsScoredVerdict(ms.LatestVerdict) {
					ms.LatestReportID = r.ID
					ms.LatestScore = r.TrustScore
					ms.LatestVerdict = r.Verdict
					ms.MedianLatencyMs = r.MedianLatencyMs
					ms.InconclusiveCount = r.InconclusiveCount
				}
			}
		}
		for _, fl := range r.RedFlags {
			if !seenFlags[key][fl] && len(ps.TopRedFlags) < 4 {
				seenFlags[key][fl] = true
				ps.TopRedFlags = append(ps.TopRedFlags, fl)
			}
		}
	}

	providers := make([]audit.ProviderSummary, 0, len(byDomain))
	for k, ps := range byDomain {
		if scoreCounts[k] > 0 {
			ps.AvgTrustScore = scoreSums[k] / scoreCounts[k]
		} else {
			ps.AvgTrustScore = 0
		}
		msList := make([]audit.ModelScoreSummary, 0, len(perModel[k]))
		for mName, ms := range perModel[k] {
			if perModelScoreCounts[k][mName] > 0 {
				ms.AvgScore = perModelSums[k][mName] / perModelScoreCounts[k][mName]
			} else {
				ms.AvgScore = 0
			}
			msList = append(msList, *ms)
		}
		sort.Slice(msList, func(i, j int) bool {
			return msList[i].LastCheckedAt.After(msList[j].LastCheckedAt)
		})
		ps.ModelScores = msList
		providers = append(providers, *ps)
	}

	switch sortBy {
	case "score_desc":
		sort.Slice(providers, func(i, j int) bool { return providers[i].AvgTrustScore > providers[j].AvgTrustScore })
		sort.Slice(matched, func(i, j int) bool { return matched[i].TrustScore > matched[j].TrustScore })
	case "score_asc":
		sort.Slice(providers, func(i, j int) bool { return providers[i].AvgTrustScore < providers[j].AvgTrustScore })
		sort.Slice(matched, func(i, j int) bool { return matched[i].TrustScore < matched[j].TrustScore })
	default: // "recent"
		sort.Slice(providers, func(i, j int) bool { return providers[i].LastCheckedAt.After(providers[j].LastCheckedAt) })
		sort.Slice(matched, func(i, j int) bool { return matched[i].CreatedAt.After(matched[j].CreatedAt) })
	}

	return SearchResult{
		Providers: providers,
		Reports:   matched,
		Total:     len(matched),
	}
}

func maxInt(a, b int) int {
	if a > b {
		return a
	}
	return b
}
