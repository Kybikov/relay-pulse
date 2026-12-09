import React, { useMemo, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { HugeiconsIcon } from '@hugeicons/react'
import { Cancel01Icon, CpuIcon, PlayIcon, Search01Icon } from '@hugeicons/core-free-icons'
import { groupModelsByFamily } from '@/lib/models'
import { sfx } from '@/lib/sound'
import { cx, EASE, rb } from './tokens'

interface ModelsCatalogModalProps {
  open: boolean
  domain: string
  models: string[]
  canQuickTest?: boolean
  onClose: () => void
  onTestModel?: (model: string) => void
}

export const ModelsCatalogModal: React.FC<ModelsCatalogModalProps> = ({
  open,
  domain,
  models,
  canQuickTest,
  onClose,
  onTestModel,
}) => {
  const [search, setSearch] = useState('')
  const reduce = useReducedMotion()

  const groups = useMemo(() => {
    const q = search.trim().toLowerCase()
    const filtered = models.filter((m) => !q || m.toLowerCase().includes(q))
    return groupModelsByFamily(filtered)
  }, [models, search])

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={reduce ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={reduce ? undefined : { opacity: 0 }}
          transition={{ duration: 0.14, ease: EASE }}
          onClick={onClose}
          className={cx(rb.backdrop, 'fixed inset-0 z-50 flex items-center justify-center p-4')}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={`Моделі ${domain}`}
            initial={reduce ? false : { opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={reduce ? undefined : { opacity: 0, scale: 0.97 }}
            transition={{ duration: 0.16, ease: EASE }}
            onClick={(e) => e.stopPropagation()}
            className={cx(rb.dialogShell, 'w-full max-w-2xl')}
          >
            <div className={rb.dialogCard}>
              <div className={cx(rb.ruleBottom, 'flex items-center justify-between gap-3 px-4 py-3')}>
                <div className="flex min-w-0 items-center gap-2">
                  <HugeiconsIcon icon={CpuIcon} size={16} strokeWidth={1.8} className={rb.text2} />
                  <h3 className={cx(rb.typeHeadingXs, rb.text1, 'truncate')}>{domain}</h3>
                  <span className={cx(rb.badge, rb.badgeNeutral)}>{models.length} моделей</span>
                </div>
                <button
                  type="button"
                  aria-label="Закрити"
                  onClick={() => {
                    sfx.click()
                    onClose()
                  }}
                  className={cx(rb.ghostButton, rb.iconButtonSm)}
                >
                  <HugeiconsIcon icon={Cancel01Icon} size={14} strokeWidth={1.8} />
                </button>
              </div>

              <div className="p-3 space-y-3">
                <div className={cx(rb.inputBox, rb.fieldMd)}>
                  <span data-affix className={rb.inputAffix}>
                    <HugeiconsIcon icon={Search01Icon} size={14} strokeWidth={1.8} />
                  </span>
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Фільтр моделей (claude, gpt, gemini, grok...)"
                    className={cx(rb.inputControl, 'font-mono text-[12px]')}
                  />
                </div>

                {groups.length === 0 ? (
                  <p className={cx(rb.typeBodySm, rb.text3, 'py-6 text-center')}>
                    Моделі не знайдено.
                  </p>
                ) : (
                  <div className="max-h-[52vh] space-y-3 overflow-y-auto pe-1">
                    {groups.map((grp) => (
                      <div key={grp.family} className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className={cx(rb.typeLabelSm, rb.text3, 'uppercase tracking-wider')}>
                            {grp.family}
                          </span>
                          <span className={cx(rb.badge, rb.badgeNeutral)}>{grp.models.length}</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {grp.models.map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => {
                                if (!onTestModel) return
                                sfx.click()
                                onTestModel(m)
                                onClose()
                              }}
                              title={
                                canQuickTest
                                  ? 'Натисніть, щоб перевірити цю модель'
                                  : 'Модель зі списку провайдера'
                              }
                              className={cx(
                                rb.chip,
                                'h-6 px-2 font-mono text-[11px]',
                                !onTestModel && 'cursor-default',
                              )}
                            >
                              <span>{m}</span>
                              {canQuickTest && (
                                <HugeiconsIcon
                                  icon={PlayIcon}
                                  size={10}
                                  strokeWidth={2}
                                  className={rb.text3}
                                />
                              )}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
