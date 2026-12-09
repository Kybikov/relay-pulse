import React from 'react'
import type { Verdict } from '@/types'

interface ScoreGaugeProps {
  score: number
  verdict: Verdict
}

export const ScoreGauge: React.FC<ScoreGaugeProps> = ({ score, verdict }) => {
  const radius = 52
  const circumference = 2 * Math.PI * radius
  const clamped = Math.max(0, Math.min(100, score))
  const offset = circumference - (clamped / 100) * circumference

  const color =
    verdict === 'TRUSTED'
      ? '#10b981'
      : verdict === 'CAUTION'
        ? '#f59e0b'
        : '#ef4444'

  const label =
    verdict === 'TRUSTED'
      ? 'TRUSTED'
      : verdict === 'CAUTION'
        ? 'CAUTION'
        : 'HIGH RISK'

  return (
    <div className="relative flex flex-col items-center justify-center">
      <svg className="h-36 w-36 -rotate-90" viewBox="0 0 128 128">
        <circle
          cx="64"
          cy="64"
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.08)"
          strokeWidth="10"
        />
        <circle
          cx="64"
          cy="64"
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="transition-all duration-700 ease-out"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-3xl font-bold tracking-tight text-white">{clamped}</span>
        <span className="text-[10px] font-semibold tracking-widest uppercase" style={{ color }}>
          {label}
        </span>
      </div>
    </div>
  )
}
