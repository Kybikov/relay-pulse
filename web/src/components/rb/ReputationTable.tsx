import React from 'react'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  Alert02Icon,
  ArrowDown01Icon,
  ArrowUp01Icon,
  Cancel01Icon,
  CancelCircleIcon,
  CheckmarkCircle02Icon,
  Database02Icon,
  Search01Icon,
  UnfoldMoreIcon,
} from '@hugeicons/core-free-icons'
import type { AuditReport, ProviderSummary, Verdict } from '@/types'
import { cx, rb } from './tokens'

interface ReputationTableProps {
  providers: ProviderSummary[]
  reports: AuditReport[]
  query: string
  verdictFilter: string
  sortBy: string
  onQueryChange: (q: string) => void
  onVerdictChange: (v: string) => void
  onSortChange: (s: string) => void
  onSelectReport: (id: string) => void
  selectedReportId?: string
}

const VERDICT_FILTERS = [
  { id: 'ALL', label: 'Усі' },
  { id: 'TRUSTED', label: 'Trusted' },
  { id: 'CAUTION', label: 'Caution' },
  { id: 'HIGH_RISK', label: 'High Risk' },
]

const renderVerdictBadge = (v: Verdict) => {
  switch (v) {
    case 'TRUSTED':
      return (
        <span className={cx(rb.badge, rb.badgeOk)}>
          <HugeiconsIcon icon={CheckmarkCircle02Icon} size={12} strokeWidth={2} />
          Trusted
        </span>
      )
    case 'CAUTION':
      return (
        <span className={cx(rb.badge, rb.badgeWarn)}>
          <HugeiconsIcon icon={Alert02Icon} size={12} strokeWidth={2} />
          Caution
        </span>
      )
    default:
      return (
        <span className={cx(rb.badge, rb.badgeFail)}>
          <HugeiconsIcon icon={CancelCircleIcon} size={12} strokeWidth={2} />
          High Risk
        </span>
      )
  }
}

export const ReputationTable: React.FC<ReputationTableProps> = ({
  providers,
  reports,
  query,
  verdictFilter,
  sortBy,
  onQueryChange,
  onVerdictChange,
  onSortChange,
  onSelectReport,
  selectedReportId,
}) => {
  const toggleScoreSort = () => {
    onSortChange(sortBy === 'score_desc' ? 'score_asc' : 'score_desc')
  }

  return (
    <div className="space-y-3">
      <div className={rb.panel}>
        {/* Toolbar Head (DataTable1) */}
        <div className={cx(rb.panelHead, 'flex-wrap py-2.5')}>
          <div className="flex items-center gap-2">
            <HugeiconsIcon icon={Database02Icon} size={16} strokeWidth={1.8} className={rb.text2} />
            <span className={rb.frameTitle}>База репутації</span>
            <span className={cx(rb.badge, rb.badgeNeutral)}>{providers.length} сервісів</span>
            <span className={cx(rb.badge, rb.badgeNeutral)}>{reports.length} аудитів</span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className={cx(rb.inputBox, rb.fieldSm, 'w-44 sm:w-48')}>
              <span data-affix className={rb.inputAffix}>
                <HugeiconsIcon icon={Search01Icon} size={13} strokeWidth={1.8} />
              </span>
              <input
                type="search"
                value={query}
                onChange={(e) => onQueryChange(e.target.value)}
                placeholder="Домен, модель, прапор..."
                className={cx(rb.inputControl, 'text-[12px]')}
              />
              {query && (
                <span data-affix className={rb.inputAffix}>
                  <button
                    type="button"
                    onClick={() => onQueryChange('')}
                    aria-label="Очистити пошук"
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
                onClick={() => onVerdictChange(vf.id)}
                className={rb.chip}
              >
                {vf.label}
              </button>
            ))}
          </div>
        </div>

        {/* Data Table Body or EmptyState2 */}
        <div className={rb.panelBody}>
          {providers.length === 0 ? (
            <div className="px-6 py-10 text-center">
              <HugeiconsIcon
                icon={Search01Icon}
                size={18}
                strokeWidth={1.8}
                className={cx(rb.text3, 'mx-auto mb-3')}
              />
              <p className={cx(rb.typeHeadingXs, rb.text1)}>
                {query
                  ? `Нічого не знайдено за запитом «${query}»`
                  : 'Немає збережених перевірок за цим фільтром'}
              </p>
              <p className={cx(rb.typeBodySm, rb.text3, 'mx-auto mt-1 max-w-md')}>
                Запустіть аудит на вкладці «Сканер» або скиньте активні фільтри.
              </p>
              {(query || verdictFilter !== 'ALL') && (
                <div className="mt-4 flex justify-center">
                  <button
                    type="button"
                    onClick={() => {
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
                    <th className={rb.tableHead}>Вердикт</th>
                    <th className={rb.tableHead}>
                      <button
                        type="button"
                        data-sorted={sortBy.startsWith('score_') || undefined}
                        onClick={toggleScoreSort}
                        className={rb.sortButton}
                      >
                        <span>Trust Score</span>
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
                    <th className={rb.tableHead}>Надлишок</th>
                    <th className={rb.tableHead}>Вік</th>
                    <th className={rb.tableHead}>Моделі</th>
                    <th className={rb.tableHead}>
                      <button
                        type="button"
                        data-sorted={sortBy === 'recent' || undefined}
                        onClick={() => onSortChange('recent')}
                        className={rb.sortButton}
                      >
                        <span>Перевірено</span>
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {providers.map((p) => {
                    const selected = selectedReportId === p.latestReportId
                    return (
                      <tr
                        key={p.domain}
                        aria-selected={selected}
                        onClick={() => onSelectReport(p.latestReportId)}
                        className={rb.tableRow}
                      >
                        <td className={rb.tableCell}>
                          <div className={cx('font-medium', rb.text1)}>{p.domain}</div>
                          <div className={cx('max-w-[200px] truncate font-mono text-[11px]', rb.text3)}>
                            {p.baseUrl}
                          </div>
                        </td>
                        <td className={rb.tableCell}>{renderVerdictBadge(p.latestVerdict)}</td>
                        <td className={cx(rb.tableCell, 'font-mono tabular-nums')}>
                          <span className="font-semibold">{p.avgTrustScore}</span>
                          <span className={rb.text3}>/100</span>
                          <span className={cx('ms-1.5 text-[11px]', rb.text3)}>({p.checkCount}×)</span>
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
                          <div className="flex flex-wrap gap-1">
                            {(p.modelsTested || [p.latestModel]).slice(0, 2).map((m) => (
                              <span key={m} className={cx(rb.badge, rb.badgeNeutral, 'font-mono')}>
                                {m}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className={cx(rb.tableCell, 'tabular-nums', rb.text3)}>
                          {new Date(p.lastCheckedAt).toLocaleString('uk-UA')}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Recent Runs Chips */}
      {reports.length > 1 && (
        <div className="flex flex-wrap items-center gap-1.5 px-1">
          <span className={cx(rb.typeLabelSm, rb.text3, 'me-1')}>Останні прогони:</span>
          {reports.slice(0, 10).map((r) => (
            <button
              key={r.id}
              type="button"
              aria-pressed={selectedReportId === r.id}
              onClick={() => onSelectReport(r.id)}
              className={rb.chip}
            >
              <span className="font-medium">{r.domain}</span>
              <span className={cx('font-mono', rb.text3)}>{r.model}</span>
              <span className="font-mono font-semibold">{r.trustScore}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
