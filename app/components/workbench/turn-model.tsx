'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useQuery } from '@tanstack/react-query'
import { useBudgetDefault } from '@/components/platform/budget-default'
import {
  turnLimit,
  turnModelsSchema,
  type TurnChoice,
  type TurnModels,
} from '@/contracts/turn-models'
import { useWorkbench } from '@/lib/workbench/context'
import { getJson } from '@/lib/workbench/http'
import { routes } from '@/lib/workbench/routes'
import { settingsFrom } from '@/lib/workbench/settings-return'

type Target =
  | { session: string; project?: string | null; revision?: number }
  | { kind: 'chat' | 'work'; project: string | null }
type Choice = TurnModels['options'][number]
function key(row: Choice) {
  return row.credential_id + ' ' + row.model
}

export function useTurnModel(target: Target | null, sending: boolean) {
  const t = useTranslations('turnModel')
  const { user, locale } = useWorkbench()
  const params = new URLSearchParams()
  let back = routes.home(locale)
  if (target && 'session' in target) {
    params.set('session_id', target.session)
    back = target.project
      ? routes.projectConversation(locale, target.project, target.session)
      : routes.chat(locale, target.session)
  } else if (target) {
    params.set('kind', target.kind)
    if (target.project) params.set('project_id', target.project)
    const query = new URLSearchParams({ mode: target.kind })
    if (target.project) query.set('project', target.project)
    back += '?' + query.toString()
  }
  const scope = JSON.stringify([user?.actorId, params.toString()])
  const [edit, setEdit] = useState<{ scope: string; basis: string; value: string } | null>(null)
  const [opened, setOpen] = useState<string | null>(null)
  const current = edit?.scope === scope ? edit : null
  const expanded = opened === scope
  const result = useQuery({
    queryKey: [
      'workbench',
      'turn-models',
      scope,
      target && 'session' in target ? target.revision : null,
    ],
    enabled: !!target && !!user,
    queryFn: ({ signal }) =>
      getJson(turnModelsSchema, '/api/workbench/turn-models?' + params.toString(), (input, init) =>
        fetch(input, { ...init, signal }),
      ),
    retry: false,
    gcTime: 0,
    staleTime: 0,
  })
  const [round, nextRound] = useState(0)
  const clearSelection = () => {
    setEdit(null)
    setOpen(null)
  }
  const clear = () => {
    nextRound((n) => n + 1)
    clearSelection()
  }
  const refresh = () => {
    void result.refetch()
  }
  const data = result.isSuccess && !result.isPlaceholderData ? result.data : null
  const chosen =
    current && data?.basis === current.basis
      ? data.options.find((o) => key(o) === current.value)
      : undefined
  const active = current ? chosen : data?.inherited
  const budget = useBudgetDefault(
    data?.budget_scene ?? 'chat',
    JSON.stringify([scope, round]),
    !!data,
  )
  const valid = !budget.amount || turnLimit.safeParse(budget.amount).success
  const choice: TurnChoice | undefined =
    data && active && !result.isFetching && !budget.pending && valid
      ? {
          basis: data.basis,
          platform_budget: {
            currency: 'CNY',
            scene: data.budget_scene,
            ...(budget.amount ? { limit: budget.amount } : {}),
          },
          selected: chosen ? { credential_id: chosen.credential_id, model: chosen.model } : null,
        }
      : undefined
  const label = (option: NonNullable<TurnModels['inherited']>) =>
    [option.model, option.connection_name, option.provider].filter(Boolean).join(' · ')
  const canEdit =
    !!current || !!(data?.options.length && (data.options.length > 1 || !data.inherited))
  const action =
    'min-h-10 shrink-0 px-1 font-medium text-foreground underline underline-offset-4 disabled:opacity-50'
  const view = target && (
    <section
      aria-label={t('title')}
      className="text-muted-foreground min-w-0 px-2 text-xs leading-5 [overflow-wrap:anywhere]"
    >
      <div className="flex flex-wrap items-center gap-x-2">
        <strong className="text-foreground">{t('title')}</strong>
        <span className="min-w-0 flex-1" aria-live="polite">
          {active && data
            ? t(chosen ? 'override' : data.source, { name: label(active) })
            : result.isPending
              ? t('checking')
              : result.isError
                ? t('failed')
                : current
                  ? t('changed')
                  : t('missing')}
        </span>
        {canEdit && (
          <button
            className={action}
            type="button"
            aria-expanded={expanded}
            disabled={sending}
            onClick={() => setOpen(expanded ? null : scope)}
          >
            {t(expanded ? 'close' : 'edit')}
          </button>
        )}
      </div>
      {active && (
        <p>
          {active.credential_id
            ? t('account', { recipient: active.destination ?? active.provider })
            : t('platform')}
        </p>
      )}
      {active && data && (
        <details className="min-w-0">
          <summary className="text-foreground cursor-pointer py-1 leading-6">
            {budget.pending
              ? budget.notice
              : !valid
                ? t('invalidCap')
                : budget.amount
                  ? t('capSummary', { amount: budget.amount })
                  : t('noCap')}
          </summary>
          <label className="flex flex-wrap items-center gap-2">
            {t('capLabel')}
            <input
              className="bg-background text-foreground min-h-11 w-44 max-w-full rounded-lg border px-2 text-base"
              name="turn_cap"
              inputMode="decimal"
              value={budget.amount}
              disabled={sending}
              aria-invalid={!valid}
              onChange={(event) => budget.setAmount(event.target.value)}
            />
          </label>
          {!valid ? <p role="alert">{t('capFormat')}</p> : <p>{budget.notice}</p>}
          <p>{t('capScope')}</p>
        </details>
      )}
      {expanded && data && (
        <label className="block py-1">
          {t('role')}
          <select
            className="bg-background text-foreground mt-1 block h-11 w-full min-w-0 rounded-md border px-2 text-sm"
            disabled={sending || result.isFetching}
            value={chosen ? key(chosen) : current ? 'stale' : ''}
            onChange={(e) =>
              setEdit(e.target.value ? { scope, value: e.target.value, basis: data.basis } : null)
            }
          >
            {current && !chosen && (
              <option disabled value="stale">
                {t('changed')}
              </option>
            )}
            <option value="">
              {data.inherited ? t(data.source, { name: label(data.inherited) }) : t('clear')}
            </option>
            {data.options.map((o) => (
              <option key={key(o)} value={key(o)}>
                {label(o)}
              </option>
            ))}
          </select>
        </label>
      )}
      {((!active && !result.isPending) || expanded) && (
        <div className="flex flex-wrap items-center gap-x-3">
          <button
            className={action}
            type="button"
            disabled={sending || result.isFetching}
            onClick={refresh}
          >
            {t('refresh')}
          </button>
          {current && !chosen && (
            <button className={action} type="button" disabled={sending} onClick={clearSelection}>
              {t('clear')}
            </button>
          )}
          <Link
            className={action + ' inline-flex items-center'}
            href={settingsFrom(locale, back, 'cloud')}
          >
            {t('settings')}
          </Link>
        </div>
      )}
    </section>
  )
  return { view, choice, clear, refresh }
}
