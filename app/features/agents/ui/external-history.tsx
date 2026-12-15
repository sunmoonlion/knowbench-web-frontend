'use client'

import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useState } from 'react'
import { RequestFailure } from '@/components/common/request-failure'
import { Button } from '@/components/ui/button'
import { useWorkbench } from '@/lib/workbench/context'
import { routes } from '@/lib/workbench/routes'
import { assetAction } from '@/lib/workbench/capabilities'
import * as api from '@/lib/workbench/external-history'

const historyKey = ['external-accounts']
const states = ['all', 'active', 'disabled', 'reauth_required', 'disconnected'] as const
function useRefreshHistory() {
  const client = useQueryClient()
  return () =>
    Promise.all(
      [historyKey, ['capability-catalog'], ['capability-selection'], ['capability-calls']].map(
        (queryKey) => client.invalidateQueries({ queryKey }),
      ),
    )
}

function Receipt({
  item,
  record,
}: {
  item: api.HistoricalAccount
  record: api.HistoricalSubmission
}) {
  const { csrfToken, locale } = useWorkbench()
  const t = useTranslations('externalHistory')
  const refresh = useRefreshHistory()
  const [confirm, setConfirm] = useState(false)
  const action = useMutation({
    mutationFn: (choice: 'check' | 'cancel') => api.requestReceipt(item, record, choice, csrfToken),
    retry: false,
    onSettled: async () => {
      setConfirm(false)
      await refresh()
    },
  })
  const work = record.project_id
    ? routes.projectConversation(locale, record.project_id, record.session_id)
    : routes.chat(locale, record.session_id)
  const remote = record.remote_state
  const last = record.latest_status
  return (
    <li className="space-y-2 border-t py-4 text-sm">
      <p className="font-medium break-all">{t('call', { id: record.id })}</p>
      <p className="text-muted-foreground break-all">
        {t('original', {
          date: new Date(record.submitted_at).toLocaleString(locale),
          id: record.task_id ?? record.session_id,
        })}
      </p>
      {record.work_visible ? (
        <Link href={work} className="inline-block underline">
          {t('work')}
        </Link>
      ) : null}
      {record.remote_id ? (
        <p className="break-all">{t('remoteId', { id: record.remote_id })}</p>
      ) : null}
      <p>
        {remote && t.has('remote.' + remote)
          ? t('remoteState', { state: t('remote.' + remote) })
          : ['unknown', 'dispatching', 'succeeded'].includes(record.original_status)
            ? t('unconfirmed')
            : t('unsent')}
      </p>
      {record.cancel_requested && remote !== 'TASK_STATE_CANCELED' ? <p>{t('requested')}</p> : null}
      {last === 'unknown' || last === 'checking' ? <p role="status">{t(last)}</p> : null}
      <div className="flex flex-wrap gap-2">
        {record.can_check ? (
          <Button
            variant="outline"
            disabled={action.isPending}
            onClick={() => action.mutate('check')}
          >
            {t('check')}
          </Button>
        ) : null}
        {record.can_cancel && !confirm ? (
          <Button variant="outline" disabled={action.isPending} onClick={() => setConfirm(true)}>
            {t('requestCancel')}
          </Button>
        ) : null}
      </div>
      {confirm && record.can_cancel ? (
        <div className="bg-muted space-y-2 rounded-lg p-3">
          <p className="break-all">
            {t('cancelHint', { account: item.account, id: record.remote_id ?? '' })}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button disabled={action.isPending} onClick={() => action.mutate('cancel')}>
              {t('confirmCancel')}
            </Button>
            <Button disabled={action.isPending} variant="outline" onClick={() => setConfirm(false)}>
              {t('back')}
            </Button>
          </div>
        </div>
      ) : null}
      {action.isError ? <p role="alert">{t('actionError')}</p> : null}
    </li>
  )
}

function Submissions({ item }: { item: api.HistoricalAccount }) {
  const t = useTranslations('externalHistory')
  const history = useInfiniteQuery({
    queryKey: [...historyKey, item.id, item.revision],
    initialPageParam: null as api.HistoryCursor,
    queryFn: ({ pageParam }) => api.submissions(item.id, pageParam),
    getNextPageParam: (last) => last.next,
  })
  if (history.isPending) return <p>{t('loading')}</p>
  const entries = new Map(
    history.data?.pages.flatMap((page) =>
      page.submissions.map((record) => [record.id, record] as const),
    ),
  )
  return (
    <>
      <ul>
        {Array.from(entries.values(), (record) => (
          <Receipt key={record.id} item={item} record={record} />
        ))}
      </ul>
      {history.isError ? (
        <RequestFailure error={history.error} retry={() => void history.refetch()} />
      ) : null}
      {history.hasNextPage ? (
        <Button
          variant="outline"
          disabled={history.isFetching}
          onClick={() => void history.fetchNextPage()}
        >
          {t('moreCalls')}
        </Button>
      ) : null}
      <Button variant="ghost" disabled={history.isFetching} onClick={() => void history.refetch()}>
        {t('reload')}
      </Button>
    </>
  )
}

function Account({ item, expanded }: { item: api.HistoricalAccount; expanded: boolean }) {
  const { csrfToken, locale } = useWorkbench()
  const t = useTranslations('externalHistory')
  const [open, setOpen] = useState(expanded)
  const [confirm, setConfirm] = useState(false)
  const refresh = useRefreshHistory()
  const revoke = useMutation({
    mutationFn: () => assetAction(item.id, item.revision, 'disconnect', csrfToken),
    retry: false,
    onSettled: async () => {
      setConfirm(false)
      await refresh()
    },
  })
  return (
    <article className="space-y-3 rounded-xl border p-4 text-sm">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold break-all">
          {item.name} · {item.account}
        </h3>
        <span>{t('state.' + item.status)}</span>
      </header>
      <p className="break-all">{t('service', { url: item.service })}</p>
      <p className="text-muted-foreground">{t('serviceOnly')}</p>
      <p className="break-all">{t('grant', { scopes: item.scopes.join(', ') || t('none') })}</p>
      <p className="text-muted-foreground">
        {t('activity', {
          date: new Date(item.activity).toLocaleString(locale),
          count: item.bindings,
        })}
      </p>
      <div className="flex flex-wrap gap-2">
        {item.calls > 0 ? (
          <Button variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? t('collapse') : t('show', { count: item.calls })}
          </Button>
        ) : (
          <p>{t('noCalls')}</p>
        )}
        {item.status !== 'disconnected' && !confirm ? (
          <Button variant="ghost" onClick={() => setConfirm(true)}>
            {t('revoke')}
          </Button>
        ) : null}
      </div>
      {confirm ? (
        <div className="bg-muted space-y-2 rounded-lg p-3">
          <p>{t('revokeHint', { account: item.account })}</p>
          <div className="flex flex-wrap gap-2">
            <Button disabled={revoke.isPending} onClick={() => revoke.mutate()}>
              {t('confirmRevoke')}
            </Button>
            <Button variant="outline" disabled={revoke.isPending} onClick={() => setConfirm(false)}>
              {t('back')}
            </Button>
          </div>
        </div>
      ) : null}
      {item.status === 'disconnected' ? <p>{t('removed')}</p> : null}
      {revoke.isError ? <p role="alert">{t('actionError')}</p> : null}
      {open && item.calls > 0 ? <Submissions item={item} /> : null}
    </article>
  )
}

export function ExternalHistory({ selected }: { selected?: string | null }) {
  const t = useTranslations('externalHistory')
  const [state, setState] = useState<api.HistoryStatus>('all')
  const history = useInfiniteQuery({
    queryKey: [...historyKey, 'list', state],
    initialPageParam: null as api.HistoryCursor,
    queryFn: ({ pageParam }) => api.accounts(state, pageParam),
    getNextPageParam: (last) => last.next,
  })
  const entries = new Map(
    history.data?.pages.flatMap((page) => page.accounts.map((item) => [item.id, item] as const)),
  )
  return (
    <section aria-label={t('title')} className="space-y-4">
      <p className="text-muted-foreground text-sm">{t('lead')}</p>
      <label className="flex items-center gap-3 text-sm">
        {t('filter')}
        <select
          className="bg-background rounded-lg border px-3 py-2"
          value={state}
          onChange={(event) => setState(event.target.value as api.HistoryStatus)}
        >
          {states.map((value) => (
            <option key={value} value={value}>
              {t('state.' + value)}
            </option>
          ))}
        </select>
      </label>
      {history.isPending ? <p role="status">{t('loading')}</p> : null}
      {history.isSuccess && !entries.size ? (
        <p role="status">{t(state === 'all' ? 'empty' : 'noMatches')}</p>
      ) : null}
      {Array.from(entries.values(), (item) => (
        <Account key={item.id} item={item} expanded={item.id === selected} />
      ))}
      {history.isError ? (
        <RequestFailure error={history.error} retry={() => void history.refetch()} />
      ) : null}
      {history.hasNextPage ? (
        <Button
          variant="outline"
          disabled={history.isFetching}
          onClick={() => void history.fetchNextPage()}
        >
          {t('moreAccounts')}
        </Button>
      ) : null}
    </section>
  )
}
