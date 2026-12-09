import React, { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  ArrowDown01Icon,
  CheckListIcon,
  CpuIcon,
  RefreshIcon,
  Search01Icon,
  Tick02Icon,
} from '@hugeicons/core-free-icons'
import { classifyModelFamily } from '@/lib/models'
import { sfx } from '@/lib/sound'
import { cx, rb } from './tokens'

export type ModelScope = 'single' | 'multi' | 'all'

interface ModelPickerProps {
  scope: ModelScope
  value: string
  selectedModels: string[]
  models: string[]
  loading: boolean
  fetchNote?: string | null
  onScopeChange: (scope: ModelScope) => void
  onChange: (model: string) => void
  onSelectedModelsChange: (models: string[]) => void
  onFetch: () => void
}

export const ModelPicker: React.FC<ModelPickerProps> = ({
  scope,
  value,
  selectedModels,
  models,
  loading,
  fetchNote,
  onScopeChange,
  onChange,
  onSelectedModelsChange,
  onFetch,
}) => {
  const [open, setOpen] = useState(false)
  const [filter, setFilter] = useState('')
  const [familyFilter, setFamilyFilter] = useState('ALL')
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
      setFamilyFilter('ALL')
      setActive(0)
      requestAnimationFrame(() => searchRef.current?.focus({ preventScroll: true }))
    }
  }, [open])

  const families = useMemo(() => {
    const set = new Set<string>()
    models.forEach((m) => set.add(classifyModelFamily(m)))
    return ['ALL', ...Array.from(set)]
  }, [models])

  const options = useMemo(() => {
    const q = filter.trim().toLowerCase()
    const base = models.filter((m) => {
      if (familyFilter !== 'ALL' && classifyModelFamily(m) !== familyFilter) return false
      return !q || m.toLowerCase().includes(q)
    })
    const items: { id: string; label: string; hint?: string }[] = []
    if (!q && scope === 'single' && familyFilter === 'ALL') {
      items.push({ id: '', label: 'Auto (визначити з /v1/models)', hint: 'Пріоритет: Sonnet / GPT / перша' })
    }
    for (const m of base) {
      items.push({ id: m, label: m })
    }
    if (q && scope === 'single' && !models.some((m) => m.toLowerCase() === q)) {
      items.push({
        id: filter.trim(),
        label: filter.trim(),
        hint: 'Власна модель',
      })
    }
    return items
  }, [models, filter, familyFilter, scope])

  const toggleMultiModel = (id: string) => {
    if (!id) return
    sfx.click()
    if (selectedModels.includes(id)) {
      onSelectedModelsChange(selectedModels.filter((m) => m !== id))
    } else {
      onSelectedModelsChange([...selectedModels, id])
    }
  }

  const selectAt = (idx: number) => {
    const item = options[idx]
    if (!item) return
    if (scope === 'multi') {
      toggleMultiModel(item.id)
      return
    }
    sfx.click()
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

  const triggerLabel =
    scope === 'all'
      ? models.length > 0
        ? `Усі доступні (${Math.min(models.length, 12)} з ${models.length})`
        : 'Усі доступні (спочатку Фетч)'
      : scope === 'multi'
        ? selectedModels.length > 0
          ? `Обрано моделей: ${selectedModels.length}`
          : 'Оберіть кілька моделей...'
        : value || 'auto (з /v1/models)'

  return (
    <div ref={rootRef} onKeyDown={onKeyDown} className="flex flex-wrap items-center gap-1.5">
      {/* Scope switch: 1 / Декілька / Усі */}
      <div role="radiogroup" aria-label="Режим моделей" className={cx(rb.segmentedTrack, 'h-8')}>
        {(
          [
            { id: 'single', label: '1' },
            { id: 'multi', label: 'Кілька' },
            { id: 'all', label: 'Усі' },
          ] as const
        ).map((s) => (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={scope === s.id}
            onClick={() => {
              sfx.click()
              onScopeChange(s.id)
              if (s.id === 'multi') setOpen(true)
            }}
            className={cx(rb.segment, 'px-2')}
          >
            {s.label}
          </button>
        ))}
      </div>

      {/* Picker trigger */}
      <div className="relative min-w-[200px] flex-1">
        <button
          type="button"
          aria-haspopup="listbox"
          aria-expanded={open}
          disabled={scope === 'all'}
          onClick={() => {
            sfx.click()
            setOpen((o) => !o)
          }}
          className={cx(rb.selectTrigger, 'w-full')}
        >
          <span className="flex min-w-0 items-center gap-2">
            <HugeiconsIcon
              icon={scope === 'multi' ? CheckListIcon : CpuIcon}
              size={14}
              strokeWidth={1.8}
              aria-hidden="true"
              className={cx(rb.text3, 'shrink-0')}
            />
            <span className={cx('truncate font-mono text-[12px]', value || scope !== 'single' ? rb.text1 : rb.text3)}>
              {triggerLabel}
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-1.5">
            {models.length > 0 && (
              <span className={cx(rb.badge, rb.badgeNeutral)}>{models.length}</span>
            )}
            {scope !== 'all' && (
              <HugeiconsIcon
                icon={ArrowDown01Icon}
                size={14}
                strokeWidth={1.8}
                aria-hidden="true"
                className={cx(rb.text3, 'transition-transform duration-150', open && 'rotate-180')}
              />
            )}
          </span>
        </button>

        {open && scope !== 'all' && (
          <div
            role="listbox"
            aria-label="Вибір моделі"
            className={cx(rb.menuPopup, 'absolute left-0 top-full z-50 mt-1.5 w-full min-w-[300px]')}
          >
            <div className="space-y-1.5 p-1">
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
                  placeholder="Пошук або назва моделі..."
                  className={cx(rb.inputControl, 'font-mono text-[12px]')}
                />
              </div>

              {families.length > 2 && (
                <div className="flex flex-wrap gap-1">
                  {families.map((fam) => (
                    <button
                      key={fam}
                      type="button"
                      aria-pressed={familyFilter === fam}
                      onClick={() => {
                        sfx.click()
                        setFamilyFilter(fam)
                      }}
                      className={cx(rb.chip, 'h-5 px-1.5 text-[10px]')}
                    >
                      {fam === 'ALL' ? 'Усі' : fam}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {fetchNote && (
              <div className={cx('px-2.5 py-1 text-[11px]', rb.text3)}>{fetchNote}</div>
            )}

            <div className="max-h-56 overflow-y-auto p-0.5">
              {options.length === 0 ? (
                <div className={cx('px-2.5 py-3 text-center text-[12px]', rb.text3)}>
                  Натисніть «Фетч» або введіть назву моделі вище.
                </div>
              ) : (
                options.map((item, idx) => {
                  const selected =
                    scope === 'multi' ? selectedModels.includes(item.id) : item.id === value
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
                          className="shrink-0 text-emerald-500"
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
        onClick={() => {
          sfx.click()
          onFetch()
        }}
        disabled={loading}
        aria-busy={loading}
        title="Отримати моделі з /v1/models"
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
