'use client'

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { z } from 'zod'
import { RequestFailure } from '@/components/common/request-failure'
import { Button } from '@/components/ui/button'
import { useWorkbench } from '@/lib/workbench/context'
import { WorkbenchError } from '@/lib/workbench/http'
import { methodSkillCenterKey } from '@/lib/workbench/method-skill-center'
import { findResult, listResults, type SetupResult } from '@/lib/workbench/connection-results'
import { useCheckResult } from './maintenance'

const storageKey = (owner: string, handoff: string | null) =>
  'mcp-connection:' + owner + ':' + (handoff ?? 'center')

function read(key: string) {
  try {
    return z.uuid().safeParse(sessionStorage.getItem(key)).data
  } catch {
    return undefined
  }
}

export function useConnectionOperation(handoff: string | null) {
  const { user } = useWorkbench()
  const owner = user?.actorId ?? ''
  const key = storageKey(owner, handoff)
  const [waiting, setWaiting] = useState(() => read(key))
  const [busy, setBusy] = useState(false)
  function clear(id: string) {
    if (read(key) === id) sessionStorage.removeItem(key)
    setWaiting((value) => (value === id ? undefined : value))
  }
  async function run<T>(submit: (operation: string) => Promise<T>) {
    const prior = read(key) ?? waiting
    if (prior || !owner || busy) {
      setWaiting(prior)
      throw new WorkbenchError('check_original_result')
    }
    const id = crypto.randomUUID()
    sessionStorage.setItem(key, id)
    setBusy(true)
    try {
      const saved = await submit(id)
      clear(id)
      return saved
    } catch (error) {
      if (
        error instanceof WorkbenchError &&
        error.status &&
        [400, 403, 404, 409, 422].includes(error.status)
      ) {
        clear(id)
      } else setWaiting(id)
      throw error
    } finally {
      setBusy(false)
    }
  }
  return { owner, waiting, busy, clear, run, handoff }
}
export type ConnectionOperation = ReturnType<typeof useConnectionOperation>
export type OpenAccount = (id: string) => void

function ResultRow({ item, open }: { item: SetupResult; open?: OpenAccount }) {
  const { locale } = useWorkbench()
  const t = useTranslations('connectionResults')
  const id = item.connection_id ?? item.target_id
  return (
    <article className="space-y-2 rounded-md border p-3 text-sm [overflow-wrap:anywhere]">
      <p className="font-medium">
        {item.service_name} · {item.connection_name}
      </p>
      <p>
        {t(item.target_id ? 'renew' : 'create')} ·{' '}
        {new Date(item.started_at).toLocaleString(locale)}
      </p>
      <p>{t(item.status)}</p>
      {item.revision && <p>{t('revision', { n: item.revision })}</p>}
      <p className="text-muted-foreground text-xs">{t('number', { id: item.operation_id })}</p>
      {id && open && (
        <Button variant="outline" onClick={() => open(id)}>
          {t('account')}
        </Button>
      )}
    </article>
  )
}

export function ConnectionResults({ op, open }: { op: ConnectionOperation; open?: OpenAccount }) {
  const t = useTranslations('connectionResults')
  const client = useQueryClient()
  const check = useCheckResult(op.handoff)
  const [expanded, show] = useState(false)
  const [before, page] = useState<string>()
  const history = useQuery({
    queryKey: [...methodSkillCenterKey, op.owner, 'connection-results', before],
    queryFn: () => listResults(before),
    enabled: expanded && !!op.owner,
    retry: false,
    gcTime: 0,
  })
  const lookup = useMutation({
    mutationFn: findResult,
    retry: false,
    onSuccess: (item) => {
      if (item.handoff_id !== op.handoff) return
      if (item.finished_at) {
        op.clear(item.operation_id)
        check()
        void client.invalidateQueries({ queryKey: methodSkillCenterKey })
        void client.invalidateQueries({ queryKey: ['capability-selection'] })
      }
    },
  })
  return (
    <section className="min-w-0 space-y-2 text-sm [overflow-wrap:anywhere]">
      {op.waiting && (
        <div className="space-y-2 rounded-md border p-3" role="status">
          <p>{t('lost')}</p>
          <p>{t('number', { id: op.waiting })}</p>
          <Button
            disabled={lookup.isPending}
            onClick={() => op.waiting && lookup.mutate(op.waiting)}
          >
            {t('lookup')}
          </Button>
          {lookup.isError && <RequestFailure error={lookup.error} />}
        </div>
      )}
      {lookup.data &&
        lookup.data.handoff_id === op.handoff &&
        (!op.waiting || lookup.data.operation_id === op.waiting) && (
          <ResultRow item={lookup.data} open={open} />
        )}
      {!op.handoff && (
        <Button
          variant="outline"
          onClick={() => {
            page(undefined)
            show(!expanded)
          }}
          aria-expanded={expanded}
        >
          {t(expanded ? 'hide' : 'history')}
        </Button>
      )}
      {expanded && (
        <div className="space-y-2">
          {history.isPending ? (
            <p>{t('reading')}</p>
          ) : history.isError ? (
            <RequestFailure error={history.error} retry={() => void history.refetch()} />
          ) : (
            <>
              {!history.data.items.length && <p>{t('empty')}</p>}
              {history.data.items.map((item) => (
                <ResultRow key={item.operation_id} item={item} open={open} />
              ))}
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  onClick={() => (before ? page(undefined) : void history.refetch())}
                >
                  {t('latest')}
                </Button>
                {history.data.before && (
                  <Button variant="outline" onClick={() => page(history.data.before ?? undefined)}>
                    {t('older')}
                  </Button>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  )
}
