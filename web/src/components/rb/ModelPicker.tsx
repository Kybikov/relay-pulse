import React, { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  ArrowDown01Icon,
  CpuIcon,
  RefreshIcon,
  Search01Icon,
  Tick02Icon,
} from '@hugeicons/core-free-icons'
import { cx, rb } from './tokens'

interface ModelPickerProps {
  value: string
  models: string[]
  loading: boolean
  fetchNote?: string | null
  onChange: (model: string) => void
  onFetch: () => void
}

export const ModelPicker: React.FC<ModelPickerProps> = ({
  value,
  models,
  loading,
  fetchNote,
  onChange,
  onFetch,
}) => {
  const [open, setOpen] = useState(false)
  const [filter, setFilter] = useState('')
  const [active, setActive] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open])

  useEffect(() => {
    if (open) {
      setFilter('')
      setActive(0)
      requestAnimationFrame(() => searchRef.current?.focus({ preventScroll: true }))
    }
  }, [open])

  const options = useMemo(() => {
    const q = filter.trim().toLowerCase()
    const base = models.filter((m) => !q || m.toLowerCase().includes(q))
    const items: { id: string; label: string; hint?: string }[] = []
    if (!q) {
      items.push({ id: '', label: 'Auto (визначити автоматично)', hint: 'Sonnet або перша доступна' })
    }
    for (const m of base) {
      items.push({ id: m, label: m })
    }
    if (q && !models.some((m) => m.toLowerCase() === q)) {
      items.push({
        id: filter.trim(),
        label: filter.trim(),
        hint: 'Власна модель',
      })
    }
    return items
  }, [models, filter])

  const selectAt = (idx: number) => {
    const item = options[idx]
    if (!item) return
    onChange(item.id)
    setOpen(false)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!open) return
    if (e.key === 'Escape') {
      e.preventDefault()
      setOpen(false)
    } else if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((i) => (options.length ? (i + 1) % options.length : 0))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((i) => (options.length ? (i - 1 + options.length) % options.length : 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      selectAt(active)
    }
  }

  return (
    <div ref={rootRef} onKeyDown={onKeyDown} className="relative flex items-center gap-1.5">
      <div className="relative min-w-0 flex-1">
        <button
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className={cx(rb.selectTrigger, 'w-full')}
        >
          <span className="flex min-w-0 items-center gap-2">
            <HugeiconsIcon
              icon={CpuIcon}
              size={14}
              strokeWidth={1.8}
              aria-hidden="true"
              className={cx(rb.text3, 'shrink-0')}
            />
            <span className={cx('truncate font-mono text-[12px]', value ? rb.text1 : rb.text3)}>
              {value || 'auto (з /v1/models)'}
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-1.5">
            {models.length > 0 && (
              <span className={cx(rb.badge, rb.badgeNeutral)}>{models.length}</span>
            )}
            <HugeiconsIcon
              icon={ArrowDown01Icon}
              size={14}
              strokeWidth={1.8}
              aria-hidden="true"
              className={cx(rb.text3, 'transition-transform duration-150', open && 'rotate-180')}
            />
          </span>
        </button>

        {open && (
          <div
            role="listbox"
            aria-label="Вибір моделі"
            className={cx(rb.menuPopup, 'absolute left-0 top-full z-40 mt-1.5 w-full min-w-[270px]')}
          >
            <div className="p-1">
              <div className={cx(rb.inputBox, rb.fieldSm)}>
                <span data-affix className={rb.inputAffix}>
                  <HugeiconsIcon icon={Search01Icon} size={13} strokeWidth={1.8} aria-hidden="true" />
                </span>
                <input
                  ref={searchRef}
                  type="text"
                  value={filter}
                  onChange={(e) => {
                    setFilter(e.target.value)
                    setActive(0)
                  }}
                  placeholder="Пошук або введіть свою модель..."
                  className={cx(rb.inputControl, 'font-mono text-[12px]')}
                />
              </div>
            </div>

            {fetchNote && (
              <div className={cx('px-2.5 py-1 text-[11px]', rb.text3)}>{fetchNote}</div>
            )}

            <div className="max-h-56 overflow-y-auto p-0.5">
              {options.length === 0 ? (
                <div className={cx('px-2.5 py-3 text-center text-[12px]', rb.text3)}>
                  Натисніть «Фетч», щоб підтягнути список з /v1/models, або введіть назву вище.
                </div>
              ) : (
                options.map((item, idx) => {
                  const selected = item.id === value
                  return (
                    <button
                      key={`${item.id}-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      data-highlighted={idx === active}
                      onPointerMove={() => setActive(idx)}
                      onClick={() => selectAt(idx)}
                      className={cx(rb.menuItem, 'justify-between')}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-mono text-[12px]">{item.label}</span>
                        {item.hint && (
                          <span className={cx('block truncate text-[11px]', rb.text3)}>
                            {item.hint}
                          </span>
                        )}
                      </span>
                      {selected && (
                        <HugeiconsIcon
                          icon={Tick02Icon}
                          size={14}
                          strokeWidth={2}
                          aria-hidden="true"
                          className="shrink-0"
                        />
                      )}
                    </button>
                  )
                })
              )}
            </div>
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={onFetch}
        disabled={loading}
        aria-busy={loading}
        title="Отримати список моделей з /v1/models"
        className={cx(rb.secondaryButton, rb.buttonMd, 'px-2.5')}
      >
        <HugeiconsIcon
          icon={RefreshIcon}
          size={14}
          strokeWidth={1.8}
          aria-hidden="true"
          className={loading ? 'animate-spin' : undefined}
        />
        <span>{loading ? '...' : 'Фетч'}</span>
      </button>
    </div>
  )
}
