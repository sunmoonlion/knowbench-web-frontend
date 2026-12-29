'use client'

import { LookupTerms } from '@/components/workbench/lookup-evidence'
import { useRef, useState } from 'react'
import type { CallReview } from './capability-panel'
import { useTranslations } from 'next-intl'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ConversationEvent } from '@/contracts/workbench-v2'
import { Button } from '@/components/ui/button'
import { RequestFailure } from '@/components/common/request-failure'
import { useWorkbench } from '@/lib/workbench/context'
import { WorkbenchError } from '@/lib/workbench/http'
import { remember, recall } from '@/lib/workbench/operation-number'
import {
  decide,
  stopWaiting,
  needs,
  needsKey,
  type OperationNeed,
} from '@/lib/workbench/operation-needs'
import { MaintenanceLinks } from './maintenance-links'

export function useOperationCards(sid: string, events: readonly ConversationEvent[]) {
  const panel = useRef<CallReview>(null)
  const { user } = useWorkbench()
  const owner = user?.actorId
  const arrivals = events.filter(
    (e) => e.type === 'capability/operation_needed' && e.session_id === sid,
  )
  const requests = new Set(arrivals.map((e) => e.payload.request_id))
  const key = needsKey(sid, owner)
  const result = useQuery({
    queryKey: [...key, arrivals.at(-1)?.id],
    queryFn: () => needs(sid),
    retry: false,
    gcTime: 0,
    enabled: !!owner && requests.size > 0,
    refetchOnWindowFocus: 'always',
    refetchInterval: ({ state }) =>
      state.data?.some((r) => ['waiting', 'checking', 'queued', 'started'].includes(r.status))
        ? 2500
        : state.data?.some((r) => r.status === 'open')
          ? 8000
          : false,
  })
  const t = useTranslations('operationNeeds')
  function cards(request?: string) {
    if (!owner || !request || !requests.has(request)) return null
    if (result.isError)
      return <RequestFailure error={result.error} retry={() => void result.refetch()} />
    if (!result.data) return <p role="status">{t('loading')}</p>
    return result.data
      .filter((item) => item.request_id === request)
      .map((item) => (
        <RequestCard
          key={owner + item.id}
          item={item}
          sid={sid}
          owner={owner}
          reviewCall={(id) => panel.current?.review(id)}
        />
      ))
  }
  return { cards, panel }
}

function RequestCard({
  sid,
  item,
  owner,
  reviewCall,
}: {
  sid: string
  item: OperationNeed
  owner: string
  reviewCall: (id: string) => void
}) {
  const { csrfToken } = useWorkbench()
  const t = useTranslations('operationNeeds')
  const key = needsKey(sid, owner)
  const client = useQueryClient()
  const storage = JSON.stringify([...key, item.id])
  const [unknown, check] = useState(() => recall(storage))
  const [selection, pick] = useState<{ proof: string; revision: number }>()
  const [advanced, expand] = useState(false)
  const review = selection && selection.revision !== item.revision
  const current = item.options.find((o) => o.proof === selection?.proof)
  const selected = selection ? current : item.options.length === 1 ? item.options[0] : undefined
  const chosen = item.choice ?? selected
  const checking = !!unknown && !item.decision_id
  const changed = !!selection && (!current || review)
  const refresh = () => client.invalidateQueries({ queryKey: key })
  const save = useMutation({
    retry: false,
    gcTime: 0,
    mutationFn: async (proof: string | undefined) => {
      if (unknown || recall(storage)) throw new Error('Check the previous decision')
      const id = crypto.randomUUID()
      remember(storage, id)
      check(id)
      return decide(sid, item, id, csrfToken, proof)
    },
    onSuccess: async (result) => {
      remember(storage, null)
      check(null)
      client.setQueriesData<OperationNeed[]>({ queryKey: key }, (rows) =>
        rows?.map((row) => (row.id === result.id ? result : row)),
      )
      await Promise.all([
        refresh(),
        client.invalidateQueries({ queryKey: ['capability-selection', sid] }),
      ])
    },
    onError: async (error) => {
      if (
        error instanceof WorkbenchError &&
        [400, 403, 404, 409, 422].includes(error.status ?? 0)
      ) {
        remember(storage, null)
        check(null)
        pick(undefined)
      }
      await refresh()
    },
  })
  const stop = useMutation({
    retry: false,
    gcTime: 0,
    mutationFn: () => stopWaiting(sid, item, csrfToken),
    onSettled: () => refresh(),
  })
  const waiting = save.isPending || checking
  const open = item.status === 'open' && !checking
  const budget = item.platform_budget
  return (
    <section
      className="bg-background my-2 min-w-0 space-y-3 rounded-xl border p-3 text-sm [overflow-wrap:anywhere] whitespace-normal"
      id={'operation-' + item.id}
      aria-label={t('title', { operation: item.demand.operation })}
    >
      <h3 className="font-semibold">{t('title', { operation: item.demand.operation })}</h3>
      <p>{item.demand.reason}</p>
      {item.temporary && <p>{t('scopeOnce')}</p>}
      {item.demand.account && <p>{t('named', { account: item.demand.account })}</p>}
      {item.demand.service && <p>{t('service', { service: item.demand.service })}</p>}
      {open && item.options.length > 1 && (
        <fieldset disabled={waiting}>
          <legend>{t('choose')}</legend>
          {item.options.map((o) => (
            <label key={o.proof} className="flex min-h-11 cursor-pointer items-center gap-2 py-2">
              <input
                type="radio"
                name={'operation-' + item.id}
                checked={selected?.proof === o.proof}
                onChange={() => pick({ proof: o.proof, revision: item.revision })}
              />
              <span>
                <LookupTerms scope={o.browser ?? o.local} />
                {o.name} · {o.account} · {o.operation} · {t(o.effect)}
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {chosen && (
        <>
          <p className="font-medium">
            {chosen.name} · {chosen.account} · {chosen.operation} · {t(chosen.effect)} ·{' '}
            {t(item.temporary ? 'once' : 'only')}
          </p>
          <LookupTerms scope={chosen.browser ?? chosen.local} />
          {chosen.selected && open && <p>{t('already')}</p>}
          {advanced && (
            <div className="bg-muted space-y-1 rounded-md p-3">
              <p>
                {chosen.service} · {t('revision', { n: chosen.revision })}
              </p>
              <p>{chosen.description}</p>
              <p>{t('permission')}</p>
            </div>
          )}
        </>
      )}
      {item.reason && <p>{t('reason.' + item.reason)}</p>}
      <MaintenanceLinks
        origin={{ session_id: sid, selection_revision: item.revision, need_id: item.id }}
        receiptOnly={!open || !['operation', 'account'].includes(item.reason ?? '')}
      />
      {open && !!item.options.length && (
        <p>
          {t('cost')} {budget?.limit ? t('limit', { amount: budget.limit }) : t('noCharge')}
        </p>
      )}
      {changed && open && <p role="alert">{t('changed')}</p>}
      {save.isError && !checking && !item.decision_id && (
        <RequestFailure error={save.error} retry={() => void refresh()} />
      )}
      <p role="status">
        {save.isPending
          ? t('saving')
          : checking
            ? t('status.checking')
            : item.status === 'blocked' && item.choice
              ? t('status.savedBlocked')
              : item.status === 'completed' && !item.call_ids.length
                ? t('status.noCall')
                : item.status !== 'open'
                  ? t('status.' + item.status)
                  : null}
      </p>
      <div className="flex flex-wrap gap-2">
        {item.call_ids.map((id, index) => (
          <Button key={id} variant="outline" onClick={() => reviewCall(id)}>
            {t('reviewCall', { n: index + 1 })}
          </Button>
        ))}
        {item.status === 'waiting' && (
          <Button
            variant="outline"
            disabled={stop.isPending || save.isPending}
            onClick={() => stop.mutate()}
          >
            {t('stop')}
          </Button>
        )}
        {stop.isError && item.status === 'waiting' && (
          <RequestFailure error={stop.error} retry={() => void refresh()} />
        )}
        {open && !!item.options.length && (
          <Button
            disabled={!selected || !budget || waiting || changed}
            onClick={() => selected && save.mutate(selected.proof)}
          >
            {t(item.temporary ? 'enableOnce' : 'enable')}
          </Button>
        )}
        {changed && open && (
          <Button variant="outline" onClick={() => pick(undefined)}>
            {t('review')}
          </Button>
        )}
        {chosen && (
          <Button variant="outline" aria-expanded={advanced} onClick={() => expand(!advanced)}>
            {t('advanced')}
          </Button>
        )}
        {open && (
          <Button variant="outline" disabled={waiting} onClick={() => save.mutate(undefined)}>
            {t('decline')}
          </Button>
        )}
        <Button variant="ghost" disabled={save.isPending} onClick={() => void refresh()}>
          {t('check')}
        </Button>
      </div>
    </section>
  )
}
