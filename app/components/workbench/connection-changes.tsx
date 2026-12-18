'use client'

import { useMutation, useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { RequestFailure } from '@/components/common/request-failure'
import { useWorkbench } from '@/lib/workbench/context'
import { WorkbenchError } from '@/lib/workbench/http'
import { conversationRoute, commissionRoute } from '@/lib/workbench/routes'
import {
  connectionChange,
  viewImpact,
  type ChangeAction,
  type ChangePreview,
  type ChangeReceipt,
} from '@/lib/workbench/connection-changes'
import { GrantImpact } from './resource-grants'

export function AffectedSessions({ items }: { items: ChangePreview['affected'] }) {
  const t = useTranslations('connectionRefresh')
  const { locale } = useWorkbench()
  if (!items.length) return null
  return (
    <div className="space-y-2 text-sm">
      <p>{t('affected')}</p>
      {items.map((s) => (
        <Link
          className="block min-h-11 py-2 underline"
          key={s.id + '-' + s.task_id}
          href={
            s.task_id && s.project_id
              ? commissionRoute(locale, {
                  project_id: s.project_id,
                  id: s.task_id,
                  session_id: s.id,
                })
              : conversationRoute(locale, s) + '?capabilities=open'
          }
        >
          {t(s.task_id ? 'task' : 'session')} · {s.title || s.id.slice(0, 8)} ·{' '}
          {s.operations.join(', ')}
        </Link>
      ))}
    </div>
  )
}

export function ChangeResult({ receipt }: { receipt: ChangeReceipt }) {
  const t = useTranslations('connectionChanges')
  return (
    <div
      role="status"
      className="bg-muted space-y-1 rounded-lg p-3 text-sm [overflow-wrap:anywhere]"
    >
      <p>{t(receipt.status)}</p>
      {receipt.external !== 'none' && <p>{t(receipt.external)}</p>}
      <p className="text-muted-foreground">
        {t('record', { id: receipt.operation_id.slice(0, 8), revision: receipt.revision })}
      </p>
    </div>
  )
}

function stored(key: string) {
  try {
    return sessionStorage.getItem(key)
  } catch {
    return null
  }
}

type Account = { id: string; revision: number; status: string }
export function ConnectionChanges({
  account,
  history,
  unavailable,
  finished,
  latest,
}: {
  account: Account
  history?: string
  unavailable?: boolean
  finished: (receipt: ChangeReceipt) => Promise<void>
  latest?: ChangeReceipt | null
}) {
  const { user, csrfToken } = useWorkbench()
  const { id, revision, status } = account
  const t = useTranslations('connectionChanges')
  const c = useTranslations('capabilities')
  const h = useTranslations('externalHistory')
  const [action, select] = useState<ChangeAction>()
  const storage = 'sunmoon.connection.change.' + user?.actorId + '.' + id
  const [operation, setOperation] = useState(() => stored(storage))
  const view = useQuery({
    queryKey: ['connection-impact', user?.actorId, id, revision, action],
    enabled: !!action && !operation,
    queryFn: () => viewImpact(id, revision, action!),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  })
  const clear = () => {
    sessionStorage.removeItem(storage)
    setOperation(null)
    select(undefined)
  }
  const save = useMutation({
    retry: false,
    gcTime: 0,
    mutationFn: async (review?: ChangePreview) => {
      const existing = stored(storage) ?? operation
      if (existing) return connectionChange(id, existing)
      if (!review || review.action !== action || view.isFetching || view.isError)
        throw new Error('Review required')
      const key = crypto.randomUUID()
      sessionStorage.setItem(storage, key)
      setOperation(key)
      return connectionChange(id, key, { preview: review, csrfToken })
    },
    onSuccess: async (receipt) => {
      if (['checking', 'unknown'].includes(receipt.status)) return
      clear()
      await finished(receipt)
    },
    onError: (error, review) => {
      if (review && error instanceof WorkbenchError && [403, 409, 422].includes(error.status ?? 0))
        clear()
    },
  })
  const result = save.data ?? latest
  const changed = save.isError && !operation
  const open = (a: ChangeAction) => {
    save.reset()
    select(a)
  }
  return (
    <div className="min-w-0 space-y-2 text-sm [overflow-wrap:anywhere]">
      {result && <ChangeResult receipt={result} />}
      {changed && <p role="alert">{t('recheck')}</p>}
      {operation ? (
        <div className="space-y-2">
          {save.isError && <p role="alert">{t('lost')}</p>}
          <Button
            disabled={save.isPending}
            className="min-h-11"
            variant="outline"
            onClick={() => save.mutate(undefined)}
          >
            {t('lookup')}
          </Button>
        </div>
      ) : action ? (
        <section className="rounded-lg border p-3" aria-live="polite">
          <p className="mb-2 font-medium">
            {history
              ? h('revokeHint', { account: history })
              : action === 'disconnect'
                ? c('disconnectWarning')
                : t(action === 'pause' ? 'pauseHint' : 'resumeHint')}
          </p>
          {view.isError ? (
            <RequestFailure error={view.error} retry={() => void view.refetch()} />
          ) : view.data ? (
            <div className="space-y-2">
              <p>{t('choices', { chat: view.data.impact.chat, work: view.data.impact.work })}</p>
              <p>
                {t('calls', {
                  approvals: view.data.impact.approvals,
                  flight: view.data.impact.in_flight,
                  unknown: view.data.impact.unknown,
                  reads: view.data.impact.read_grants,
                })}
              </p>
              {view.data.impact.listing && <p>{t('listing')}</p>}
              {user?.actorId && !history && <GrantImpact owner={user.actorId} asset={id} />}
              <AffectedSessions items={view.data.affected} />
              <Button
                type="button"
                className="min-h-11"
                disabled={save.isPending || view.isFetching}
                onClick={() => save.mutate(view.data)}
              >
                {history
                  ? h('confirmRevoke')
                  : action === 'disconnect'
                    ? c('confirmDisconnect')
                    : t(action === 'pause' ? 'confirmPause' : 'confirmResume')}
              </Button>
            </div>
          ) : (
            <p>{c('loading')}</p>
          )}
          <Button
            type="button"
            className="mt-2 min-h-11"
            disabled={save.isPending}
            variant="outline"
            onClick={() => select(undefined)}
          >
            {c('cancel')}
          </Button>
        </section>
      ) : status !== 'disconnected' ? (
        <div className="flex flex-wrap gap-2">
          {!history && !unavailable && (status === 'active' || status === 'disabled') && (
            <Button
              type="button"
              className="min-h-11"
              variant="outline"
              onClick={() => open(status === 'active' ? 'pause' : 'resume')}
            >
              {t(status === 'active' ? 'pause' : 'resume')}
            </Button>
          )}
          <Button
            type="button"
            className="min-h-11"
            variant="outline"
            onClick={() => open('disconnect')}
          >
            {history ? h('revoke') : c('disconnect')}
          </Button>
        </div>
      ) : null}
    </div>
  )
}
