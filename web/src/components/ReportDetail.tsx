import React, { useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  ShieldAlert,
  SkipForward,
  Trash2,
} from 'lucide-react'
import type { AuditReport, CheckStatus } from '@/types'
import { ScoreGauge } from './ScoreGauge'

interface ReportDetailProps {
  report: AuditReport
  onDelete?: (id: string) => void
}

const statusIcon = (status: CheckStatus) => {
  switch (status) {
    case 'pass':
      return <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
    case 'warn':
      return <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
    case 'fail':
      return <ShieldAlert className="h-4 w-4 text-rose-400 shrink-0" />
    default:
      return <SkipForward className="h-4 w-4 text-zinc-500 shrink-0" />
  }
}

const statusPillClass = (status: CheckStatus) => {
  switch (status) {
    case 'pass':
      return 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
    case 'warn':
      return 'bg-amber-500/10 text-amber-300 border-amber-500/30'
    case 'fail':
      return 'bg-rose-500/10 text-rose-300 border-rose-500/30'
    default:
      return 'bg-zinc-800/70 text-zinc-400 border-zinc-700'
  }
}

export const ReportDetail: React.FC<ReportDetailProps> = ({ report, onDelete }) => {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})

  const toggle = (id: string) => setExpanded((prev) => ({ ...prev, [id]: !prev[id] }))

  return (
    <div className="rounded-2xl border border-white/10 bg-zinc-950/80 p-6 backdrop-blur-xl shadow-2xl space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between border-b border-white/10 pb-6">
        <div className="flex items-center gap-6">
          <ScoreGauge score={report.trustScore} verdict={report.verdict} />
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-bold text-white">{report.domain}</h2>
              <span className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-xs font-mono text-zinc-300">
                {report.model}
              </span>
              <span className="rounded-md border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-xs uppercase text-cyan-300">
                {report.format} · {report.mode}
              </span>
            </div>
            <p className="text-sm text-zinc-400 max-w-2xl">{report.summary}</p>
            <div className="flex flex-wrap gap-4 pt-1 text-xs text-zinc-400">
              <span>
                Вік домену:{' '}
                <strong className="text-zinc-200">
                  {report.domainAgeDays != null ? `${report.domainAgeDays} дн.` : 'н/д'}
                </strong>
              </span>
              <span>
                Надлишок токенів:{' '}
                <strong className={report.tokenSurplusMax > 50 ? 'text-rose-400' : 'text-emerald-400'}>
                  +{report.tokenSurplusMax}
                </strong>
              </span>
              <span>
                Медіана latency:{' '}
                <strong className="text-zinc-200">
                  {report.medianLatencyMs} ms (CV {report.latencyCv.toFixed(2)})
                </strong>
              </span>
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" />
                {(report.durationMs / 1000).toFixed(1)}s · ~{report.estimatedTokensUsed} токенів
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={`/api/providers/${report.id}/export?format=md`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-white/10 transition"
          >
            <Download className="h-3.5 w-3.5" />
            Markdown
          </a>
          <a
            href={`/api/providers/${report.id}/export?format=json`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-white/10 transition"
          >
            <Download className="h-3.5 w-3.5" />
            JSON
          </a>
          {onDelete && (
            <button
              type="button"
              onClick={() => onDelete(report.id)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/20 transition cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Видалити
            </button>
          )}
        </div>
      </div>

      {/* Category breakdown */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {report.categoryScores.map((cat) => {
          const pct = cat.maxScore > 0 ? Math.round((cat.score / cat.maxScore) * 100) : 0
          return (
            <div
              key={cat.category}
              className="rounded-xl border border-white/10 bg-black/40 p-3.5 space-y-2"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-400 font-medium">{cat.label}</span>
                <span className="font-mono font-semibold text-white">
                  {cat.score}/{cat.maxScore}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    pct >= 80 ? 'bg-emerald-400' : pct >= 50 ? 'bg-amber-400' : 'bg-rose-400'
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>
          )
        })}
      </div>

      {/* Individual Checks */}
      <div className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
          Детальні результати зондів ({report.checks.length})
        </h3>
        <div className="divide-y divide-white/10 rounded-xl border border-white/10 bg-black/30 overflow-hidden">
          {report.checks.map((ch) => {
            const isOpen = !!expanded[ch.id]
            return (
              <div key={ch.id} className="transition hover:bg-white/[0.02]">
                <button
                  type="button"
                  onClick={() => toggle(ch.id)}
                  className="flex w-full items-center justify-between gap-4 px-4 py-3 text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {statusIcon(ch.status)}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-zinc-100">{ch.name}</span>
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-mono uppercase ${statusPillClass(
                            ch.status
                          )}`}
                        >
                          {ch.status}
                        </span>
                      </div>
                      <p className="text-xs text-zinc-400 truncate mt-0.5">{ch.summary}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-xs font-mono text-zinc-300">
                      {ch.score}/{ch.maxScore}
                    </span>
                    {isOpen ? (
                      <ChevronDown className="h-4 w-4 text-zinc-500" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-zinc-500" />
                    )}
                  </div>
                </button>
                {isOpen && (
                  <div className="border-t border-white/5 bg-black/50 px-4 py-3 text-xs space-y-2">
                    <p className="text-zinc-300">{ch.summary}</p>
                    {ch.evidence && (
                      <pre className="overflow-x-auto rounded-lg border border-white/10 bg-zinc-950 p-3 font-mono text-[11px] text-emerald-300/90">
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
  )
}
