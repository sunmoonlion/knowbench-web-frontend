'use client'
import Link from 'next/link'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { RequestFailure } from '@/components/common/request-failure'
import { useWorkbench } from '@/lib/workbench/context'
import { WorkbenchError } from '@/lib/workbench/http'
import { workbenchKeys } from '@/lib/workbench/queries'
import {
  resources,
  decideResource,
  resourceReceipt,
  type ResourceDecision,
  type ResourceReceipt,
} from '@/lib/workbench/resource-permissions'
import { ResourceRequestCard } from './resource-request-card'

type Props = { task: string; shown?: number | null }
export function ResourcePermissions(props: Props) {
  const { user } = useWorkbench()
  if (!user?.actorId) return null
  return <OwnerPermissions key={props.task + '-' + user.actorId} {...props} actor={user.actorId} />
}

// A disconnected decision must be looked up by its original identifier. Never store its terms.
function remember(key: string, id: string | null) {
  try {
    if (id) sessionStorage.setItem(key, id)
    else sessionStorage.removeItem(key)
  } catch {
    /* The task still carries the receipt when browser storage is unavailable. */
  }
}
function recall(key: string) {
  try {
    const id = sessionStorage.getItem(key)
    return id && /^[a-f0-9-]{36}$/.test(id) ? id : null
  } catch {
    return null
  }
}

function OwnerPermissions({ task, shown, actor }: Props & { actor: string }) {
  const { csrfToken } = useWorkbench()
  const t = useTranslations('taskResources')
  const client = useQueryClient()
  const key = ['workbench', 'resource-permissions', actor, task]
  const storage = key.join('/')
  const [uncertain, setUncertain] = useState(() => recall(storage))
  const [changed, setChanged] = useState(false)
  const [result, setResult] = useState<ResourceReceipt | null>(null)
  const page = useQuery({
    queryKey: key,
    queryFn: () => resources(task),
    retry: false,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchInterval: (q) => (q.state.data?.closed ? false : 15000),
  })
  const refresh = () =>
    Promise.all(
      [
        key,
        workbenchKeys.run(task),
        workbenchKeys.pending,
        ['workbench', 'review'],
        ['workbench', 'conversation'],
        ['workbench', 'expert', 'overview'],
        ['capability-selection'],
        ['capability-calls'],
      ].map((queryKey) => client.invalidateQueries({ queryKey })),
    )
  const clear = () => {
    remember(storage, null)
    setUncertain(null)
  }
  const finish = async (receipt: ResourceReceipt) => {
    clear()
    setChanged(false)
    setResult(receipt)
    await refresh()
  }
  const lookup = useQuery({
    queryKey: [...key, 'receipt', uncertain],
    enabled: !!uncertain,
    retry: false,
    gcTime: 0,
    queryFn: () => resourceReceipt(task, uncertain!),
  })
  const save = useMutation({
    retry: false,
    mutationFn: (command: ResourceDecision) => decideResource(task, command, csrfToken),
    onMutate: (command) => {
      remember(storage, command.operation_id)
      setChanged(false)
      setResult(null)
    },
    onSuccess: finish,
    onError: async (error, command) => {
      const status = error instanceof WorkbenchError ? error.status : undefined
      if (status && [400, 401, 403, 404, 409, 422].includes(status)) {
        clear()
        setChanged(true)
        await refresh()
      } else setUncertain(command.operation_id)
    },
  })
  const data = page.data
  if (!data && !uncertain)
    return page.isError ? (
      <RequestFailure error={page.error} retry={() => void page.refetch()} />
    ) : null
  if (data && !data.requests.length && !data.history.length && !uncertain && !result) return null
  const groups = data?.requests ?? []
  const waiting = groups.filter((g) => g.waiting)
  const receipt = lookup.data ?? result
  return (
    <section
      aria-label={t('title')}
      className="bg-background m-2 min-w-0 space-y-3 rounded-xl border p-3 text-sm [overflow-wrap:anywhere] sm:m-4 sm:p-4 [&_button]:h-auto [&_button]:min-h-11 [&_button]:max-w-full [&_button]:whitespace-normal [&_fieldset]:min-w-0 [&_select]:min-w-0"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{t('title')}</h3>
        <Button
          variant="outline"
          disabled={page.isFetching || save.isPending}
          onClick={() => void page.refetch()}
        >
          {t('refresh')}
        </Button>
      </div>
      {page.isError ? (
        <RequestFailure error={page.error} retry={() => void page.refetch()} />
      ) : null}
      {uncertain && (
        <div role="status" className="space-y-2 rounded border p-3">
          <p>
            {t(lookup.data ? 'found' : 'unknown')} · {uncertain}
          </p>
          {lookup.data ? (
            <Button onClick={() => void finish(lookup.data)}>{t('sync')}</Button>
          ) : (
            <Button
              variant="outline"
              disabled={lookup.isFetching}
              onClick={() => void lookup.refetch()}
            >
              {t('lookup')}
            </Button>
          )}
          {lookup.error instanceof WorkbenchError && lookup.error.status === 404 ? (
            <Button
              variant="outline"
              onClick={async () => {
                const current = await page.refetch()
                if (current.isSuccess) {
                  const saved = current.data.history.find((r) => r.operation_id === uncertain)
                  if (saved) await finish(saved)
                  else {
                    clear()
                    setChanged(true)
                  }
                }
              }}
            >
              {t('missing')}
            </Button>
          ) : null}
        </div>
      )}
      {changed && <p role="alert">{t('changed')}</p>}
      {receipt && (
        <div role="status" className="space-y-1 rounded border p-3">
          <Receipt value={receipt} />
        </div>
      )}
      {data && (
        <>
          <p>
            {t('count', {
              groups: waiting.length,
              steps: waiting.flatMap((g) => g.paths).filter((p) => p.actions.includes('refuse'))
                .length,
            })}
          </p>
          <p>{t('cost', { value: data.spent + ' ' + data.currency })}</p>
          {data.completed.length > 0 && (
            <p>{t('completed', { steps: data.completed.join(' · ') })}</p>
          )}
          {data.paused && <p>{t('paused')}</p>}
          {data.closed && <p>{t('closed')}</p>}
          {groups.map((group) => (
            <ResourceRequestCard
              key={
                group.request_id +
                '-' +
                (result && data.history.some((r) => r.operation_id === result.operation_id)
                  ? result.operation_id
                  : '')
              }
              group={group}
              shown={shown}
              disabled={
                !!uncertain ||
                save.isPending ||
                page.isError ||
                data.closed ||
                !page.isFetchedAfterMount
              }
              submit={(body) => save.mutate(body)}
            />
          ))}
          {data.history.length > 0 && (
            <details>
              <summary className="cursor-pointer py-2 font-medium">
                {t('history', { count: data.history.length })}
              </summary>
              {[...data.history].reverse().map((item) => (
                <div key={item.operation_id} className="space-y-1 border-t py-3">
                  <Receipt value={item} />
                </div>
              ))}
            </details>
          )}
        </>
      )}
    </section>
  )
}

function Receipt({ value: r }: { value: ResourceReceipt }) {
  const t = useTranslations('taskResources')
  const { locale } = useWorkbench()
  const when = (date: string) => new Date(date).toLocaleString(locale)
  return (
    <>
      <p className="font-medium">
        #{r.revision} · {t('done.' + r.action)} · {when(r.decided_at)}
      </p>
      {Object.entries(r.steps).map(([context, title]) => (
        <p key={context}>
          {title} {r.deadlines[context] ? t('until', { date: when(r.deadlines[context]) }) : null}
        </p>
      ))}
      <p>
        {t('left', { count: r.outstanding.length })} ·{' '}
        {t(r.paused ? 'keptPaused' : r.resumed ? 'resumed' : 'recorded')}
      </p>
      <p className="text-muted-foreground text-xs">
        {t('number')} {r.operation_id}
        {r.previous ? ' · ' + t('previous') + ' ' + r.previous : null}
      </p>
    </>
  )
}

export function ResourceDecisionReceipt({
  task,
  operation,
  href,
}: {
  task: string
  operation: string
  href: string
}) {
  const { user } = useWorkbench()
  const t = useTranslations('taskResources')
  const lookup = useQuery({
    queryKey: ['workbench', 'resource-permissions', user?.actorId, task, 'receipt', operation],
    queryFn: () => resourceReceipt(task, operation),
    enabled: !!user?.actorId,
    retry: false,
    gcTime: 0,
  })
  return (
    <div className="space-y-3 p-4 text-sm [overflow-wrap:anywhere]">
      {lookup.isError ? (
        <RequestFailure error={lookup.error} retry={() => void lookup.refetch()} />
      ) : lookup.data ? (
        <Receipt value={lookup.data} />
      ) : null}
      <Link className="inline-block py-2 underline" href={href}>
        {t('return')}
      </Link>
    </div>
  )
}
