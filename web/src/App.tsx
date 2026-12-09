import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  Activity01Icon,
  Alert02Icon,
  CancelCircleIcon,
  CheckmarkCircle02Icon,
  Clock01Icon,
  Database02Icon,
  Globe02Icon,
  Key01Icon,
  Moon02Icon,
  PlayIcon,
  SecurityCheckIcon,
  Shield02Icon,
  Sun02Icon,
  ViewIcon,
  ViewOffIcon,
} from '@hugeicons/core-free-icons'
import SignalType from '@/components/react-bits/signal-type'
import Pipeline, { type PipelineNode } from '@/components/react-bits/pipeline'
import AnimatedList, { type AnimatedListHandle } from '@/components/react-bits/animated-list'
import { ModelPicker } from '@/components/rb/ModelPicker'
import { ReportView } from '@/components/rb/ReportView'
import { ReputationTable } from '@/components/rb/ReputationTable'
import { cx, rb, SPRING } from '@/components/rb/tokens'
import type {
  AuditReport,
  CheckResult,
  ProgressEvent,
  ProviderSummary,
  SearchResponse,
} from '@/types'

type NavTab = 'scanner' | 'database'
type ThemeMode = 'light' | 'dark'

function getInitialTheme(): ThemeMode {
  if (typeof document !== 'undefined') {
    return document.documentElement.classList.contains('dark') ? 'dark' : 'light'
  }
  return 'dark'
}

function applyThemeToDom(next: ThemeMode) {
  const root = document.documentElement
  root.classList.toggle('dark', next === 'dark')
  root.style.colorScheme = next
  try {
    localStorage.setItem('relaypulse-theme', next)
  } catch {
    // ignore storage errors
  }
}

export function App() {
  const reduceMotion = useReducedMotion()
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme)
  const [tab, setTab] = useState<NavTab>('scanner')

  const [baseUrl, setBaseUrl] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [model, setModel] = useState('')
  const [availableModels, setAvailableModels] = useState<string[]>([])
  const [fetchNote, setFetchNote] = useState<string | null>(null)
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

  const feedRef = useRef<AnimatedListHandle>(null)
  const lastAutoFetchedRef = useRef<string>('')

  const toggleThemeWithWave = () => {
    const next: ThemeMode = theme === 'dark' ? 'light' : 'dark'
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => { finished: Promise<void> }
    }

    if (!doc.startViewTransition || reduceMotion) {
      applyThemeToDom(next)
      setTheme(next)
      return
    }

    doc.startViewTransition(() => {
      flushSync(() => {
        applyThemeToDom(next)
        setTheme(next)
      })
    })
  }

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

  const fetchModels = useCallback(
    async (silent = false) => {
      const cleanUrl = baseUrl.trim()
      if (!cleanUrl) {
        if (!silent) setError('Вкажіть Base URL провайдера перед завантаженням моделей.')
        return
      }
      if (!silent) setError(null)
      setLoadingModels(true)
      setFetchNote(null)
      try {
        const res = await fetch('/api/probe/models', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ baseUrl: cleanUrl, apiKey, format }),
        })
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'Не вдалося отримати список моделей')
        const list: string[] = data.models || []
        setAvailableModels(list)
        setFetchNote(
          list.length > 0
            ? `Завантажено ${list.length} моделей з /v1/models`
            : 'Ендпоінт не повернув моделей — введіть назву вручну',
        )
        if (list.length > 0 && !model) {
          const preferred = list.find((m) => m.includes('sonnet')) || list[0]
          setModel(preferred)
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Помилка запиту моделей'
        setFetchNote(msg)
        if (!silent) setError(msg)
      } finally {
        setLoadingModels(false)
      }
    },
    [baseUrl, apiKey, format, model],
  )

  // Auto-fetch models once user enters a valid-looking URL and API key
  useEffect(() => {
    const cleanUrl = baseUrl.trim()
    const cleanKey = apiKey.trim()
    if (!cleanUrl.includes('.') || cleanKey.length < 8) return
    const sig = `${cleanUrl}|${cleanKey}|${format}`
    if (lastAutoFetchedRef.current === sig) return
    const id = window.setTimeout(() => {
      lastAutoFetchedRef.current = sig
      fetchModels(true)
    }, 650)
    return () => window.clearTimeout(id)
  }, [baseUrl, apiKey, format, fetchModels])

  const handleRunAudit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!baseUrl.trim() || !apiKey.trim()) {
      setError('Введіть Base URL провайдера та API-ключ.')
      return
    }
    setError(null)
    setRunning(true)
    setLiveChecks([])
    feedRef.current?.clear()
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
          const dataLine = chunk.split('\n').find((l) => l.startsWith('data:'))
          if (!dataLine) continue
          const payload: ProgressEvent = JSON.parse(dataLine.slice(5).trim())
          if (payload.type === 'error') {
            throw new Error(payload.error || payload.message)
          }
          setProgressStep(payload.step)
          setProgressTotal(payload.total)
          setProgressMsg(payload.message)
          if (payload.check) {
            const ch = payload.check
            setLiveChecks((prev) => [...prev, ch])
            feedRef.current?.push({
              id: ch.id,
              title: ch.name,
              description: ch.summary,
              time: `${ch.score}/${ch.maxScore}`,
              icon: (
                <HugeiconsIcon
                  icon={
                    ch.status === 'pass'
                      ? CheckmarkCircle02Icon
                      : ch.status === 'warn'
                        ? Alert02Icon
                        : ch.status === 'fail'
                          ? CancelCircleIcon
                          : Clock01Icon
                  }
                  size={18}
                  strokeWidth={1.8}
                  className={
                    ch.status === 'pass'
                      ? 'text-emerald-500'
                      : ch.status === 'warn'
                        ? 'text-amber-500'
                        : ch.status === 'fail'
                          ? 'text-rose-500'
                          : 'text-neutral-400'
                  }
                />
              ),
            })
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
      setTab('scanner')
    } catch {
      // ignore
    }
  }

  const handleDeleteReport = async (id: string) => {
    const res = await fetch(`/api/providers/${id}`, { method: 'DELETE' })
    if (!res.ok) return
    if (activeReport?.id === id) setActiveReport(null)
    await loadLeaderboard()
  }

  const pipelineNodes = useMemo<PipelineNode[]>(() => {
    const byCat = (cat: string) => liveChecks.filter((c) => c.category === cat)
    const fmt = (cat: string, fallback: string) => {
      const list = byCat(cat)
      return list.length ? `${list.length} зонд(ів) · ${list[list.length - 1].status}` : fallback
    }
    return [
      { id: 'infra', title: 'Інфра & RDAP', description: 'Домен, TLS, CORS', status: fmt('reputation', 'Очікує'), icon: 'globe' },
      { id: 'billing', title: 'Токени & SSE', description: 'count_tokens, cache', status: fmt('billing', 'Очікує'), icon: 'bolt' },
      { id: 'auth', title: 'Справжність', description: 'Thinking, Cat Test', status: fmt('authenticity', 'Очікує'), icon: 'cpu' },
      { id: 'sec', title: 'Безпека', description: 'Витоки та підміна', status: fmt('security', 'Очікує'), icon: 'shield' },
    ]
  }, [liveChecks])

  const navItems: { id: NavTab; label: string; count?: number }[] = [
    { id: 'scanner', label: 'Сканер' },
    { id: 'database', label: 'База репутації', count: providers.length },
  ]

  return (
    <div className={cx(rb.canvas, rb.text1, 'flex min-h-screen w-full flex-col')}>
      {/* React Bits Pro Navbar1 Top Bar */}
      <header className={cx(rb.topBar, 'sticky top-0 z-30 w-full')}>
        <div className="mx-auto flex h-12 max-w-5xl items-center justify-between gap-3 px-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex items-center gap-2">
              <HugeiconsIcon
                icon={Shield02Icon}
                size={18}
                strokeWidth={1.9}
                className="shrink-0 text-emerald-600 dark:text-emerald-400"
              />
              <SignalType
                text="RELAY PULSE"
                as="span"
                color={theme === 'dark' ? '#fafafa' : '#171717'}
                glowColor="#10b981"
                glow={0.45}
                className="text-[15px] font-bold tracking-tight"
              />
              <span className={cx(rb.badge, rb.badgeNeutral, 'hidden sm:inline-flex')}>
                WaterMelon
              </span>
            </div>

            <div className="hidden h-4 w-px bg-neutral-900/10 sm:block dark:bg-neutral-100/12" />

            <nav role="tablist" aria-label="Навігація" className="flex items-center gap-1">
              {navItems.map((item) => {
                const active = tab === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setTab(item.id)}
                    className={rb.lineTab}
                  >
                    <span>{item.label}</span>
                    {typeof item.count === 'number' && (
                      <span className={cx(rb.badge, rb.badgeNeutral)}>{item.count}</span>
                    )}
                    {active && (
                      <motion.span
                        layoutId="rp-nav-underline"
                        transition={reduceMotion ? { duration: 0 } : SPRING}
                        className="absolute inset-x-1.5 -bottom-[9px] h-0.5 rounded-full bg-neutral-900 dark:bg-neutral-100"
                      />
                    )}
                  </button>
                )
              })}
            </nav>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {reports[0] && tab === 'scanner' && !activeReport && (
              <button
                type="button"
                onClick={() => handleSelectReport(reports[0].id)}
                className={cx(rb.chip, 'hidden md:inline-flex')}
                title="Відкрити останній аудит"
              >
                <span className={rb.text3}>Останній:</span>
                <span className="font-medium">{reports[0].domain}</span>
                <span className="font-mono font-semibold">{reports[0].trustScore}/100</span>
              </button>
            )}

            <button
              type="button"
              onClick={toggleThemeWithWave}
              aria-label={theme === 'dark' ? 'Увімкнути світлу тему' : 'Увімкнути темну тему'}
              title={theme === 'dark' ? 'Світла тема (хвильовий перехід)' : 'Темна тема (хвильовий перехід)'}
              className={cx(rb.secondaryButton, rb.buttonSm, 'gap-1.5')}
            >
              <HugeiconsIcon
                icon={theme === 'dark' ? Sun02Icon : Moon02Icon}
                size={14}
                strokeWidth={1.8}
                aria-hidden="true"
              />
              <span className="hidden sm:inline">{theme === 'dark' ? 'Світла' : 'Темна'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Compact Workspace */}
      <main className="mx-auto w-full max-w-5xl flex-1 space-y-4 px-4 py-4">
        {tab === 'scanner' ? (
          <>
            {/* Compact Scanner Panel (React Bits Pro PromptInput2 + List1 tokens) */}
            <section className={cx(rb.panel, 'overflow-visible')}>
              <div className={rb.panelHead}>
                <div className="flex min-w-0 items-center gap-2">
                  <HugeiconsIcon icon={SecurityCheckIcon} size={15} strokeWidth={1.8} className={rb.text2} />
                  <span className={rb.frameTitle}>Форензік-аудит LLM API</span>
                </div>
                <span className={cx(rb.typeLabelSm, rb.text3, 'hidden sm:inline')}>
                  Ключі не зберігаються в БД · RDAP, Billing, SSE, Thinking, Cat Test
                </span>
              </div>

              <form onSubmit={handleRunAudit} className={cx(rb.panelBody, 'overflow-visible p-3 space-y-3')}>
                {/* Row 1: Endpoint + API Key */}
                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                  <div className={cx(rb.inputBox, rb.fieldLg)}>
                    <span data-affix className={rb.inputAffix}>
                      <HugeiconsIcon icon={Globe02Icon} size={14} strokeWidth={1.8} />
                    </span>
                    <input
                      type="text"
                      value={baseUrl}
                      onChange={(e) => setBaseUrl(e.target.value)}
                      placeholder="Base URL (напр. https://api.fableaiapi.com)"
                      className={cx(rb.inputControl, 'font-mono text-[12px]')}
                    />
                  </div>

                  <div className={cx(rb.inputBox, rb.fieldLg)}>
                    <span data-affix className={rb.inputAffix}>
                      <HugeiconsIcon icon={Key01Icon} size={14} strokeWidth={1.8} />
                    </span>
                    <input
                      type={showKey ? 'text' : 'password'}
                      value={apiKey}
                      onChange={(e) => setApiKey(e.target.value)}
                      placeholder="API-ключ (sk-ant-... або sk-...)"
                      className={cx(rb.inputControl, 'font-mono text-[12px]')}
                    />
                    <span data-affix className={rb.inputAffix}>
                      <button
                        type="button"
                        onClick={() => setShowKey((s) => !s)}
                        aria-label={showKey ? 'Сховати ключ' : 'Показати ключ'}
                        className={cx(rb.ghostButton, rb.iconButtonSm)}
                      >
                        <HugeiconsIcon icon={showKey ? ViewOffIcon : ViewIcon} size={14} strokeWidth={1.8} />
                      </button>
                    </span>
                  </div>
                </div>

                {/* Row 2: Model Picker + Format + Mode + Run */}
                <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0 flex-1">
                    <ModelPicker
                      value={model}
                      models={availableModels}
                      loading={loadingModels}
                      fetchNote={fetchNote}
                      onChange={setModel}
                      onFetch={() => fetchModels(false)}
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div role="radiogroup" aria-label="Протокол" className={cx(rb.segmentedTrack, 'h-8')}>
                      {(['auto', 'anthropic', 'openai'] as const).map((fmt) => (
                        <button
                          key={fmt}
                          type="button"
                          role="radio"
                          aria-checked={format === fmt}
                          onClick={() => setFormat(fmt)}
                          className={rb.segment}
                        >
                          {fmt === 'auto' ? 'Auto' : fmt === 'anthropic' ? 'Anthropic' : 'OpenAI'}
                        </button>
                      ))}
                    </div>

                    <div role="radiogroup" aria-label="Режим" className={cx(rb.segmentedTrack, 'h-8')}>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={mode === 'quick'}
                        onClick={() => setMode('quick')}
                        className={rb.segment}
                      >
                        Quick (~1.5K)
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={mode === 'deep'}
                        onClick={() => setMode('deep')}
                        className={rb.segment}
                      >
                        Deep (~35K)
                      </button>
                    </div>

                    <button
                      type="submit"
                      disabled={running}
                      aria-busy={running}
                      className={cx(rb.primaryButton, rb.buttonMd)}
                    >
                      <HugeiconsIcon
                        icon={running ? Activity01Icon : PlayIcon}
                        size={14}
                        strokeWidth={2}
                        className={running ? 'animate-pulse' : undefined}
                      />
                      <span>
                        {running ? `Перевірка ${progressStep}/${progressTotal}` : 'Запустити аудит'}
                      </span>
                    </button>
                  </div>
                </div>

                {error && (
                  <div className="rounded-[var(--rb-r-sm,6px)] border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[12px] text-rose-700 dark:text-rose-300">
                    {error}
                  </div>
                )}
              </form>
            </section>

            {/* Live Progress: React Bits Pipeline + AnimatedList */}
            <AnimatePresence>
              {running && (
                <motion.section
                  initial={reduceMotion ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduceMotion ? undefined : { opacity: 0, y: -4 }}
                  className={rb.panel}
                >
                  <div className={rb.panelHead}>
                    <div className="flex items-center gap-2">
                      <HugeiconsIcon icon={Activity01Icon} size={14} strokeWidth={1.8} className="animate-pulse text-emerald-500" />
                      <span className={rb.frameTitle}>{progressMsg}</span>
                    </div>
                    <span className={cx(rb.badge, rb.badgeNeutral, 'font-mono')}>
                      {progressStep}/{progressTotal}
                    </span>
                  </div>

                  <div className={cx(rb.panelBody, 'p-3 space-y-3')}>
                    <Pipeline
                      nodes={pipelineNodes}
                      edges={[
                        ['infra', 'billing'],
                        ['billing', 'auth'],
                        ['auth', 'sec'],
                      ]}
                      direction="auto"
                      theme={theme}
                      accentColor="#10b981"
                      height={110}
                      grid
                    />

                    <AnimatedList
                      ref={feedRef}
                      items={[]}
                      interval={0}
                      height={148}
                      initialCount={0}
                      maxItems={6}
                      theme={theme}
                      accentColor="#10b981"
                    />
                  </div>
                </motion.section>
              )}
            </AnimatePresence>

            {/* Active Audit Report */}
            {activeReport ? (
              <ReportView report={activeReport} theme={theme} onDelete={handleDeleteReport} />
            ) : (
              !running && (
                <section className={rb.panel}>
                  <div className={cx(rb.panelBody, 'mt-1 px-4 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3')}>
                    <div className="flex items-center gap-3">
                      <HugeiconsIcon icon={Database02Icon} size={18} strokeWidth={1.8} className={rb.text3} />
                      <div>
                        <p className={cx(rb.typeLabel, rb.text1)}>
                          {providers.length > 0
                            ? `У базі вже є ${providers.length} перевірений(их) провайдер(ів)`
                            : 'Готово до першого аудиту'}
                        </p>
                        <p className={cx(rb.typeBodySm, rb.text3)}>
                          Введіть Base URL та API-ключ вище або відкрийте звіт із бази репутації.
                        </p>
                      </div>
                    </div>
                    {providers.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setTab('database')}
                        className={cx(rb.secondaryButton, rb.buttonSm)}
                      >
                        Відкрити базу ({providers.length})
                      </button>
                    )}
                  </div>
                </section>
              )
            )}
          </>
        ) : (
          <ReputationTable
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
        )}
      </main>

      {/* Minimal Footer */}
      <footer className={cx(rb.ruleTop, 'mt-auto py-2.5')}>
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 text-[12px]">
          <span className={rb.text3}>
            <strong className={rb.text2}>RelayPulse</strong> by WaterMelon · MIT License
          </span>
          <span className={rb.text3}>API-ключі обробляються лише в пам’яті та не зберігаються в БД.</span>
        </div>
      </footer>
    </div>
  )
}

export default App
