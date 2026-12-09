export type CheckStatus = 'pass' | 'warn' | 'fail' | 'skip' | 'info'
export type Verdict = 'TRUSTED' | 'CAUTION' | 'HIGH_RISK'

export interface CheckResult {
  id: string
  category: string
  name: string
  status: CheckStatus
  score: number
  maxScore: number
  summary: string
  evidence?: Record<string, unknown>
  durationMs: number
}

export interface CategoryScore {
  category: string
  label: string
  score: number
  maxScore: number
}

export interface AuditReport {
  id: string
  domain: string
  baseUrl: string
  format: string
  model: string
  mode: string
  trustScore: number
  verdict: Verdict
  summary: string
  categoryScores: CategoryScore[]
  checks: CheckResult[]
  availableModels?: string[]
  domainAgeDays?: number
  domainCreatedAt?: string
  tokenSurplusMax: number
  medianLatencyMs: number
  latencyCv: number
  redFlags: string[]
  estimatedTokensUsed: number
  createdAt: string
  durationMs: number
}

export interface ProviderSummary {
  domain: string
  baseUrl: string
  latestReportId: string
  latestModel: string
  latestVerdict: Verdict
  avgTrustScore: number
  latestScore: number
  checkCount: number
  domainAgeDays?: number
  maxTokenSurplus: number
  topRedFlags?: string[]
  modelsTested?: string[]
  lastCheckedAt: string
}

export interface SearchResponse {
  providers: ProviderSummary[]
  reports: AuditReport[]
  total: number
}

export interface ProgressEvent {
  type: 'start' | 'check' | 'done' | 'error'
  step: number
  total: number
  message: string
  check?: CheckResult
  report?: AuditReport
  error?: string
}
