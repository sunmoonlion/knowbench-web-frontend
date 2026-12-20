'use client'

import { useMutation } from '@tanstack/react-query'
import { useFormatter, useTranslations } from 'next-intl'
import { useState } from 'react'
import { pendingSubmission } from '@/components/program-editor/shared/pending-submission'
import { TurnPrice } from '@/components/program-editor/shared/turn-receipt'
import { Button } from '@/components/ui/button'
import { useWorkbench } from '@/lib/workbench/context'
import {
  approveSkill,
  belongs,
  originalSkillRequest,
  releaseLines,
  reviewSkill,
  type Adoption,
  type SkillQuote,
  type SkillReceipt,
  type SkillScope,
} from '@/lib/workbench/skill-suggestions'

const input = 'block min-h-11 w-full min-w-0 rounded border bg-background px-2'
const action = {
  type: 'button',
  variant: 'outline',
  className: 'min-h-11 h-auto whitespace-normal',
} as const

function usePendingSuggestion() {
  const { user } = useWorkbench()
  return pendingSubmission(['skill-suggestion', user?.actorId].join('/'))
}

function Usage({ receipt: r }: { receipt: SkillReceipt }) {
  const t = useTranslations('skillAdvice')
  const fmt = useFormatter()
  return (
    <div className="space-y-2" role="status">
      <p>
        {fmt.dateTime(new Date(r.request_time), { dateStyle: 'short', timeStyle: 'short' })} ·{' '}
        {t(r.state)}
      </p>
      <p>
        {t('operation')} <bdi>{r.operation_id}</bdi>
      </p>
      <p>
        {r.target.path || 'SKILL.md'} ·{' '}
        {t('lines', { a: r.target.first_line, b: r.target.last_line })}
      </p>
      <TurnPrice view={r} />
      {!r.current && <p>{t('closed')}</p>}
    </div>
  )
}

export function SkillAdviceHistory() {
  const t = useTranslations('skillAdvice')
  const pending = usePendingSuggestion()
  const [current, set] = useState<SkillReceipt | null>()
  const query = useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (before?: string) => {
      const operation = pending.read() || undefined
      const result = await originalSkillRequest(operation ? { operation } : { before })
      if (operation && result) pending.clear(operation)
      return result
    },
    onSuccess: (result, before) => {
      if (result || !before) set(result)
    },
  })
  return (
    <details className="space-y-2">
      <summary className="min-h-11 cursor-pointer py-3">{t('history')}</summary>
      <div className="flex flex-wrap gap-2">
        <Button {...action} disabled={query.isPending} onClick={() => query.mutate(undefined)}>
          {t('latest')}
        </Button>
        {current && (
          <Button
            {...action}
            disabled={query.isPending}
            onClick={() => query.mutate(current.operation_id)}
          >
            {t('earlier')}
          </Button>
        )}
      </div>
      {query.isError ? (
        <p role="alert">{t('uncertain')}</p>
      ) : (
        <>
          {current && <Usage receipt={current} />}
          {query.data === null && <p role="status">{t('noReceipt')}</p>}
        </>
      )}
    </details>
  )
}

type Candidate = { path: string; digest: string; instructions: string }
type Choice = { key: string; label: string }
type PickResource = (key: string, purpose: string, source: Adoption) => void

function Proposals({
  receipt: r,
  choices,
  adopt,
  selected,
}: {
  receipt: SkillReceipt
  choices: Choice[]
  adopt: PickResource
  selected: Adoption[]
}) {
  const t = useTranslations('skillAdvice')
  const [ignored, ignore] = useState<number[]>([])
  const [picked, pick] = useState<Record<number, string>>({})
  const proof = r.proof
  if (!proof || !r.current || r.state !== 'ready') return null
  if (!r.suggestions.length) return <p>{t('empty')}</p>
  return (
    <>
      {r.suggestions.map((item, index) => {
        const chosen = choices.find((v) => v.key === picked[index])
        const accepted = selected.some(
          (s) => s.index === index && s.operation_id === r.operation_id,
        )
        return (
          <div className="space-y-2 rounded border p-3" key={index}>
            <p className="font-medium">
              {item.resource} · {item.purpose}
            </p>
            <blockquote className="border-l-2 pl-3">
              {t('line', { line: item.line })} {item.quote}
            </blockquote>
            {accepted ? (
              <p role="status">{t('accepted')}</p>
            ) : ignored.includes(index) ? (
              <Button {...action} onClick={() => ignore(ignored.filter((i) => i !== index))}>
                {t('undo')}
              </Button>
            ) : (
              <>
                {choices.length ? (
                  <label className="block">
                    {t('resource')}
                    <select
                      className={input}
                      value={chosen?.key ?? ''}
                      onChange={(e) => pick({ ...picked, [index]: e.target.value })}
                    >
                      <option value="">{t('select')}</option>
                      {choices.map((o) => (
                        <option key={o.key} value={o.key}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <p>{t('manual')}</p>
                )}
                {chosen && <p>{chosen.label}</p>}
                <div className="flex flex-wrap gap-2">
                  <Button
                    {...action}
                    disabled={!chosen}
                    onClick={() =>
                      chosen &&
                      adopt(chosen.key, item.purpose, {
                        operation_id: r.operation_id,
                        proof,
                        index,
                      })
                    }
                  >
                    {t('accept')}
                  </Button>
                  <Button {...action} onClick={() => ignore([...ignored, index])}>
                    {t('ignore')}
                  </Button>
                </div>
              </>
            )}
          </div>
        )
      })}
    </>
  )
}

export function SkillSuggestions({
  item,
  preview,
  choices,
  adopt,
  selected,
}: {
  item: Candidate
  preview: string
  choices: Choice[]
  adopt: PickResource
  selected: Adoption[]
}) {
  const t = useTranslations('skillAdvice')
  const { csrfToken, user } = useWorkbench()
  const pending = usePendingSuggestion()
  const [first, start] = useState('')
  const [last, end] = useState('')
  const [view, show] = useState<SkillQuote | SkillReceipt>()
  const [unknown, wait] = useState(pending.read)
  const target: SkillScope = {
    path: item.path,
    digest: item.digest,
    first_line: Number(first),
    last_line: Number(last),
  }
  const material = releaseLines(item.instructions, target.first_line, target.last_line)
  const check = useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (kind: 'review' | 'send' | 'read') => {
      if (!user?.actorId) throw new Error('Sign in to check requests')
      const prior = pending.read() || unknown
      if (prior || kind === 'read') {
        const operation = prior || (view && 'operation_id' in view ? view.operation_id : undefined)
        const result = await originalSkillRequest(
          operation ? { operation } : { preview_id: preview },
        )
        if (prior && result) pending.clear(prior)
        return result
      }
      if (!material) throw new Error('Select instructions')
      if (kind === 'review') return reviewSkill(preview, target, material, csrfToken)
      if (!view || !('basis' in view)) throw new Error('Review the release')
      return pending.submit((id) => approveSkill(preview, target, view.basis, id, csrfToken))
    },
    onSuccess: (result) => show(result ?? undefined),
    onError: () => show(undefined),
    onSettled: () => wait(pending.read()),
  })
  const busy = check.isPending
  const receipt = view && 'operation_id' in view ? view : undefined
  const current = receipt && belongs(receipt, preview, item)
  const outstanding = receipt && ['queued', 'processing', 'unconfirmed'].includes(receipt.state)
  return (
    <details className="space-y-3 rounded border p-3 text-sm">
      <summary className="cursor-pointer py-2">{t('heading')}</summary>
      <p>{t('scope')}</p>
      <fieldset
        className="grid min-w-0 grid-cols-2 gap-2"
        disabled={busy || !!unknown || !!outstanding}
      >
        {(['first', 'last'] as const).map((k) => (
          <label key={k}>
            {t(k)}
            <input
              className={input}
              inputMode="numeric"
              value={k === 'first' ? first : last}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.preventDefault()
              }}
              onChange={(e) => {
                if (!/^\d{0,6}$/.test(e.target.value)) return
                if (k === 'first') start(e.target.value)
                else end(e.target.value)
                show(undefined)
                check.reset()
              }}
            />
          </label>
        ))}
      </fieldset>
      {first && last && !material && <p role="alert">{t('range')}</p>}
      <div className="flex flex-wrap gap-2">
        <Button
          {...action}
          disabled={!material || busy || !!unknown || !!outstanding}
          onClick={() => check.mutate('review')}
        >
          {t('review')}
        </Button>
        <Button {...action} disabled={busy} onClick={() => check.mutate('read')}>
          {t('check')}
        </Button>
      </div>
      {busy && <p role="status">{t('waiting')}</p>}
      {unknown ? (
        <p role="alert">
          {t('uncertain')} <bdi>{unknown}</bdi>
        </p>
      ) : check.isError ? (
        <p role="alert">{t('unavailable')}</p>
      ) : null}
      {!busy && !unknown && check.data === null && <p role="status">{t('noReceipt')}</p>}
      {!busy && view && 'basis' in view && (
        <>
          <p className="font-medium">{t('outgoing')}</p>
          <pre className="bg-muted max-h-56 overflow-auto rounded p-3 whitespace-pre-wrap">
            {Object.entries(view.material)
              .map(([n, text]) => n + '  ' + text)
              .join('\n')}
          </pre>
          <TurnPrice view={view} />
          <div className="flex flex-wrap gap-2">
            <Button type="button" className="min-h-11" onClick={() => check.mutate('send')}>
              {t('send')}
            </Button>
            <Button {...action} onClick={() => show(undefined)}>
              {t('cancel')}
            </Button>
          </div>
        </>
      )}
      {!busy && receipt && (
        <>
          <Usage receipt={receipt} />
          {current ? (
            <Proposals
              key={receipt.operation_id}
              receipt={receipt}
              choices={choices}
              adopt={adopt}
              selected={selected}
            />
          ) : (
            <p>{t('different')}</p>
          )}
        </>
      )}
    </details>
  )
}
