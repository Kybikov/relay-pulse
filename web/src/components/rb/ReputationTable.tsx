import React, { useState } from 'react'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  Alert02Icon,
  ArrowDown01Icon,
  ArrowRight01Icon,
  ArrowUp01Icon,
  Cancel01Icon,
  CancelCircleIcon,
  CheckmarkCircle02Icon,
  Database02Icon,
  LockIcon,
  RepeatIcon,
  Search01Icon,
  UnfoldMoreIcon,
} from '@hugeicons/core-free-icons'
import { sfx } from '@/lib/sound'
import { ModelsCatalogModal } from './ModelsCatalogModal'
import type { AuditReport, ProviderSummary, Verdict } from '@/types'
import { cx, rb } from './tokens'

interface ReputationTableProps {
  providers: ProviderSummary[]
  reports: AuditReport[]
  savedDomains: Set<string>
  query: string
  verdictFilter: string
  sortBy: string
  onQueryChange: (q: string) => void
  onVerdictChange: (v: string) => void
  onSortChange: (s: string) => void
  onSelectReport: (id: string) => void
  onRetestProvider: (baseUrl: string, model?: string) => void
  selectedReportId?: string
}

const VERDICT_FILTERS = [
  { id: 'ALL', label: 'Усі' },
  { id: 'TRUSTED', label: 'Trusted' },
  { id: 'CAUTION', label: 'Caution' },
  { id: 'HIGH_RISK', label: 'High Risk' },
]

const renderVerdictBadge = (v: Verdict, score?: number) => {
  const isScored = v === 'TRUSTED' || v === 'CAUTION' || v === 'HIGH_RISK'
  const txt = isScored && score != null ? `${score}/100` : v === 'UNVERIFIED' ? '— / не перевірено' : v
  switch (v) {
    case 'TRUSTED':
      return (
        <span className={cx(rb.badge, rb.badgeOk)}>
          <HugeiconsIcon icon={CheckmarkCircle02Icon} size={12} strokeWidth={2} />
          {txt}
        </span>
      )
    case 'CAUTION':
      return (
        <span className={cx(rb.badge, rb.badgeWarn)}>
          <HugeiconsIcon icon={Alert02Icon} size={12} strokeWidth={2} />
          {txt}
        </span>
      )
    case 'UNVERIFIED':
      return (
        <span className={cx(rb.badge, rb.badgeNeutral)}>
          {txt}
        </span>
      )
    default:
      return (
        <span className={cx(rb.badge, rb.badgeFail)}>
          <HugeiconsIcon icon={CancelCircleIcon} size={12} strokeWidth={2} />
          {txt}
        </span>
      )
  }
}

export const ReputationTable: React.FC<ReputationTableProps> = ({
  providers,
  reports,
  savedDomains,
  query,
  verdictFilter,
  sortBy,
  onQueryChange,
  onVerdictChange,
  onSortChange,
  onSelectReport,
  onRetestProvider,
  selectedReportId,
}) => {
  const [expandedProvider, setExpandedProvider] = useState<Record<string, boolean>>({})
  const [catalogTarget, setCatalogTarget] = useState<{ domain: string; baseUrl: string; models: string[] } | null>(null)

  const toggleScoreSort = () => {
    sfx.click()
    onSortChange(sortBy === 'score_desc' ? 'score_asc' : 'score_desc')
  }

  return (
    <div className="space-y-3">
      <div className={rb.panel}>
        <div className={cx(rb.panelHead, 'flex-wrap py-2.5')}>
          <div className="flex items-center gap-2">
            <HugeiconsIcon icon={Database02Icon} size={16} strokeWidth={1.8} className={rb.text2} />
            <span className={rb.frameTitle}>Довідник провайдерів</span>
            <span className={cx(rb.badge, rb.badgeNeutral)}>{providers.length}</span>
            <span className={cx(rb.badge, rb.badgeNeutral)}>{reports.length} аудитів</span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className={cx(rb.inputBox, rb.fieldSm, 'w-44 sm:w-52')}>
              <span data-affix className={rb.inputAffix}>
                <HugeiconsIcon icon={Search01Icon} size={13} strokeWidth={1.8} />
              </span>
              <input
                type="search"
                value={query}
                onChange={(e) => onQueryChange(e.target.value)}
                placeholder="Домен, модель..."
                className={cx(rb.inputControl, 'text-[12px]')}
              />
              {query && (
                <span data-affix className={rb.inputAffix}>
                  <button
                    type="button"
                    onClick={() => onQueryChange('')}
                    aria-label="Очистити"
                    className={cx(rb.ghostButton, 'size-5 rounded-[var(--rb-r-xs,4px)]')}
                  >
                    <HugeiconsIcon icon={Cancel01Icon} size={12} strokeWidth={1.8} />
                  </button>
                </span>
              )}
            </div>

            {VERDICT_FILTERS.map((vf) => (
              <button
                key={vf.id}
                type="button"
                aria-pressed={verdictFilter === vf.id}
                onClick={() => {
                  sfx.click()
                  onVerdictChange(vf.id)
                }}
                className={rb.chip}
              >
                {vf.label}
              </button>
            ))}
          </div>
        </div>

        <div className={rb.panelBody}>
          {providers.length === 0 ? (
            <div className="px-6 py-10 text-center">
              <HugeiconsIcon icon={Search01Icon} size={18} strokeWidth={1.8} className={cx(rb.text3, 'mx-auto mb-3')} />
              <p className={cx(rb.typeHeadingXs, rb.text1)}>
                {query ? `Нічого не знайдено за запитом «${query}»` : 'Поки немає перевірок за цим фільтром'}
              </p>
              {(query || verdictFilter !== 'ALL') && (
                <div className="mt-4 flex justify-center">
                  <button
                    type="button"
                    onClick={() => {
                      sfx.click()
                      onQueryChange('')
                      onVerdictChange('ALL')
                    }}
                    className={cx(rb.secondaryButton, rb.buttonSm)}
                  >
                    Скинути фільтри
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className={rb.table}>
                <thead>
                  <tr>
                    <th className={rb.tableHead}>Провайдер</th>
                    <th className={rb.tableHead}>
                      <button
                        type="button"
                        data-sorted={sortBy.startsWith('score_') || undefined}
                        onClick={toggleScoreSort}
                        className={rb.sortButton}
                      >
                        <span>Загальний бал</span>
                        <HugeiconsIcon
                          icon={
                            sortBy === 'score_desc'
                              ? ArrowDown01Icon
                              : sortBy === 'score_asc'
                                ? ArrowUp01Icon
                                : UnfoldMoreIcon
                          }
                          size={12}
                          strokeWidth={1.8}
                        />
                      </button>
                    </th>
                    <th className={rb.tableHead}>Протоколи</th>
                    <th className={rb.tableHead}>Моделі</th>
                    <th className={rb.tableHead}>Надлишок</th>
                    <th className={rb.tableHead}>Вік</th>
                    <th className={rb.tableHead}>Дії</th>
                  </tr>
                </thead>
                <tbody>
                  {providers.map((p) => {
                    const isOpen = !!expandedProvider[p.domain]
                    const totalModels = p.availableModelsCount || p.availableModels?.length || p.modelsTested?.length || 0
                    const hasKey = savedDomains.has(p.domain.toLowerCase())
                    const protos = p.protocolSupport
                    const modelScores = p.modelScores || []

                    return (
                      <React.Fragment key={p.domain}>
                        <tr
                          aria-expanded={isOpen}
                          onClick={() => {
                            sfx.click()
                            setExpandedProvider((prev) => ({ ...prev, [p.domain]: !prev[p.domain] }))
                          }}
                          className={rb.tableRow}
                        >
                          <td className={rb.tableCell}>
                            <div className="flex items-center gap-2">
                              <HugeiconsIcon
                                icon={ArrowRight01Icon}
                                size={13}
                                strokeWidth={1.8}
                                className={cx(rb.text3, 'transition-transform duration-150', isOpen && 'rotate-90')}
                              />
                              <div>
                                <div className="flex items-center gap-1.5">
                                  <span className={cx('font-medium', rb.text1)}>{p.domain}</span>
                                  {hasKey && (
                                    <span className={cx(rb.badge, rb.badgeOk)} title="Ключ збережено у браузері">
                                      <HugeiconsIcon icon={LockIcon} size={10} strokeWidth={2} />
                                      Ключ
                                    </span>
                                  )}
                                </div>
                                <div className={cx('max-w-[190px] truncate font-mono text-[11px]', rb.text3)}>
                                  {p.baseUrl}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className={rb.tableCell}>
                            <div className="flex items-center gap-1.5">
                              {renderVerdictBadge(p.latestVerdict, p.avgTrustScore)}
                              <span className={cx('text-[11px]', rb.text3)}>({p.checkCount}×)</span>
                            </div>
                          </td>
                          <td className={rb.tableCell}>
                            <div className="flex flex-wrap gap-1">
                              <span className={cx(rb.badge, protos?.anthropic ? rb.badgeOk : rb.badgeNeutral)}>
                                Anth {protos?.anthropic ? '✓' : '✗'}
                              </span>
                              <span className={cx(rb.badge, protos?.openai ? rb.badgeOk : rb.badgeNeutral)}>
                                OAI {protos?.openai ? '✓' : '✗'}
                              </span>
                              <span className={cx(rb.badge, protos?.gemini ? rb.badgeOk : rb.badgeNeutral)}>
                                Gem {protos?.gemini ? '✓' : '✗'}
                              </span>
                            </div>
                          </td>
                          <td className={rb.tableCell}>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                sfx.click()
                                setCatalogTarget({
                                  domain: p.domain,
                                  baseUrl: p.baseUrl,
                                  models: p.availableModels?.length ? p.availableModels : p.modelsTested || [p.latestModel],
                                })
                              }}
                              className={cx(rb.chip, 'h-6 px-2 text-[11px]')}
                            >
                              {totalModels} моделей
                            </button>
                          </td>
                          <td className={cx(rb.tableCell, 'font-mono tabular-nums')}>
                            <span
                              className={
                                p.maxTokenSurplus > 50
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                              }
                            >
                              +{p.maxTokenSurplus}
                            </span>
                          </td>
                          <td className={cx(rb.tableCell, 'tabular-nums', rb.text2)}>
                            {p.domainAgeDays != null ? `${p.domainAgeDays} дн.` : '—'}
                          </td>
                          <td className={rb.tableCell}>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  sfx.click()
                                  onSelectReport(p.latestReportId)
                                }}
                                className={cx(rb.secondaryButton, rb.buttonXs)}
                              >
                                Звіт
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  sfx.click()
                                  onRetestProvider(p.baseUrl)
                                }}
                                title="Повторити перевірку з іншою моделлю"
                                className={cx(rb.ghostButton, rb.buttonXs)}
                              >
                                <HugeiconsIcon icon={RepeatIcon} size={12} strokeWidth={1.8} />
                              </button>
                            </div>
                          </td>
                        </tr>

                        {/* Per-Model Reputation Breakdown */}
                        {isOpen && (
                          <tr>
                            <td colSpan={7} className="bg-neutral-50/70 px-6 py-3 dark:bg-neutral-900/60">
                              <div className="space-y-2">
                                <div className="flex items-center justify-between">
                                  <span className={cx(rb.typeLabelSm, rb.text3, 'uppercase tracking-wider')}>
                                    Репутація кожної моделі на {p.domain}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      sfx.click()
                                      onRetestProvider(p.baseUrl)
                                    }}
                                    className={cx(rb.secondaryButton, rb.buttonXs)}
                                  >
                                    + Перевірити ще модель
                                  </button>
                                </div>

                                <div className="flex flex-wrap gap-2">
                                  {modelScores.length > 0 ? (
                                    modelScores.map((ms) => (
                                      <button
                                        key={ms.model}
                                        type="button"
                                        onClick={() => {
                                          sfx.click()
                                          onSelectReport(ms.latestReportId)
                                        }}
                                        aria-pressed={selectedReportId === ms.latestReportId}
                                        className={cx(rb.chip, 'h-auto py-1.5 px-2.5 flex-col items-start gap-0.5')}
                                      >
                                        <div className="flex items-center gap-2">
                                          <span className="font-mono text-[12px] font-medium">{ms.model}</span>
                                          {renderVerdictBadge(ms.latestVerdict, ms.latestScore)}
                                        </div>
                                        <div className={cx('flex items-center gap-2 text-[10px]', rb.text3)}>
                                          <span>+{ms.maxTokenSurplus} ток.</span>
                                          <span>{ms.medianLatencyMs} ms</span>
                                          <span>{ms.checkCount}×</span>
                                        </div>
                                      </button>
                                    ))
                                  ) : (
                                    <span className={cx(rb.typeBodySm, rb.text3)}>
                                      Остання модель: {p.latestModel} ({p.latestScore}/100)
                                    </span>
                                  )}
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Models Catalog Modal */}
      <ModelsCatalogModal
        open={Boolean(catalogTarget)}
        domain={catalogTarget?.domain || ''}
        models={catalogTarget?.models || []}
        canQuickTest
        onClose={() => setCatalogTarget(null)}
        onTestModel={(m) => {
          if (catalogTarget) onRetestProvider(catalogTarget.baseUrl, m)
        }}
      />
    </div>
  )
}
