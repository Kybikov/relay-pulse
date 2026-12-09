// Subtle synthesized Web Audio API feedback (zero external audio files)
const STORAGE_KEY = 'relaypulse-sound'

let audioCtx: AudioContext | null = null

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctx) return null
  if (!audioCtx) audioCtx = new Ctx()
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {})
  }
  return audioCtx
}

export function isSoundEnabled(): boolean {
  try {
    const v = localStorage.getItem(STORAGE_KEY)
    return v === null ? true : v === '1'
  } catch {
    return true
  }
}

export function setSoundEnabled(enabled: boolean) {
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0')
  } catch {
    // ignore
  }
}

function tone(freq: number, duration: number, type: OscillatorType = 'sine', gainPeak = 0.045, delay = 0) {
  if (!isSoundEnabled()) return
  const ctx = getCtx()
  if (!ctx) return
  const now = ctx.currentTime + delay
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, now)
  gain.gain.setValueAtTime(0.0001, now)
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.012)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration)
  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.start(now)
  osc.stop(now + duration + 0.02)
}

export const sfx = {
  click() {
    tone(520, 0.045, 'triangle', 0.03)
  },
  wave(toDark: boolean) {
    if (!isSoundEnabled()) return
    const ctx = getCtx()
    if (!ctx) return
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(toDark ? 420 : 280, now)
    osc.frequency.exponentialRampToValueAtTime(toDark ? 210 : 540, now + 0.28)
    gain.gain.setValueAtTime(0.0001, now)
    gain.gain.exponentialRampToValueAtTime(0.05, now + 0.05)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.3)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start(now)
    osc.stop(now + 0.32)
  },
  probe(status: string) {
    if (status === 'pass') tone(740, 0.08, 'sine', 0.03)
    else if (status === 'warn') tone(440, 0.09, 'triangle', 0.03)
    else if (status === 'fail') {
      tone(220, 0.09, 'sawtooth', 0.022, 0)
      tone(185, 0.11, 'sawtooth', 0.022, 0.07)
    } else {
      tone(340, 0.06, 'sine', 0.02)
    }
  },
  verdict(verdict: 'TRUSTED' | 'CAUTION' | 'HIGH_RISK' | 'UNVERIFIED' | 'INVALID_KEY' | 'QUOTA_EXHAUSTED') {
    if (verdict === 'TRUSTED') {
      tone(523.25, 0.14, 'sine', 0.04, 0)
      tone(659.25, 0.16, 'sine', 0.04, 0.08)
      tone(783.99, 0.24, 'sine', 0.045, 0.16)
    } else if (verdict === 'CAUTION' || verdict === 'UNVERIFIED') {
      tone(440, 0.14, 'triangle', 0.035, 0)
      tone(523.25, 0.18, 'triangle', 0.035, 0.1)
    } else {
      tone(246.94, 0.16, 'triangle', 0.045, 0)
      tone(196.0, 0.24, 'triangle', 0.045, 0.12)
    }
  },
}
