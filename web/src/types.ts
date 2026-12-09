export type CheckStatus = 'pass' | 'warn' | 'fail' | 'skip' | 'inconclusive' | 'info'
export type Verdict =
  | 'TRUSTED'
  | 'CAUTION'
  | 'HIGH_RISK'
  | 'UNVERIFIED'
  | 'INVALID_KEY'
  | 'QUOTA_EXHAUSTED'

export interface ProtocolSupport {
  anthropic: boolean
  openai: boolean
  responses: boolean
  gemini: boolean
}

export interface CheckResult {
  id: string
  category: string
  name: string
  status: CheckStatus
  score: number
  maxScore: number
  responseReceived: boolean
  httpStatus?: number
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
  scored?: boolean
  authStatus?: string
  verdict: Verdict
  summary: string
  categoryScores: CategoryScore[]
  checks: CheckResult[]
  protocolSupport?: ProtocolSupport
  availableModels?: string[]
  availableModelsCount?: number
  domainAgeDays?: number
  domainCreatedAt?: string
  tokenSurplusMax: number
  medianLatencyMs: number
  latencyCv: number
  inconclusiveCount?: number
  redFlags: string[]
  estimatedTokensUsed: number
  createdAt: string
  durationMs: number
}

export interface ModelScoreSummary {
  model: string
  latestReportId: string
  latestScore: number
  avgScore: number
  latestVerdict: Verdict
  checkCount: number
  maxTokenSurplus: number
  medianLatencyMs: number
  inconclusiveCount: number
  lastCheckedAt: string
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
  protocolSupport?: ProtocolSupport
  availableModels?: string[]
  availableModelsCount?: number
  modelScores?: ModelScoreSummary[]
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
  type: 'start' | 'model_start' | 'check' | 'model_done' | 'done' | 'batch_done' | 'error'
  step: number
  total: number
  model?: string
  batchIndex?: number
  batchTotal?: number
  message: string
  check?: CheckResult
  report?: AuditReport
  reports?: AuditReport[]
  error?: string
}
