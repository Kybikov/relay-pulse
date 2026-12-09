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
} from '@hugeicons/core-free-icons'
import InstrumentDial from '@/components/react-bits/instrument-dial'
import CipherReveal from '@/components/react-bits/cipher-reveal'
import type { AuditReport, CheckStatus, Verdict } from '@/types'
import { cx, EASE, rb } from './tokens'

interface ReportViewProps {
  report: AuditReport
  theme: 'light' | 'dark'
  onDelete?: (id: string) => Promise<void> | void
}

const verdictMeta = (v: Verdict) => {
  switch (v) {
    case 'TRUSTED':
      return { label: 'TRUSTED', badge: rb.badgeOk, accent: '#10b981' }
    case 'CAUTION':
      return { label: 'CAUTION', badge: rb.badgeWarn, accent: '#f59e0b' }
    default:
      return { label: 'HIGH RISK', badge: rb.badgeFail, accent: '#ef4444' }
  }
}

const statusMeta = (status: CheckStatus) => {
  switch (status) {
    case 'pass':
      return { icon: CheckmarkCircle02Icon, badge: rb.badgeOk, cls: 'text-emerald-600 dark:text-emerald-400' }
    case 'warn':
      return { icon: Alert02Icon, badge: rb.badgeWarn, cls: 'text-amber-600 dark:text-amber-400' }
    case 'fail':
      return { icon: CancelCircleIcon, badge: rb.badgeFail, cls: 'text-rose-600 dark:text-rose-400' }
    default:
      return { icon: Clock01Icon, badge: rb.badgeNeutral, cls: rb.text3 }
  }
}

export const ReportView: React.FC<ReportViewProps> = ({ report, theme, onDelete }) => {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const reduce = useReducedMotion()

  const vm = verdictMeta(report.verdict)

  const toggle = (id: string) => setExpanded((prev) => ({ ...prev, [id]: !prev[id] }))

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
      {/* Top Panel: InstrumentDial + Summary + Category StatGroup */}
      <div className={rb.panel}>
        <div className={rb.panelHead}>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className={cx(rb.frameTitle, 'font-semibold')}>{report.domain}</span>
            <span className={cx(rb.badge, vm.badge)}>{vm.label}</span>
            <span className={cx(rb.badge, rb.badgeNeutral, 'font-mono')}>{report.model}</span>
            <span className={cx(rb.badge, rb.badgeNeutral, 'uppercase')}>
              {report.format} · {report.mode}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <a
              href={`/api/providers/${report.id}/export?format=md`}
              className={cx(rb.secondaryButton, rb.buttonSm)}
            >
              <HugeiconsIcon icon={Download04Icon} size={13} strokeWidth={1.8} aria-hidden="true" />
              <span>MD</span>
            </a>
            <a
              href={`/api/providers/${report.id}/export?format=json`}
              className={cx(rb.secondaryButton, rb.buttonSm)}
            >
              <HugeiconsIcon icon={Download04Icon} size={13} strokeWidth={1.8} aria-hidden="true" />
              <span>JSON</span>
            </a>
            {onDelete && (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className={cx(
                  rb.ghostButton,
                  rb.buttonSm,
                  'text-rose-600 hover:not-disabled:bg-rose-500/10 dark:text-rose-400',
                )}
              >
                <HugeiconsIcon icon={Delete02Icon} size={13} strokeWidth={1.8} aria-hidden="true" />
                <span>Видалити</span>
              </button>
            )}
          </div>
        </div>

        <div className={cx(rb.panelBody, 'p-4')}>
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
            {/* React Bits InstrumentDial */}
            <div className="flex shrink-0 items-center justify-center lg:pe-2">
              <InstrumentDial
                key={`${report.id}-${theme}`}
                stats={[
                  {
                    label: 'Trust Score',
                    value: report.trustScore,
                    min: 0,
                    max: 100,
                    unit: '/100',
                  },
                ]}
                variant="gauge"
                size={156}
                numerals
                bounce={0.28}
                duration={1050}
                theme={theme}
                accentColor={vm.accent}
              />
            </div>

            {/* Right: Summary + Dashboard1 StatGroup */}
            <div className="min-w-0 flex-1 space-y-3">
              <div className={cx(rb.typeBodySm, rb.text2)}>
                <CipherReveal
                  key={report.id}
                  text={report.summary}
                  as="p"
                  fontSize={14}
                  fontWeight={450}
                  letterSpacing="0em"
                  lineHeight={1.45}
                  align="left"
                  color={theme === 'dark' ? '#e5e5e5' : '#262626'}
                  scrambleColor={vm.accent}
                  duration={0.75}
                  trigger="mount"
                />
              </div>

              {/* React Bits Pro Dashboard1 StatGroup */}
              <div className={rb.statGroup}>
                <div className={rb.statGrid}>
                  {report.categoryScores.map((cat) => {
                    const pct = cat.maxScore > 0 ? Math.round((cat.score / cat.maxScore) * 100) : 0
                    const deltaBadge = pct >= 80 ? rb.badgeOk : pct >= 50 ? rb.badgeWarn : rb.badgeFail
                    return (
                      <div key={cat.category} className={rb.statCell}>
                        <span className={rb.statLabel}>{cat.label}</span>
                        <div className="flex items-baseline justify-between gap-2">
                          <span className={rb.statValue}>
                            {cat.score}
                            <span className={cx(rb.typeCaption, rb.text3)}>/{cat.maxScore}</span>
                          </span>
                          <span className={cx(rb.badge, deltaBadge)}>{pct}%</span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Compact Telemetry Badges */}
              <div className="flex flex-wrap items-center gap-2 text-[12px]">
                <span className={cx(rb.badge, rb.badgeNeutral)}>
                  Домен:{' '}
                  <strong>
                    {report.domainAgeDays != null ? `${report.domainAgeDays} дн.` : 'н/д'}
                  </strong>
                </span>
                <span
                  className={cx(
                    rb.badge,
                    report.tokenSurplusMax > 50 ? rb.badgeFail : rb.badgeOk,
                  )}
                >
                  Надлишок токенів: <strong>+{report.tokenSurplusMax}</strong>
                </span>
                <span className={cx(rb.badge, rb.badgeNeutral)}>
                  Latency: <strong>{report.medianLatencyMs} ms</strong> (CV {report.latencyCv.toFixed(2)})
                </span>
                <span className={cx(rb.badge, rb.badgeNeutral)}>
                  {(report.durationMs / 1000).toFixed(1)}s · ~{report.estimatedTokensUsed} ток.
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Expandable Probe List (React Bits Pro List1) */}
      <div className={rb.panel}>
        <div className={rb.panelHead}>
          <span className={rb.frameTitle}>
            Результати зондів ({report.checks.length})
          </span>
          <span className={cx(rb.typeLabelSm, rb.text3)}>Натисніть на рядок для доказів JSON</span>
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
                      'group w-full cursor-pointer px-4 hover:bg-neutral-900/4 dark:hover:bg-neutral-100/4',
                    )}
                  >
                    <HugeiconsIcon
                      icon={sm.icon}
                      size={16}
                      strokeWidth={1.8}
                      aria-hidden="true"
                      className={cx(sm.cls, 'shrink-0')}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={cx(rb.typeLabel, rb.text1)}>{ch.name}</span>
                        <span className={cx(rb.badge, sm.badge, 'uppercase')}>{ch.status}</span>
                      </div>
                      <p className={cx(rb.typeBodySm, rb.text3, 'truncate')}>{ch.summary}</p>
                    </div>
                    <span className={cx(rb.typeLabelSm, rb.text2, 'shrink-0')}>
                      {ch.score}/{ch.maxScore}
                    </span>
                    <HugeiconsIcon
                      icon={ArrowRight01Icon}
                      size={14}
                      strokeWidth={1.8}
                      aria-hidden="true"
                      className={rb.disclosureCaret}
                    />
                  </button>

                  {isOpen && (
                    <div className={cx(rb.ruleTop, 'bg-neutral-50/70 px-4 py-3 dark:bg-neutral-900/60')}>
                      <p className={cx(rb.typeBodySm, rb.text2, 'mb-2')}>{ch.summary}</p>
                      {ch.evidence && (
                        <pre className="overflow-x-auto rounded-[var(--rb-r-sm,6px)] border border-neutral-900/10 bg-white p-3 font-mono text-[11px] leading-relaxed text-neutral-800 dark:border-neutral-100/12 dark:bg-neutral-950 dark:text-emerald-300/90">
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

      {/* Delete Confirmation Modal (React Bits Pro AppDialog1) */}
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
              aria-labelledby="delete-report-title"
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
                  <h3 id="delete-report-title" className={cx(rb.typeHeadingXs, rb.text1)}>
                    Видалити аудит із бази?
                  </h3>
                  <p className={cx(rb.typeBodySm, rb.text2)}>
                    Звіт для <span className="font-mono font-medium">{report.domain}</span> ({report.model}) буде видалено з бази репутації.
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
                  {deleting ? 'Видалення...' : 'Видалити звіт'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
