import React from 'react'
import { ArrowUpDown, Database, Search, ShieldCheck, ShieldAlert, AlertTriangle } from 'lucide-react'
import type { AuditReport, ProviderSummary, Verdict } from '@/types'

interface LeaderboardProps {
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

const verdictBadge = (v: Verdict) => {
  switch (v) {
    case 'TRUSTED':
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
          <ShieldCheck className="h-3.5 w-3.5" /> Trusted
        </span>
      )
    case 'CAUTION':
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-300">
          <AlertTriangle className="h-3.5 w-3.5" /> Caution
        </span>
      )
    default:
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/15 px-2.5 py-0.5 text-xs font-medium text-rose-300">
          <ShieldAlert className="h-3.5 w-3.5" /> High Risk
        </span>
      )
  }
}

export const Leaderboard: React.FC<LeaderboardProps> = ({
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
  return (
    <div className="rounded-2xl border border-white/10 bg-zinc-950/80 p-6 backdrop-blur-xl shadow-2xl space-y-5">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-2.5">
          <Database className="h-5 w-5 text-cyan-400" />
          <div>
            <h2 className="text-lg font-semibold text-white">База репутації провайдерів</h2>
            <p className="text-xs text-zinc-400">
              Перевірених сервісів: {providers.length} · Всього аудитів: {reports.length} (ключі ніколи не зберігаються)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              placeholder="Пошук домену, моделі, прапору..."
              className="w-60 rounded-lg border border-white/15 bg-black/50 pl-8 pr-3 py-1.5 text-xs text-white placeholder-zinc-500 focus:border-cyan-400/60 focus:outline-none"
            />
          </div>

          <select
            value={verdictFilter}
            onChange={(e) => onVerdictChange(e.target.value)}
            className="rounded-lg border border-white/15 bg-black/50 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-cyan-400/60 focus:outline-none"
          >
            <option value="ALL">Усі вердикти</option>
            <option value="TRUSTED">Trusted</option>
            <option value="CAUTION">Caution</option>
            <option value="HIGH_RISK">High Risk</option>
          </select>

          <button
            type="button"
            onClick={() =>
              onSortChange(sortBy === 'recent' ? 'score_desc' : sortBy === 'score_desc' ? 'score_asc' : 'recent')
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-black/50 px-3 py-1.5 text-xs text-zinc-200 hover:bg-white/10 transition cursor-pointer"
          >
            <ArrowUpDown className="h-3.5 w-3.5 text-cyan-400" />
            {sortBy === 'recent' ? 'Новіші' : sortBy === 'score_desc' ? 'Бал ↓' : 'Бал ↑'}
          </button>
        </div>
      </div>

      {providers.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/10 bg-black/30 py-12 text-center text-sm text-zinc-500">
          Поки що немає збережених перевірок за цим фільтром. Запусти аудит вище, щоб додати провайдера в базу.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-white/10">
          <table className="w-full text-left text-xs">
            <thead className="bg-white/[0.03] text-zinc-400 uppercase tracking-wider text-[10px]">
              <tr>
                <th className="px-4 py-3">Домен / Endpoint</th>
                <th className="px-4 py-3">Вердикт</th>
                <th className="px-4 py-3">Trust Score</th>
                <th className="px-4 py-3">Надлишок токенів</th>
                <th className="px-4 py-3">Вік домену</th>
                <th className="px-4 py-3">Моделі</th>
                <th className="px-4 py-3">Остання перевірка</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10 bg-black/30">
              {providers.map((p) => {
                const isSelected = selectedReportId === p.latestReportId
                return (
                  <tr
                    key={p.domain}
                    onClick={() => onSelectReport(p.latestReportId)}
                    className={`cursor-pointer transition hover:bg-white/[0.04] ${
                      isSelected ? 'bg-cyan-500/10' : ''
                    }`}
                  >
                    <td className="px-4 py-3">
                      <div className="font-semibold text-white">{p.domain}</div>
                      <div className="text-[11px] font-mono text-zinc-500 truncate max-w-[220px]">{p.baseUrl}</div>
                    </td>
                    <td className="px-4 py-3">{verdictBadge(p.latestVerdict)}</td>
                    <td className="px-4 py-3">
                      <span className="font-mono text-sm font-bold text-white">{p.avgTrustScore}</span>
                      <span className="text-zinc-500">/100</span>
                      <span className="ml-1.5 text-[10px] text-zinc-500">({p.checkCount}×)</span>
                    </td>
                    <td className="px-4 py-3 font-mono">
                      <span className={p.maxTokenSurplus > 50 ? 'text-rose-400' : 'text-emerald-400'}>
                        +{p.maxTokenSurplus}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-zinc-300">
                      {p.domainAgeDays != null ? `${p.domainAgeDays} дн.` : '—'}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {(p.modelsTested || [p.latestModel]).slice(0, 2).map((m) => (
                          <span
                            key={m}
                            className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300 border border-white/10"
                          >
                            {m}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-zinc-400">
                      {new Date(p.lastCheckedAt).toLocaleString('uk-UA')}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {reports.length > 1 && (
        <div className="space-y-2 pt-2">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
            Історія окремих прогонів
          </h3>
          <div className="flex flex-wrap gap-2">
            {reports.slice(0, 12).map((r) => (
              <button
                key={r.id}
                type="button"
                onClick={() => onSelectReport(r.id)}
                className={`rounded-lg border px-2.5 py-1.5 text-xs transition cursor-pointer ${
                  selectedReportId === r.id
                    ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200'
                    : 'border-white/10 bg-black/40 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <span className="font-semibold">{r.domain}</span> · {r.model} ·{' '}
                <span className="font-mono">{r.trustScore}/100</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
