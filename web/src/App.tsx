import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  Activity01Icon,
  Alert02Icon,
  Cancel01Icon,
  CancelCircleIcon,
  CheckmarkCircle02Icon,
  Clock01Icon,
  Database02Icon,
  Globe02Icon,
  HelpCircleIcon,
  Key01Icon,
  LockIcon,
  Moon02Icon,
  PlayIcon,
  Shield02Icon,
  Sun02Icon,
  ViewIcon,
  ViewOffIcon,
  VolumeHighIcon,
  VolumeMute02Icon,
} from '@hugeicons/core-free-icons'
import Pipeline, { type PipelineNode } from '@/components/react-bits/pipeline'
import AnimatedList, { type AnimatedListHandle } from '@/components/react-bits/animated-list'
import { ModelPicker, type ModelScope } from '@/components/rb/ModelPicker'
import { ReportView } from '@/components/rb/ReportView'
import { ReputationTable } from '@/components/rb/ReputationTable'
import { cx, rb, SPRING } from '@/components/rb/tokens'
import { isSoundEnabled, setSoundEnabled, sfx } from '@/lib/sound'
import {
  extractDomain,
  getVaultEntry,
  listVaultEntries,
  removeVaultEntry,
  saveVaultEntry,
  type VaultEntry,
} from '@/lib/vault'
import type {
  AuditReport,
  CheckResult,
  ProgressEvent,
  ProviderSummary,
  SearchResponse,
} from '@/types'

type NavTab = 'scanner' | 'database'
type ThemeMode = 'light' | 'dark'
type FormatMode = 'auto' | 'anthropic' | 'openai' | 'gemini'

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
  const [soundOn, setSoundOn] = useState<boolean>(isSoundEnabled)
  const [tab, setTab] = useState<NavTab>('scanner')

  const [baseUrl, setBaseUrl] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [modelScope, setModelScope] = useState<ModelScope>('single')
  const [model, setModel] = useState('')
  const [selectedModels, setSelectedModels] = useState<string[]>([])
  const [availableModels, setAvailableModels] = useState<string[]>([])
  const [fetchNote, setFetchNote] = useState<string | null>(null)
  const [format, setFormat] = useState<FormatMode>('auto')
  const [mode, setMode] = useState<'quick' | 'deep'>('quick')

  const [vaultList, setVaultList] = useState<VaultEntry[]>(listVaultEntries)
  const [loadingModels, setLoadingModels] = useState(false)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [progressMsg, setProgressMsg] = useState('')
  const [progressStep, setProgressStep] = useState(0)
  const [progressTotal, setProgressTotal] = useState(11)
  const [batchProgress, setBatchProgress] = useState<{ index: number; total: number; model: string } | null>(null)
  const [batchReports, setBatchReports] = useState<AuditReport[]>([])
  const [liveChecks, setLiveChecks] = useState<CheckResult[]>([])

  const [activeReport, setActiveReport] = useState<AuditReport | null>(null)
  const [providers, setProviders] = useState<ProviderSummary[]>([])
  const [reports, setReports] = useState<AuditReport[]>([])
  const [query, setQuery] = useState('')
  const [verdictFilter, setVerdictFilter] = useState('ALL')
  const [sortBy, setSortBy] = useState('recent')

  const feedRef = useRef<AnimatedListHandle>(null)
  const lastAutoFetchedRef = useRef<string>('')

  const savedDomains = useMemo(
    () => new Set(vaultList.map((v) => v.domain.toLowerCase())),
    [vaultList],
  )
  const currentDomain = extractDomain(baseUrl)
  const currentSaved = Boolean(currentDomain && savedDomains.has(currentDomain))

  const refreshVault = useCallback(() => {
    setVaultList(listVaultEntries())
  }, [])

  const toggleSound = () => {
    const next = !soundOn
    setSoundOn(next)
    setSoundEnabled(next)
    if (next) sfx.click()
  }

  const toggleThemeWithWave = () => {
    const next: ThemeMode = theme === 'dark' ? 'light' : 'dark'
    sfx.wave(next === 'dark')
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
      // ignore transient errors
    }
  }, [query, verdictFilter, sortBy])

  useEffect(() => {
    loadLeaderboard()
  }, [loadLeaderboard])

  // Auto-fill saved key when Base URL matches a stored provider in localStorage
  const handleUrlChange = (nextUrl: string) => {
    setBaseUrl(nextUrl)
    const entry = getVaultEntry(nextUrl)
    if (entry && !apiKey.trim()) {
      setApiKey(entry.apiKey)
      setFormat(entry.format)
      if (entry.models?.length) setAvailableModels(entry.models)
    }
  }

  const loadSavedProvider = (entry: VaultEntry, targetModel?: string) => {
    sfx.click()
    setBaseUrl(entry.baseUrl)
    setApiKey(entry.apiKey)
    setFormat(entry.format)
    if (entry.models?.length) setAvailableModels(entry.models)
    if (targetModel) {
      setModelScope('single')
      setModel(targetModel)
    }
    setTab('scanner')
  }

  const fetchModels = useCallback(
    async (silent = false) => {
      const cleanUrl = baseUrl.trim()
      if (!cleanUrl) {
        if (!silent) setError('Вкажіть Base URL провайдера.')
        return []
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
        setFetchNote(list.length ? `${list.length} моделей знайдено` : 'Список порожній — введіть модель вручну')
        if (apiKey.trim()) {
          saveVaultEntry({ baseUrl: cleanUrl, apiKey, format, models: list })
          refreshVault()
        }
        if (list.length > 0 && !model) {
          const preferred = list.find((m) => m.includes('sonnet')) || list[0]
          setModel(preferred)
        }
        return list
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Помилка запиту моделей'
        setFetchNote(msg)
        if (!silent) setError(msg)
        return []
      } finally {
        setLoadingModels(false)
      }
    },
    [baseUrl, apiKey, format, model, refreshVault],
  )

  // Auto-fetch models once URL & key are filled
  useEffect(() => {
    const cleanUrl = baseUrl.trim()
    const cleanKey = apiKey.trim()
    if (!cleanUrl.includes('.') || cleanKey.length < 8) return
    const sig = `${cleanUrl}|${cleanKey}|${format}`
    if (lastAutoFetchedRef.current === sig) return
    const id = window.setTimeout(() => {
      lastAutoFetchedRef.current = sig
      void fetchModels(true)
    }, 650)
    return () => window.clearTimeout(id)
  }, [baseUrl, apiKey, format, fetchModels])

  const pushProbeToFeed = (ch: CheckResult) => {
    sfx.probe(ch.status)
    setLiveChecks((prev) => [...prev, ch])
    feedRef.current?.push({
      id: `${ch.id}-${Date.now()}`,
      title: ch.name,
      description: ch.summary,
      time: ch.status === 'inconclusive' ? 'N/A' : `${ch.score}/${ch.maxScore}`,
      icon: (
        <HugeiconsIcon
          icon={
            ch.status === 'pass'
              ? CheckmarkCircle02Icon
              : ch.status === 'warn'
                ? Alert02Icon
                : ch.status === 'fail'
                  ? CancelCircleIcon
                  : ch.status === 'inconclusive'
                    ? HelpCircleIcon
                    : Clock01Icon
          }
          size={17}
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

  const handleRunAudit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!baseUrl.trim() || !apiKey.trim()) {
      setError('Введіть Base URL провайдера та API-ключ.')
      return
    }
    sfx.click()

    // Save key & settings locally in browser vault
    saveVaultEntry({ baseUrl, apiKey, format, models: availableModels })
    refreshVault()

    let modelsToRun: string[] = []
    if (modelScope === 'all') {
      const list = availableModels.length ? availableModels : await fetchModels(true)
      modelsToRun = list.slice(0, 12)
      if (modelsToRun.length === 0) {
        setError('Не знайдено жодної моделі для режиму «Усі».')
        return
      }
    } else if (modelScope === 'multi') {
      if (selectedModels.length === 0) {
        setError('Оберіть хоча б 1 модель у випадаючому списку.')
        return
      }
      modelsToRun = selectedModels
    }

    const isBatch = modelScope !== 'single' && modelsToRun.length > 0
    setError(null)
    setRunning(true)
    setLiveChecks([])
    setBatchReports([])
    setBatchProgress(isBatch ? { index: 1, total: modelsToRun.length, model: modelsToRun[0] } : null)
    feedRef.current?.clear()
    setProgressStep(0)
    setProgressTotal(mode === 'deep' ? 12 : 11)
    setProgressMsg(isBatch ? `Пакетний аудит (${modelsToRun.length} моделей)...` : 'Запуск зондів...')

    try {
      const endpoint = isBatch ? '/api/audit/batch/stream' : '/api/audit/stream'
      const body = isBatch
        ? { baseUrl, apiKey, models: modelsToRun, format, mode }
        : { baseUrl, apiKey, model, format, mode }

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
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
            if (!isBatch) throw new Error(payload.error || payload.message)
            setProgressMsg(`Помилка ${payload.model || ''}: ${payload.error || payload.message}`)
            continue
          }
          if (payload.type === 'model_start') {
            setLiveChecks([])
            feedRef.current?.clear()
            setProgressStep(0)
            setBatchProgress({
              index: payload.batchIndex || 1,
              total: payload.batchTotal || modelsToRun.length,
              model: payload.model || '',
            })
            setProgressMsg(payload.message)
            continue
          }
          if (payload.step) setProgressStep(payload.step)
          if (payload.total) setProgressTotal(payload.total)
          if (payload.message) setProgressMsg(payload.message)
          if (payload.check) pushProbeToFeed(payload.check)

          if (payload.type === 'model_done' && payload.report) {
            const rep = payload.report
            setBatchReports((prev) => [...prev, rep])
            setActiveReport(rep)
            sfx.verdict(rep.verdict)
            await loadLeaderboard()
          }
          if (payload.type === 'done' && payload.report) {
            setActiveReport(payload.report)
            sfx.verdict(payload.report.verdict)
            await loadLeaderboard()
          }
          if (payload.type === 'batch_done') {
            setBatchProgress(null)
            await loadLeaderboard()
          }
        }
      }
    } catch (err) {
      sfx.probe('fail')
      setError(err instanceof Error ? err.message : 'Помилка під час перевірки')
    } finally {
      setRunning(false)
      setBatchProgress(null)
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

  const handleRetestProvider = (targetUrl: string, targetModel?: string) => {
    const saved = getVaultEntry(targetUrl)
    setBaseUrl(targetUrl)
    if (saved) {
      setApiKey(saved.apiKey)
      setFormat(saved.format)
      if (saved.models?.length) setAvailableModels(saved.models)
    }
    if (targetModel) {
      setModelScope('single')
      setModel(targetModel)
    }
    setTab('scanner')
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
      return list.length ? `${list.length} · ${list[list.length - 1].status}` : fallback
    }
    return [
      { id: 'infra', title: 'Протоколи & RDAP', description: 'Матриця, TLS', status: fmt('reputation', 'Очікує'), icon: 'globe' },
      { id: 'billing', title: 'Токени & SSE', description: 'Білінг, буфер', status: fmt('billing', 'Очікує'), icon: 'bolt' },
      { id: 'auth', title: 'Автентичність', description: 'Thinking, Tools', status: fmt('authenticity', 'Очікує'), icon: 'cpu' },
      { id: 'sec', title: 'Безпека', description: 'CV, витоки', status: fmt('security', 'Очікує'), icon: 'shield' },
    ]
  }, [liveChecks])

  const navItems: { id: NavTab; label: string; count?: number }[] = [
    { id: 'scanner', label: 'Сканер' },
    { id: 'database', label: 'Довідник', count: providers.length },
  ]

  return (
    <div className={cx(rb.canvas, rb.text1, 'flex min-h-screen w-full flex-col')}>
      {/* Minimalist React Bits Pro Navbar */}
      <header className={cx(rb.topBar, 'sticky top-0 z-30 w-full')}>
        <div className="mx-auto flex h-12 max-w-5xl items-center justify-between gap-3 px-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex items-center gap-2">
              <HugeiconsIcon
                icon={Shield02Icon}
                size={17}
                strokeWidth={2}
                className="shrink-0 text-emerald-600 dark:text-emerald-400"
              />
              <span className="text-[14px] font-semibold tracking-tight">RelayPulse</span>
            </div>

            <div className="h-4 w-px bg-neutral-900/10 dark:bg-neutral-100/12" />

            <nav role="tablist" aria-label="Навігація" className="flex items-center gap-1">
              {navItems.map((item) => {
                const active = tab === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      sfx.click()
                      setTab(item.id)
                    }}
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

          <div className="flex shrink-0 items-center gap-1.5">
            {reports[0] && tab === 'scanner' && !activeReport && (
              <button
                type="button"
                onClick={() => {
                  sfx.click()
                  void handleSelectReport(reports[0].id)
                }}
                className={cx(rb.chip, 'hidden md:inline-flex')}
              >
                <span className="font-medium">{reports[0].domain}</span>
                <span className="font-mono font-semibold">{reports[0].trustScore}/100</span>
              </button>
            )}

            <button
              type="button"
              onClick={toggleSound}
              aria-label={soundOn ? 'Вимкнути звуки' : 'Увімкнути звуки'}
              title={soundOn ? 'Звуки увімкнено' : 'Звуки вимкнено'}
              className={cx(rb.ghostButton, rb.iconButtonMd)}
            >
              <HugeiconsIcon icon={soundOn ? VolumeHighIcon : VolumeMute02Icon} size={15} strokeWidth={1.8} />
            </button>

            <button
              type="button"
              onClick={toggleThemeWithWave}
              aria-label={theme === 'dark' ? 'Увімкнути світлу тему' : 'Увімкнути темну тему'}
              className={cx(rb.secondaryButton, rb.buttonSm, 'gap-1.5')}
            >
              <HugeiconsIcon icon={theme === 'dark' ? Sun02Icon : Moon02Icon} size={14} strokeWidth={1.8} />
              <span className="hidden sm:inline">{theme === 'dark' ? 'Світла' : 'Темна'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 space-y-3.5 px-4 py-4">
        {tab === 'scanner' ? (
          <>
            {/* Compact Scanner Panel */}
            <section className={cx(rb.panelOpen, 'z-20')}>
              <form onSubmit={handleRunAudit} className={cx(rb.panelBodyOpen, 'mt-1 p-3 space-y-2.5')}>
                {/* Saved Vault Quick Bar */}
                {vaultList.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={cx(rb.typeLabelSm, rb.text3, 'inline-flex items-center gap-1 me-1')}>
                      <HugeiconsIcon icon={LockIcon} size={11} strokeWidth={2} />
                      Збережені:
                    </span>
                    {vaultList.map((v) => (
                      <span
                        key={v.domain}
                        className={cx(
                          rb.chip,
                          'h-6 pe-1 text-[11px]',
                          currentDomain === v.domain && 'border-emerald-500/40',
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => loadSavedProvider(v)}
                          className="cursor-pointer font-medium"
                        >
                          {v.domain}
                        </button>
                        <button
                          type="button"
                          aria-label={`Забути ключ ${v.domain}`}
                          onClick={() => {
                            sfx.click()
                            removeVaultEntry(v.domain)
                            refreshVault()
                          }}
                          className={cx(rb.ghostButton, 'size-4 rounded-[var(--rb-r-xs,4px)]')}
                        >
                          <HugeiconsIcon icon={Cancel01Icon} size={10} strokeWidth={2} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                {/* Endpoint + Key */}
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                  <div className={cx(rb.inputBox, rb.fieldLg)}>
                    <span data-affix className={rb.inputAffix}>
                      <HugeiconsIcon icon={Globe02Icon} size={14} strokeWidth={1.8} />
                    </span>
                    <input
                      type="text"
                      value={baseUrl}
                      onChange={(e) => handleUrlChange(e.target.value)}
                      placeholder="https://api.example.com"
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
                      placeholder="API-ключ (зберігається локально у браузері)"
                      className={cx(rb.inputControl, 'font-mono text-[12px]')}
                    />
                    <span data-affix className={rb.inputAffix}>
                      {currentSaved && (
                        <span className={cx(rb.badge, rb.badgeOk)} title="Ключ збережено в localStorage">
                          Vault
                        </span>
                      )}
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

                {/* Model Picker + Protocol + Mode + Run */}
                <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0 flex-1">
                    <ModelPicker
                      scope={modelScope}
                      value={model}
                      selectedModels={selectedModels}
                      models={availableModels}
                      loading={loadingModels}
                      fetchNote={fetchNote}
                      onScopeChange={setModelScope}
                      onChange={setModel}
                      onSelectedModelsChange={setSelectedModels}
                      onFetch={() => void fetchModels(false)}
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <div role="radiogroup" aria-label="Протокол" className={cx(rb.segmentedTrack, 'h-8')}>
                      {(['auto', 'anthropic', 'openai', 'gemini'] as const).map((fmt) => (
                        <button
                          key={fmt}
                          type="button"
                          role="radio"
                          aria-checked={format === fmt}
                          onClick={() => {
                            sfx.click()
                            setFormat(fmt)
                          }}
                          className={cx(rb.segment, 'px-2')}
                        >
                          {fmt === 'auto'
                            ? 'Auto'
                            : fmt === 'anthropic'
                              ? 'Anthropic'
                              : fmt === 'openai'
                                ? 'OpenAI'
                                : 'Gemini'}
                        </button>
                      ))}
                    </div>

                    <div role="radiogroup" aria-label="Режим" className={cx(rb.segmentedTrack, 'h-8')}>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={mode === 'quick'}
                        onClick={() => {
                          sfx.click()
                          setMode('quick')
                        }}
                        className={cx(rb.segment, 'px-2')}
                      >
                        Quick
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={mode === 'deep'}
                        onClick={() => {
                          sfx.click()
                          setMode('deep')
                        }}
                        className={cx(rb.segment, 'px-2')}
                      >
                        Deep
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
                        {running
                          ? batchProgress
                            ? `${batchProgress.index}/${batchProgress.total} · ${progressStep}/${progressTotal}`
                            : `${progressStep}/${progressTotal}`
                          : 'Запустити'}
                      </span>
                    </button>
                  </div>
                </div>

                {error && (
                  <div className="rounded-[var(--rb-r-sm,6px)] border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-[12px] text-rose-700 dark:text-rose-300">
                    {error}
                  </div>
                )}
              </form>
            </section>

            {/* Batch Models Result Strip */}
            {batchReports.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5 px-1">
                <span className={cx(rb.typeLabelSm, rb.text3, 'me-1')}>Перевірені моделі:</span>
                {batchReports.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    aria-pressed={activeReport?.id === r.id}
                    onClick={() => {
                      sfx.click()
                      setActiveReport(r)
                    }}
                    className={rb.chip}
                  >
                    <span className="font-mono text-[11px]">{r.model}</span>
                    <span
                      className={cx(
                        rb.badge,
                        r.verdict === 'TRUSTED'
                          ? rb.badgeOk
                          : r.verdict === 'CAUTION'
                            ? rb.badgeWarn
                            : r.verdict === 'UNVERIFIED'
                              ? rb.badgeNeutral
                              : rb.badgeFail,
                      )}
                    >
                      {r.verdict === 'UNVERIFIED' || r.verdict === 'INVALID_KEY' || r.verdict === 'QUOTA_EXHAUSTED' ? '—' : r.trustScore}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {/* Live Progress */}
            <AnimatePresence>
              {running && (
                <motion.section
                  initial={reduceMotion ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduceMotion ? undefined : { opacity: 0, y: -4 }}
                  className={rb.panel}
                >
                  <div className={rb.panelHead}>
                    <div className="flex items-center gap-2 min-w-0">
                      <HugeiconsIcon icon={Activity01Icon} size={14} strokeWidth={1.8} className="animate-pulse text-emerald-500 shrink-0" />
                      <span className={cx(rb.frameTitle, 'truncate')}>{progressMsg}</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {batchProgress && (
                        <span className={cx(rb.badge, rb.badgeNeutral, 'font-mono')}>
                          {batchProgress.model} ({batchProgress.index}/{batchProgress.total})
                        </span>
                      )}
                      <span className={cx(rb.badge, rb.badgeNeutral, 'font-mono')}>
                        {progressStep}/{progressTotal}
                      </span>
                    </div>
                  </div>

                  <div className={cx(rb.panelBody, 'p-3 space-y-2.5')}>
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
                      height={104}
                      grid
                    />

                    <AnimatedList
                      ref={feedRef}
                      items={[]}
                      interval={0}
                      height={138}
                      initialCount={0}
                      maxItems={6}
                      theme={theme}
                      accentColor="#10b981"
                    />
                  </div>
                </motion.section>
              )}
            </AnimatePresence>

            {/* Active Report */}
            {activeReport ? (
              <ReportView
                report={activeReport}
                theme={theme}
                hasSavedKey={savedDomains.has(activeReport.domain.toLowerCase())}
                onDelete={handleDeleteReport}
                onRetest={handleRetestProvider}
              />
            ) : (
              !running &&
              providers.length > 0 && (
                <section className={rb.panel}>
                  <div className={cx(rb.panelBody, 'mt-1 px-4 py-3 flex items-center justify-between gap-3')}>
                    <div className="flex items-center gap-2.5">
                      <HugeiconsIcon icon={Database02Icon} size={16} strokeWidth={1.8} className={rb.text3} />
                      <span className={cx(rb.typeBodySm, rb.text2)}>
                        У довіднику вже <strong>{providers.length}</strong> провайдер(ів) · <strong>{reports.length}</strong> аудит(ів)
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        sfx.click()
                        setTab('database')
                      }}
                      className={cx(rb.secondaryButton, rb.buttonSm)}
                    >
                      Довідник →
                    </button>
                  </div>
                </section>
              )
            )}
          </>
        ) : (
          <ReputationTable
            providers={providers}
            reports={reports}
            savedDomains={savedDomains}
            query={query}
            verdictFilter={verdictFilter}
            sortBy={sortBy}
            onQueryChange={setQuery}
            onVerdictChange={setVerdictFilter}
            onSortChange={setSortBy}
            onSelectReport={(id) => void handleSelectReport(id)}
            onRetestProvider={handleRetestProvider}
            selectedReportId={activeReport?.id}
          />
        )}
      </main>
    </div>
  )
}

export default App
