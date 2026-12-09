import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react'
import {
  Activity,
  Cpu,
  KeyRound,
  Loader2,
  Lock,
  Play,
  RefreshCw,
  Shield,
  Sparkles,
} from 'lucide-react'
import CipherReveal from '@/components/react-bits/cipher-reveal'
import SignalType from '@/components/react-bits/signal-type'

const CircuitFlash = lazy(() => import('@/components/react-bits/circuit-flash'))
import { Leaderboard } from '@/components/Leaderboard'
import { ReportDetail } from '@/components/ReportDetail'
import type {
  AuditReport,
  CheckResult,
  ProgressEvent,
  ProviderSummary,
  SearchResponse,
} from '@/types'

export function App() {
  const [baseUrl, setBaseUrl] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [model, setModel] = useState('')
  const [availableModels, setAvailableModels] = useState<string[]>([])
  const [format, setFormat] = useState<'auto' | 'anthropic' | 'openai'>('auto')
  const [mode, setMode] = useState<'quick' | 'deep'>('quick')

  const [loadingModels, setLoadingModels] = useState(false)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [progressMsg, setProgressMsg] = useState('')
  const [progressStep, setProgressStep] = useState(0)
  const [progressTotal, setProgressTotal] = useState(9)
  const [liveChecks, setLiveChecks] = useState<CheckResult[]>([])

  const [activeReport, setActiveReport] = useState<AuditReport | null>(null)
  const [providers, setProviders] = useState<ProviderSummary[]>([])
  const [reports, setReports] = useState<AuditReport[]>([])
  const [query, setQuery] = useState('')
  const [verdictFilter, setVerdictFilter] = useState('ALL')
  const [sortBy, setSortBy] = useState('recent')

  const loadLeaderboard = useCallback(async () => {
    try {
      const params = new URLSearchParams({ q: query, verdict: verdictFilter, sort: sortBy })
      const res = await fetch(`/api/providers?${params.toString()}`)
      if (!res.ok) return
      const data: SearchResponse = await res.json()
      setProviders(data.providers || [])
      setReports(data.reports || [])
    } catch {
      // ignore transient network errors
    }
  }, [query, verdictFilter, sortBy])

  useEffect(() => {
    loadLeaderboard()
  }, [loadLeaderboard])

  const handleFetchModels = async () => {
    if (!baseUrl.trim()) {
      setError('Вкажи Base URL провайдера перед завантаженням моделей.')
      return
    }
    setError(null)
    setLoadingModels(true)
    try {
      const res = await fetch('/api/probe/models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseUrl, apiKey, format }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Не вдалося отримати список моделей')
      const list: string[] = data.models || []
      setAvailableModels(list)
      if (list.length > 0 && !model) {
        const preferred = list.find((m) => m.includes('sonnet')) || list[0]
        setModel(preferred)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Помилка запиту моделей')
    } finally {
      setLoadingModels(false)
    }
  }

  const handleRunAudit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!baseUrl.trim() || !apiKey.trim()) {
      setError('Введи Base URL провайдера та API-ключ.')
      return
    }
    setError(null)
    setRunning(true)
    setLiveChecks([])
    setProgressStep(0)
    setProgressTotal(mode === 'deep' ? 10 : 9)
    setProgressMsg('Ініціалізація аудиту...')

    try {
      const res = await fetch('/api/audit/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseUrl, apiKey, model, format, mode }),
      })
      if (!res.ok || !res.body) {
        const text = await res.text()
        throw new Error(text || `HTTP ${res.status}`)
      }

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n\n')
        buffer = lines.pop() || ''

        for (const chunk of lines) {
          const dataLine = chunk
            .split('\n')
            .find((l) => l.startsWith('data:'))
          if (!dataLine) continue
          const payload: ProgressEvent = JSON.parse(dataLine.slice(5).trim())
          if (payload.type === 'error') {
            throw new Error(payload.error || payload.message)
          }
          setProgressStep(payload.step)
          setProgressTotal(payload.total)
          setProgressMsg(payload.message)
          if (payload.check) {
            setLiveChecks((prev) => [...prev, payload.check!])
          }
          if (payload.type === 'done' && payload.report) {
            setActiveReport(payload.report)
            await loadLeaderboard()
          }
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Помилка під час перевірки')
    } finally {
      setRunning(false)
    }
  }

  const handleSelectReport = async (id: string) => {
    try {
      const res = await fetch(`/api/providers/${id}`)
      if (!res.ok) return
      const rep: AuditReport = await res.json()
      setActiveReport(rep)
    } catch {
      // ignore
    }
  }

  const handleDeleteReport = async (id: string) => {
    try {
      const res = await fetch(`/api/providers/${id}`, { method: 'DELETE' })
      if (!res.ok) return
      if (activeReport?.id === id) setActiveReport(null)
      await loadLeaderboard()
    } catch {
      // ignore
    }
  }

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-[#06080d] text-zinc-100">
      {/* React Bits Pro WebGL Background (lazy-loaded) */}
      <div className="pointer-events-none fixed inset-0 z-0 opacity-45">
        <Suspense fallback={null}>
          <CircuitFlash
            colors={['#22d3ee', '#10b981']}
            backgroundColor="#06080d"
            shape="rect"
            cellSize={10}
            glow={0.45}
            speed={0.85}
            interactive={true}
          />
        </Suspense>
      </div>

      {/* Subtle radial vignette for high contrast */}
      <div className="pointer-events-none fixed inset-0 z-0 bg-[radial-gradient(ellipse_at_top,transparent_15%,#06080d_82%)]" />

      <main className="relative z-10 mx-auto max-w-6xl px-4 py-10 sm:px-6 space-y-8">
        {/* Hero */}
        <header className="space-y-4">
          <div className="inline-flex items-center gap-2 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-xs font-medium text-cyan-300">
            <Shield className="h-3.5 w-3.5" />
            WaterMelon Open Source · Go + React Bits Pro
          </div>

          <div className="space-y-2">
            <SignalType
              text="RELAY PULSE"
              as="h1"
              color="#f4f4f5"
              glowColor="#22d3ee"
              glow={0.85}
              className="text-4xl sm:text-5xl font-black tracking-tight"
            />
            <div className="text-base sm:text-lg text-zinc-300 max-w-3xl">
              <CipherReveal
                text="Автоматичний форензік-чекер LLM API: виявляє накрутку токенів, фейковий thinking, переписування SSE та збирає базу репутації провайдерів."
                as="p"
                color="#d4d4d8"
                scrambleColor="#22d3ee"
                duration={1100}
                trigger="mount"
              />
            </div>
          </div>
        </header>

        {/* Audit Form */}
        <section className="rounded-2xl border border-white/10 bg-zinc-950/80 p-6 backdrop-blur-xl shadow-2xl space-y-5">
          <form onSubmit={handleRunAudit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Base URL провайдера</label>
                <input
                  type="text"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder="https://api.fableaiapi.com або https://api.openai.com/v1"
                  className="w-full rounded-xl border border-white/15 bg-black/60 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-cyan-400/70 focus:outline-none font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <label className="flex items-center justify-between text-xs font-medium text-zinc-300">
                  <span>API-ключ</span>
                  <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400/90">
                    <Lock className="h-3 w-3" /> Не зберігається в БД
                  </span>
                </label>
                <div className="relative flex">
                  <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder="sk-ant-... або sk-..."
                    className="w-full rounded-xl border border-white/15 bg-black/60 pl-10 pr-20 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-cyan-400/70 focus:outline-none font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((s) => !s)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[11px] text-zinc-300 hover:bg-white/10 cursor-pointer"
                  >
                    {showKey ? 'Сховати' : 'Показати'}
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Модель (опційно)</label>
                <div className="flex gap-2">
                  {availableModels.length > 0 ? (
                    <select
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                      className="w-full rounded-xl border border-white/15 bg-black/60 px-3 py-2.5 text-sm text-white font-mono focus:border-cyan-400/70 focus:outline-none"
                    >
                      {availableModels.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={model}
                      onChange={(e) => setModel(e.target.value)}
                      placeholder="auto (напр. claude-sonnet-5-5)"
                      className="w-full rounded-xl border border-white/15 bg-black/60 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 font-mono focus:border-cyan-400/70 focus:outline-none"
                    />
                  )}
                  <button
                    type="button"
                    onClick={handleFetchModels}
                    disabled={loadingModels}
                    title="Завантажити моделі з /v1/models"
                    className="shrink-0 inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-white/10 disabled:opacity-50 transition cursor-pointer"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${loadingModels ? 'animate-spin' : ''}`} />
                    Моделі
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Протокол</label>
                <select
                  value={format}
                  onChange={(e) => setFormat(e.target.value as 'auto' | 'anthropic' | 'openai')}
                  className="w-full rounded-xl border border-white/15 bg-black/60 px-3 py-2.5 text-sm text-white focus:border-cyan-400/70 focus:outline-none"
                >
                  <option value="auto">Auto (визначити автоматично)</option>
                  <option value="anthropic">Anthropic (/v1/messages)</option>
                  <option value="openai">OpenAI (/v1/chat/completions)</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-zinc-300">Глибина аудиту</label>
                <select
                  value={mode}
                  onChange={(e) => setMode(e.target.value as 'quick' | 'deep')}
                  className="w-full rounded-xl border border-white/15 bg-black/60 px-3 py-2.5 text-sm text-white focus:border-cyan-400/70 focus:outline-none"
                >
                  <option value="quick">Quick (~1.5K токенів · 9 зондів)</option>
                  <option value="deep">Deep (~35K токенів · +тест контексту)</option>
                </select>
              </div>
            </div>

            {error && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
                {error}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
              <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-400">
                <span className="inline-flex items-center gap-1.5">
                  <Cpu className="h-3.5 w-3.5 text-cyan-400" />
                  RDAP вік домену · TLS/CORS · count_tokens vs billing · SSE · Thinking Signature · Cat Test
                </span>
              </div>

              <button
                type="submit"
                disabled={running}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 shadow-lg shadow-cyan-500/20 hover:brightness-110 disabled:opacity-60 transition cursor-pointer"
              >
                {running ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Перевіряю ({progressStep}/{progressTotal})...
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4 fill-current" />
                    Запустити аудит
                  </>
                )}
              </button>
            </div>
          </form>

          {/* Live progress */}
          {(running || liveChecks.length > 0) && running && (
            <div className="space-y-3 border-t border-white/10 pt-4">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-2 text-cyan-300 font-medium">
                  <Activity className="h-4 w-4 animate-pulse" />
                  {progressMsg}
                </span>
                <span className="font-mono text-zinc-400">
                  {progressStep} / {progressTotal}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full bg-gradient-to-r from-cyan-400 to-emerald-400 transition-all duration-300"
                  style={{ width: `${Math.round((progressStep / Math.max(1, progressTotal)) * 100)}%` }}
                />
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {liveChecks.map((ch) => (
                  <div
                    key={ch.id}
                    className="flex items-center justify-between rounded-lg border border-white/10 bg-black/40 px-3 py-2 text-xs"
                  >
                    <span className="truncate text-zinc-200">{ch.name}</span>
                    <span
                      className={`ml-2 font-mono uppercase text-[10px] ${
                        ch.status === 'pass'
                          ? 'text-emerald-400'
                          : ch.status === 'warn'
                            ? 'text-amber-400'
                            : 'text-rose-400'
                      }`}
                    >
                      {ch.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Active Detailed Report */}
        {activeReport && (
          <section className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-cyan-300">
              <Sparkles className="h-3.5 w-3.5" />
              Результат аудиту
            </div>
            <ReportDetail report={activeReport} onDelete={handleDeleteReport} />
          </section>
        )}

        {/* Reputation DB & Leaderboard */}
        <section>
          <Leaderboard
            providers={providers}
            reports={reports}
            query={query}
            verdictFilter={verdictFilter}
            sortBy={sortBy}
            onQueryChange={setQuery}
            onVerdictChange={setVerdictFilter}
            onSortChange={setSortBy}
            onSelectReport={handleSelectReport}
            selectedReportId={activeReport?.id}
          />
        </section>

        <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-6 text-xs text-zinc-500">
          <span>
            <strong className="text-zinc-300">RelayPulse</strong> by WaterMelon · MIT License
          </span>
          <span>
            API keys are processed in-memory only and never persisted to the reputation database.
          </span>
        </footer>
      </main>
    </div>
  )
}

export default App
