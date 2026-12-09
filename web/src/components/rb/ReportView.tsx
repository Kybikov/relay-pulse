import React, { useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  Alert02Icon,
  ArrowRight01Icon,
  Cancel01Icon,
  CancelCircleIcon,
  CheckmarkCircle02Icon,
  Clock01Icon,
  Delete02Icon,
  Download04Icon,
  HelpCircleIcon,
  RepeatIcon,
} from '@hugeicons/core-free-icons'
import InstrumentDial from '@/components/react-bits/instrument-dial'
import { sfx } from '@/lib/sound'
import { ModelsCatalogModal } from './ModelsCatalogModal'
import type { AuditReport, CheckStatus, Verdict } from '@/types'
import { cx, EASE, rb } from './tokens'

interface ReportViewProps {
  report: AuditReport
  theme: 'light' | 'dark'
  hasSavedKey?: boolean
  onDelete?: (id: string) => Promise<void> | void
  onRetest?: (baseUrl: string, model?: string) => void
}

const verdictMeta = (v: Verdict) => {
  switch (v) {
    case 'TRUSTED':
      return { label: 'TRUSTED', badge: rb.badgeOk, accent: '#10b981', scored: true }
    case 'CAUTION':
      return { label: 'CAUTION', badge: rb.badgeWarn, accent: '#f59e0b', scored: true }
    case 'UNVERIFIED':
      return { label: 'НЕ ПЕРЕВІРЕНО', badge: rb.badgeNeutral, accent: '#71717a', scored: false }
    case 'INVALID_KEY':
      return { label: 'НЕДІЙСНИЙ КЛЮЧ', badge: rb.badgeFail, accent: '#ef4444', scored: false }
    case 'QUOTA_EXHAUSTED':
      return { label: 'НЕМАЄ КВОТИ', badge: rb.badgeFail, accent: '#ef4444', scored: false }
    default:
      return { label: 'HIGH RISK', badge: rb.badgeFail, accent: '#ef4444', scored: true }
  }
}

const statusMeta = (status: CheckStatus) => {
  switch (status) {
    case 'pass':
      return { tag: 'PASS', icon: CheckmarkCircle02Icon, badge: rb.badgeOk, cls: 'text-emerald-600 dark:text-emerald-400' }
    case 'warn':
      return { tag: 'WARN', icon: Alert02Icon, badge: rb.badgeWarn, cls: 'text-amber-600 dark:text-amber-400' }
    case 'fail':
      return { tag: 'FAIL', icon: CancelCircleIcon, badge: rb.badgeFail, cls: 'text-rose-600 dark:text-rose-400' }
    case 'inconclusive':
      return { tag: 'НЕМАЄ ВІДПОВІДІ', icon: HelpCircleIcon, badge: rb.badgeNeutral, cls: rb.text3 }
    default:
      return { tag: 'SKIP', icon: Clock01Icon, badge: rb.badgeNeutral, cls: rb.text3 }
  }
}

export const ReportView: React.FC<ReportViewProps> = ({
  report,
  theme,
  hasSavedKey,
  onDelete,
  onRetest,
}) => {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [catalogOpen, setCatalogOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const reduce = useReducedMotion()

  const vm = verdictMeta(report.verdict)
  const modelsCount = report.availableModelsCount || report.availableModels?.length || 0
  const protos = report.protocolSupport

  const toggle = (id: string) => {
    sfx.click()
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  const handleConfirmDelete = async () => {
    if (!onDelete) return
    setDeleting(true)
    try {
      await onDelete(report.id)
      setConfirmDelete(false)
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="space-y-3">
      {/* Top Panel: InstrumentDial + Protocol Matrix + StatGroup */}
      <div className={rb.panel}>
        <div className={cx(rb.panelHead, 'flex-col items-stretch sm:flex-row sm:items-center sm:justify-between')}>
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className={cx(rb.frameTitle, 'font-semibold')}>{report.domain}</span>
            <span className={cx(rb.badge, vm.badge)}>{vm.label}</span>
            <span className={cx(rb.badge, rb.badgeNeutral, 'font-mono')}>{report.model}</span>
            {protos && (
              <>
                <span className={cx(rb.badge, protos.anthropic ? rb.badgeOk : rb.badgeNeutral)}>
                  Anthropic {protos.anthropic ? '✓' : '✗'}
                </span>
                <span className={cx(rb.badge, protos.openai ? rb.badgeOk : rb.badgeNeutral)}>
                  OpenAI {protos.openai ? '✓' : '✗'}
                </span>
                <span className={cx(rb.badge, protos.gemini ? rb.badgeOk : rb.badgeNeutral)}>
                  Gemini {protos.gemini ? '✓' : '✗'}
                </span>
              </>
            )}
            {modelsCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  sfx.click()
                  setCatalogOpen(true)
                }}
                className={cx(rb.chip, 'h-5 px-2 text-[11px]')}
              >
                {modelsCount} моделей ↗
              </button>
            )}
          </div>

          <div className="flex shrink-0 items-center justify-end gap-1.5">
            {onRetest && (
              <button
                type="button"
                onClick={() => {
                  sfx.click()
                  onRetest(report.baseUrl)
                }}
                className={cx(rb.secondaryButton, rb.buttonSm)}
                title={hasSavedKey ? 'Ключ збережено локально — повторити з іншою моделлю' : 'Відкрити в сканері'}
              >
                <HugeiconsIcon icon={RepeatIcon} size={13} strokeWidth={1.8} />
                <span>Інша модель</span>
              </button>
            )}
            <a
              href={`/api/providers/${report.id}/export?format=md`}
              className={cx(rb.secondaryButton, rb.buttonSm)}
            >
              <HugeiconsIcon icon={Download04Icon} size={13} strokeWidth={1.8} />
              <span>MD</span>
            </a>
            <a
              href={`/api/providers/${report.id}/export?format=json`}
              className={cx(rb.secondaryButton, rb.buttonSm)}
            >
              <HugeiconsIcon icon={Download04Icon} size={13} strokeWidth={1.8} />
              <span>JSON</span>
            </a>
            {onDelete && (
              <button
                type="button"
                onClick={() => {
                  sfx.click()
                  setConfirmDelete(true)
                }}
                className={cx(
                  rb.ghostButton,
                  rb.buttonSm,
                  'text-rose-600 hover:not-disabled:bg-rose-500/10 dark:text-rose-400',
                )}
              >
                <HugeiconsIcon icon={Delete02Icon} size={13} strokeWidth={1.8} />
              </button>
            )}
          </div>
        </div>

        <div className={cx(rb.panelBody, 'p-3.5')}>
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
            <div className="flex shrink-0 items-center justify-center lg:pe-1">
              <InstrumentDial
                key={`${report.id}-${theme}`}
                stats={[
                  {
                    label: vm.scored ? 'Trust Score' : vm.label,
                    value: vm.scored ? report.trustScore : 0,
                    min: 0,
                    max: 100,
                    unit: vm.scored ? '/100' : ' —',
                  },
                ]}
                variant="gauge"
                size={146}
                numerals
                bounce={0.28}
                duration={950}
                theme={theme}
                accentColor={vm.accent}
              />
            </div>

            <div className="min-w-0 flex-1 space-y-2.5">
              {!vm.scored ? (
                <div
                  className={cx(
                    'rounded-[var(--rb-r-sm,6px)] border px-3 py-2 text-[13px]/[18px]',
                    report.verdict === 'UNVERIFIED'
                      ? 'border-amber-500/30 bg-amber-500/8 text-amber-800 dark:text-amber-200'
                      : 'border-rose-500/30 bg-rose-500/8 text-rose-800 dark:text-rose-200',
                  )}
                >
                  {report.summary}
                </div>
              ) : (
                <p className={cx(rb.typeBodySm, rb.text2)}>{report.summary}</p>
              )}

              <div className={rb.statGroup}>
                <div className={rb.statGrid}>
                  {report.categoryScores.map((cat) => {
                    const pct = cat.maxScore > 0 ? Math.round((cat.score / cat.maxScore) * 100) : 0
                    const deltaBadge =
                      cat.maxScore === 0
                        ? rb.badgeNeutral
                        : pct >= 80
                          ? rb.badgeOk
                          : pct >= 50
                            ? rb.badgeWarn
                            : rb.badgeFail
                    return (
                      <div key={cat.category} className={rb.statCell}>
                        <span className={rb.statLabel}>{cat.label}</span>
                        <div className="flex items-baseline justify-between gap-2">
                          <span className={rb.statValue}>
                            {cat.score}
                            <span className={cx(rb.typeCaption, rb.text3)}>/{cat.maxScore}</span>
                          </span>
                          <span className={cx(rb.badge, deltaBadge)}>
                            {cat.maxScore === 0 ? '—' : `${pct}%`}
                          </span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className={cx(rb.badge, rb.badgeNeutral)}>
                  Домен: <strong>{report.domainAgeDays != null ? `${report.domainAgeDays} дн.` : '—'}</strong>
                </span>
                <span className={cx(rb.badge, report.tokenSurplusMax > 50 ? rb.badgeFail : rb.badgeOk)}>
                  Надлишок: <strong>+{report.tokenSurplusMax}</strong>
                </span>
                <span className={cx(rb.badge, rb.badgeNeutral)}>
                  Latency: <strong>{report.medianLatencyMs} ms</strong> (CV {report.latencyCv.toFixed(2)})
                </span>
                <span className={cx(rb.badge, rb.badgeNeutral)}>
                  {(report.durationMs / 1000).toFixed(1)}s · ~{report.estimatedTokensUsed} ток.
                </span>
                {(report.inconclusiveCount ?? 0) > 0 && (
                  <span className={cx(rb.badge, rb.badgeWarn)}>
                    Без відповіді: {report.inconclusiveCount}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Probe Results List */}
      <div className={rb.panel}>
        <div className={rb.panelHead}>
          <span className={rb.frameTitle}>Зонди ({report.checks.length})</span>
          <span className={cx(rb.typeLabelSm, rb.text3)}>Клік на рядок — деталі JSON</span>
        </div>

        <div className={rb.panelBody}>
          <div className={rb.rowsRuled}>
            {report.checks.map((ch) => {
              const isOpen = !!expanded[ch.id]
              const sm = statusMeta(ch.status)
              return (
                <div key={ch.id}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => toggle(ch.id)}
                    className={cx(
                      rb.itemRow,
                      'group w-full cursor-pointer px-3.5 py-2 hover:bg-neutral-900/4 dark:hover:bg-neutral-100/4',
                    )}
                  >
                    <HugeiconsIcon icon={sm.icon} size={15} strokeWidth={1.8} className={cx(sm.cls, 'shrink-0')} />
                    <div className="min-w-0 flex-1 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-3">
                      <div className="flex items-center gap-2 shrink-0">
                        <span className={cx(rb.typeLabel, rb.text1)}>{ch.name}</span>
                        <span className={cx(rb.badge, sm.badge)}>{sm.tag}</span>
                      </div>
                      <span className={cx(rb.typeBodySm, rb.text2, 'truncate sm:text-right')}>
                        {ch.summary}
                      </span>
                    </div>
                    <span className={cx(rb.typeLabelSm, rb.text3, 'shrink-0 ms-1')}>
                      {ch.status === 'inconclusive' || ch.status === 'skip' ? '—' : `${ch.score}/${ch.maxScore}`}
                    </span>
                    <HugeiconsIcon icon={ArrowRight01Icon} size={13} strokeWidth={1.8} className={rb.disclosureCaret} />
                  </button>

                  {isOpen && (
                    <div className={cx(rb.ruleTop, 'bg-neutral-50/70 px-4 py-2.5 dark:bg-neutral-900/60 space-y-2')}>
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className={cx(rb.badge, rb.badgeNeutral)}>
                          Відповідь: {ch.responseReceived ? 'отримано' : 'не отримано'}
                        </span>
                        {ch.httpStatus ? (
                          <span className={cx(rb.badge, rb.badgeNeutral)}>HTTP {ch.httpStatus}</span>
                        ) : null}
                        <span className={cx(rb.badge, rb.badgeNeutral)}>{ch.durationMs} ms</span>
                      </div>
                      {ch.evidence && (
                        <pre className="overflow-x-auto rounded-[var(--rb-r-sm,6px)] border border-neutral-900/10 bg-white p-2.5 font-mono text-[11px] leading-relaxed text-neutral-800 dark:border-neutral-100/12 dark:bg-neutral-950 dark:text-emerald-300/90">
                          {JSON.stringify(ch.evidence, null, 2)}
                        </pre>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* Models Catalog Modal */}
      <ModelsCatalogModal
        open={catalogOpen}
        domain={report.domain}
        models={report.availableModels || []}
        canQuickTest={Boolean(onRetest)}
        onClose={() => setCatalogOpen(false)}
        onTestModel={(m) => onRetest?.(report.baseUrl, m)}
      />

      {/* Delete Confirmation Modal (AppDialog1) */}
      <AnimatePresence>
        {confirmDelete && (
          <motion.div
            initial={reduce ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reduce ? undefined : { opacity: 0 }}
            transition={{ duration: 0.14, ease: EASE }}
            onClick={() => !deleting && setConfirmDelete(false)}
            className={cx(rb.backdrop, 'fixed inset-0 z-50 flex items-center justify-center p-4')}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              initial={reduce ? false : { opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={reduce ? undefined : { opacity: 0, scale: 0.97 }}
              transition={{ duration: 0.16, ease: EASE }}
              onClick={(e) => e.stopPropagation()}
              className={cx(rb.dialogShell, 'w-full max-w-md')}
            >
              <div className={rb.dialogCard}>
                <div className="relative flex flex-col gap-1.5 px-5 py-4 pe-12">
                  <button
                    type="button"
                    aria-label="Закрити"
                    onClick={() => setConfirmDelete(false)}
                    className={cx(rb.ghostButton, rb.iconButtonSm, 'absolute end-2.5 top-2.5')}
                  >
                    <HugeiconsIcon icon={Cancel01Icon} size={14} strokeWidth={1.8} />
                  </button>
                  <h3 className={cx(rb.typeHeadingXs, rb.text1)}>Видалити аудит із довідника?</h3>
                  <p className={cx(rb.typeBodySm, rb.text2)}>
                    Звіт для <span className="font-mono font-medium">{report.domain}</span> ({report.model}) буде видалено.
                  </p>
                </div>
              </div>
              <div className={rb.dialogFoot}>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setConfirmDelete(false)}
                  className={cx(rb.secondaryButton, rb.buttonMd)}
                >
                  Скасувати
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  aria-busy={deleting}
                  onClick={handleConfirmDelete}
                  className={cx(rb.primaryButton, rb.buttonMd)}
                >
                  {deleting ? 'Видалення...' : 'Видалити'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
