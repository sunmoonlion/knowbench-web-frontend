'use client'

import { useInfiniteQuery, useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useState, useSyncExternalStore } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { RequestFailure } from '@/components/common/request-failure'
import { useWorkbench } from '@/lib/workbench/context'
import { WorkbenchError } from '@/lib/workbench/http'
import * as api from '@/lib/workbench/personal-agents'
import { ProfileDetails, Registration } from './registration'

function readOperation(slot: string) {
  try {
    return api.request.parse(JSON.parse(sessionStorage.getItem(slot) ?? 'null'))
  } catch {
    return null
  }
}

function storeOperation(slot: string, op: api.Operation | null) {
  try {
    if (op)
      sessionStorage.setItem(
        slot,
        JSON.stringify({ action: op.action, operation_id: op.operation_id }),
      )
    else sessionStorage.removeItem(slot)
  } catch {
    /* No personal text is persisted. The in-memory request remains available. */
  }
}

function OwnerDirectory({ actor }: { actor: string }) {
  const t = useTranslations('personalAgents')
  const { csrfToken } = useWorkbench()
  const client = useQueryClient()
  const key = ['personal-agents', actor]
  const slot = 'knowbench.registration.' + actor
  const [q, setQ] = useState('')
  const [term, search] = useState('')
  const [state, filter] = useState<api.Filter>('all')
  const [selected, open] = useState<string | null>(null)
  const [last, done] = useState<api.Receipt | null>(null)
  const [pending, setPending] = useState<api.Operation | null>(() => readOperation(slot))
  const [body, remember] = useState<api.Change | null>(null)
  const directory = useInfiniteQuery({
    queryKey: [...key, 'list', term, state],
    initialPageParam: null as api.Cursor,
    queryFn: ({ pageParam }) => api.list(term, state, pageParam),
    getNextPageParam: (page) => page.next,
    enabled: !selected,
    retry: false,
  })
  const current = useQuery({
    queryKey: [...key, 'detail', selected],
    queryFn: () => api.detail(selected!),
    enabled: !!selected && selected !== 'create',
    retry: false,
    staleTime: 0,
    gcTime: 0,
  })
  function track(op: api.Operation | null) {
    setPending(op)
    storeOperation(slot, op)
  }
  const change = useMutation({
    mutationFn: async (command: api.Change | api.Operation) => {
      if ('expected_revision' in command) {
        remember(command)
        track(command)
        return api.save(command, csrfToken)
      }
      return api.lookup(command)
    },
    retry: false,
    onSuccess: async (receipt) => {
      track(null)
      remember(null)
      done(receipt)
      client.setQueryData([...key, 'detail', receipt.current.agent_id], receipt.current)
      open(receipt.current.agent_id)
      await client.invalidateQueries({ queryKey: [...key, 'list'] })
    },
    onError: async (error, command) => {
      if (
        'expected_revision' in command &&
        error instanceof WorkbenchError &&
        [400, 401, 403, 404, 409, 422].includes(error.status ?? 0)
      ) {
        track(null)
        remember(null)
        if (error.status === 409 && selected && selected !== 'create') await current.refetch()
      }
    },
  })
  const back = () => {
    open(null)
    done(null)
    change.reset()
  }
  const rows = new Map(
    directory.data?.pages.flatMap((page) =>
      page.items.map((item) => [item.agent_id, item] as const),
    ),
  )
  const missing = change.error instanceof WorkbenchError && change.error.status === 404
  const conflict = change.error instanceof WorkbenchError && change.error.status === 409
  const busy = change.isPending || !!pending
  const unavailable =
    current.error instanceof WorkbenchError && [401, 403, 404].includes(current.error.status ?? 0)
  const retainDraft = current.isRefetchError && !unavailable
  const editing = selected === 'create'
  return (
    <div className="space-y-4 text-sm">
      {pending && !change.isPending ? (
        <section className="bg-muted space-y-2 rounded-xl p-4">
          <p role="alert" className="break-all">
            {t(missing ? 'notFound' : 'unknown', { id: pending.operation_id })}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => change.mutate(pending)}>{t('lookup')}</Button>
            {missing && body ? (
              <Button variant="outline" onClick={() => change.mutate(body)}>
                {t('repeat')}
              </Button>
            ) : null}
            {missing && !body ? (
              <Button
                variant="outline"
                onClick={() => {
                  track(null)
                  back()
                  void directory.refetch()
                }}
              >
                {t('review')}
              </Button>
            ) : null}
          </div>
        </section>
      ) : null}
      {change.isError && !pending ? (
        conflict ? (
          <p role="alert">{t('conflict')}</p>
        ) : (
          <RequestFailure error={change.error} />
        )
      ) : null}
      {last ? (
        <p role="status">
          {t('saved', {
            rev: last.saved.revision,
            now: current.data?.revision ?? last.current.revision,
            id: last.saved.agent_id.slice(-8),
          })}
        </p>
      ) : null}
      {selected ? (
        <div className="space-y-3">
          {!editing && current.isError ? (
            <>
              <RequestFailure error={current.error} retry={() => void current.refetch()} />
              <Button disabled={busy} onClick={back}>
                {t('back')}
              </Button>
            </>
          ) : null}
          {!editing && current.isPending ? <p role="status">{t('loading')}</p> : null}
          {editing || current.isSuccess || retainDraft ? (
            <Registration
              key={selected + ':' + (last?.operation_id ?? '')}
              original={editing ? null : current.data!}
              current={editing ? undefined : current.data}
              close={back}
              busy={busy || (!editing && (current.isFetching || current.isError))}
              submit={(command) => change.mutate(command)}
            />
          ) : null}
          {!editing && current.isSuccess ? (
            <Button
              variant="outline"
              disabled={busy || current.isFetching}
              onClick={() => void current.refetch()}
            >
              {t('recheck')}
            </Button>
          ) : null}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-muted-foreground">{t('lead')}</p>
            <Button disabled={busy} onClick={() => open('create')}>
              {t('action.create')}
            </Button>
          </div>
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              search(q.trim())
            }}
          >
            <Input
              className="min-w-0 flex-1 basis-48"
              aria-label={t('search')}
              placeholder={t('search')}
              type="search"
              maxLength={100}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <select
              aria-label={t('filter')}
              className="bg-background rounded-lg border px-3 py-2"
              value={state}
              onChange={(e) => filter(e.target.value as api.Filter)}
            >
              {(['all', ...api.states] as const).map((k) => (
                <option key={k} value={k}>
                  {t('state.' + k)}
                </option>
              ))}
            </select>
            <Button variant="outline" type="submit">
              {t('find')}
            </Button>
          </form>
          {directory.isPending ? <p role="status">{t('loading')}</p> : null}
          {directory.isError ? (
            <RequestFailure error={directory.error} retry={() => void directory.refetch()} />
          ) : null}
          {directory.isSuccess && !rows.size ? (
            <p role="status">{t(term || state !== 'all' ? 'noMatch' : 'empty')}</p>
          ) : null}
          {directory.isSuccess || directory.isFetchNextPageError ? (
            <ul className="divide-y">
              {[...rows.values()].map((item) => (
                <li
                  key={item.agent_id}
                  className="flex flex-wrap items-center justify-between gap-3 py-4"
                >
                  <ProfileDetails item={item} />
                  <Button disabled={busy} variant="outline" onClick={() => open(item.agent_id)}>
                    {t('manage')}
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
          {directory.hasNextPage ? (
            <Button disabled={directory.isFetching} onClick={() => void directory.fetchNextPage()}>
              {t('more')}
            </Button>
          ) : null}
        </>
      )}
    </div>
  )
}

const subscribe = () => () => {}
export function PersonalAgents() {
  const mounted = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  )
  const t = useTranslations('personalAgents')
  const { user } = useWorkbench()
  if (!mounted) return <p role="status">{t('loading')}</p>
  if (!user?.actorId) return <RequestFailure error={{ status: 401 }} />
  return <OwnerDirectory key={user.actorId} actor={user.actorId} />
}
