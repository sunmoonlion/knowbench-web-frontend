import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import type { ModelChoices, ModelRow } from '../api/formal-expert-preparation'

function same(a: ModelChoices, b: ModelChoices) {
  return (['executor', 'reviewer'] as const).every(
    (role) =>
      a[role]?.model === b[role]?.model && a[role]?.credential_id === b[role]?.credential_id,
  )
}
type Option = ModelRow['options'][number]
function label(item: Option) {
  return [item.model, item.connection_name, item.credential_id.slice(-6)].join(' · ')
}
export function TaskModels({
  rows,
  saved,
  draft,
  locked,
  setDraft,
  onApply,
}: {
  rows: ModelRow[]
  saved: ModelChoices
  draft: ModelChoices | null
  locked: boolean
  setDraft: (choices: ModelChoices | null) => void
  onApply: (choices: ModelChoices) => void
}) {
  const t = useTranslations('formalIntake.models')
  const [open, expand] = useState(false)
  const pending = draft ?? saved
  const adjustable = rows.some((row) => row.options.length > 1 || !!row.issue || saved[row.role])
  if (!rows.length) return null
  return (
    <fieldset
      disabled={locked}
      className="min-w-0 space-y-2 rounded-lg border p-3 text-sm [overflow-wrap:anywhere]"
    >
      <legend className="px-1 font-medium">{t('title')}</legend>
      {rows.map((row) => {
        const role = row.role
        const chosen = pending[role]
        const index = row.options.findIndex(
          (q) => q.credential_id === chosen?.credential_id && q.model === chosen.model,
        )
        const model = chosen ? row.options[index] : row.inherited
        return (
          <div key={role} className="min-w-0 space-y-1">
            <p>
              <strong>{t(role)}</strong> · {t(chosen ? 'task' : row.inherited_source)} ·{' '}
              {model ? label(model) : t('unavailable')}
            </p>
            {model && <p>{t('payer', { amount: model.maximum, recipient: model.destination })}</p>}
            {row.issue && !draft && (
              <p role="alert">
                {t(
                  [
                    'family_unverified',
                    'different_family_unavailable',
                    'producer_unknown',
                    'reviewer_unknown',
                  ].includes(row.issue)
                    ? 'independence'
                    : row.issue === 'executor_required'
                      ? 'executorFirst'
                      : row.issue === 'account_required'
                        ? 'choose'
                        : row.issue === 'price_missing'
                          ? 'unpriced'
                          : 'expired',
                )}
              </p>
            )}
            {open && (row.options.length > 1 || row.issue || chosen) && (
              <label className="block space-y-1">
                <span>{t('choice', { role: t(role) })}</span>
                <select
                  className="bg-background min-h-11 w-full max-w-full min-w-0 rounded-md border px-2 text-base"
                  value={chosen ? (index < 0 ? 'missing' : String(index)) : ''}
                  onChange={(e) => {
                    const next = { ...pending }
                    if (!e.target.value) delete next[role]
                    else {
                      const item = row.options[Number(e.target.value)]
                      if (!item) return
                      next[role] = { credential_id: item.credential_id, model: item.model }
                    }
                    setDraft(same(saved, next) ? null : next)
                  }}
                >
                  <option value="">
                    {t('inherit')}
                    {row.inherited ? ' · ' + label(row.inherited) : ''}
                  </option>
                  {chosen && index < 0 && (
                    <option disabled value="missing">
                      {t('unavailable')}
                    </option>
                  )}
                  {row.options.map((q, i) => (
                    <option key={q.credential_id + '/' + q.model} value={i}>
                      {label(q)} · ¥{q.maximum}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        )
      })}
      {adjustable && (
        <Button type="button" variant="outline" aria-expanded={open} onClick={() => expand(!open)}>
          {t(open ? 'collapse' : 'adjust')}
        </Button>
      )}
      {draft && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="status" className="w-full">
            {t('outdated')}
          </p>
          <Button type="button" onClick={() => onApply(draft)}>
            {t('reprice')}
          </Button>
          <Button type="button" variant="outline" onClick={() => setDraft(null)}>
            {t('discard')}
          </Button>
        </div>
      )}
    </fieldset>
  )
}
