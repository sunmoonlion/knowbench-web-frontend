'use client'

import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import type { Review } from '@/contracts/workbench-v2'

import type { ReviewAnswer } from './review-panel'

// Keep all six decimal places through preview and confirmation. The server
// independently recomputes both limits under the original work lock.
function units(value: string) {
  const [whole, fraction = ''] = value.split('.')
  return BigInt(whole + fraction.padEnd(6, '0'))
}
function increased(limit: string, by: string) {
  const scaled = String(units(limit) + units(by)).padStart(7, '0')
  if (scaled.length > 18) return null
  return scaled.slice(0, -6) + '.' + scaled.slice(-6, -4) + scaled.slice(-4).replace(/0+$/, '')
}

export function BudgetReview({
  review,
  disabled,
  onAnswer,
}: {
  review: Review
  disabled: boolean
  onAnswer: (answer: ReviewAnswer) => void
}) {
  const t = useTranslations('expert.review')
  const [amount, setAmount] = useState('')
  const [action, choose] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const budget = review.subject?.budget
  if (!budget || !review.subject?.digest) return <p role="alert">{t('noBudget')}</p>
  const valid = /^\d{1,12}(?:\.\d{1,6})?$/.test(amount) && units(amount) > BigInt(0)
  const limit = valid && budget.limit ? increased(budget.limit, amount) : null
  const segment = valid && budget.segment_limit ? increased(budget.segment_limit, amount) : null
  const change =
    limit && (segment || !budget.segment_limit) ? { limit, segment_limit: segment } : null
  const canRaise = budget.can_increase && !budget.availability_pending
  const choices = review.pending.options.filter(
    (o) =>
      (o.id === 'topup' && canRaise) ||
      (o.id === 'resume_budget' && budget.can_resume) ||
      o.id === 'adjust' ||
      o.id === 'stop',
  )
  const selected = choices.find((o) => o.id === action)
  const separate = review.where.task?.id !== budget.work_id || budget.limit !== budget.segment_limit
  const rows = [
    [t('workLimit'), budget.limit ?? t('noLimit')],
    [t('charged'), budget.used],
    [t('reserved'), budget.reserved],
    ...(separate
      ? [
          [t('segmentLimit'), budget.segment_limit ?? t('noLimit')],
          [t('segmentCharged'), budget.segment_used],
          [t('segmentReserved'), budget.segment_reserved],
        ]
      : []),
    [t('available'), budget.availability_pending ? t('checking') : (budget.left ?? t('noLimit'))],
    [t('required'), budget.required ?? t('checking')],
  ]
  return (
    <div className="space-y-3 text-sm wrap-anywhere">
      <p>{t('workBudget', { id: budget.work_id.slice(0, 8) })}</p>
      <dl className="space-y-1 tabular-nums">
        {rows.map(([label, value]) => (
          <div className="flex flex-wrap justify-between gap-x-2" key={label}>
            <dt>{label}</dt>
            <dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>
      {budget.pending > 0 && <p role="status">{t('outstanding', { count: budget.pending })}</p>}
      {budget.change && <p>{t('savedChange', { note: budget.change })}</p>}
      <p>{review.pending.question}</p>
      {selected ? (
        <div className="space-y-2">
          <p>{selected.consequence}</p>
          {action === 'topup' && (
            <>
              <label className="block">
                {t('topupAmount')}
                <Input
                  value={amount}
                  inputMode="decimal"
                  disabled={disabled}
                  onChange={(event) => setAmount(event.target.value)}
                />
              </label>
              {change ? (
                <p role="status">
                  {t('newBudget', { amount, limit: change.limit })}
                  {separate &&
                    change.segment_limit &&
                    t('newSegment', { limit: change.segment_limit })}
                </p>
              ) : (
                amount && <p role="alert">{t('invalidAmount')}</p>
              )}
              <p className="text-muted-foreground text-xs">{t('onlyHere')}</p>
              <Button
                size="sm"
                disabled={disabled || !change}
                onClick={() => {
                  if (change) onAnswer({ decision: 'topup', amount, answer: change })
                }}
              >
                {t('confirmIncrease')}
              </Button>
            </>
          )}
          {action === 'adjust' && (
            <>
              <label className="block">
                {t('adjustRequest')}
                <Textarea
                  disabled={disabled}
                  value={note}
                  rows={3}
                  maxLength={1000}
                  onChange={(event) => setNote(event.target.value)}
                />
              </label>
              <Button
                size="sm"
                disabled={disabled || !note.trim()}
                onClick={() => onAnswer({ decision: 'adjust', answer: { text: note.trim() } })}
              >
                {t('saveOnly')}
              </Button>
            </>
          )}
          {(action === 'resume_budget' || action === 'stop') && (
            <Button
              size="sm"
              disabled={disabled}
              onClick={() => onAnswer({ decision: selected.id })}
            >
              {action === 'stop' ? t('confirmEnd') : selected.label}
            </Button>
          )}
          <Button
            className="ml-1"
            variant="outline"
            size="sm"
            disabled={disabled}
            onClick={() => {
              choose(null)
              setAmount('')
              setNote('')
            }}
          >
            {t('backToChoices')}
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {choices.map((option) => (
            <Button
              key={option.id}
              size="sm"
              disabled={disabled}
              variant={option.id === 'stop' ? 'outline' : 'default'}
              onClick={() => choose(option.id)}
            >
              {option.label}
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}
