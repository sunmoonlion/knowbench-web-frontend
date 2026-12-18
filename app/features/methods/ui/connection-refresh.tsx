'use client'

import Link from 'next/link'
import { conversationRoute, commissionRoute } from '@/lib/workbench/routes'
import { methodSkillCenterKey } from '@/lib/workbench/method-skill-center'
import { refreshHistory, receiveRefresh, type openInstallation } from '@/lib/workbench/capabilities'
import { RequestFailure } from '@/components/common/request-failure'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useWorkbench } from '@/lib/workbench/context'
import { WorkbenchError } from '@/lib/workbench/http'
import { checkOperations, type Asset, type RefreshReceipt } from '@/lib/workbench/capabilities'

function pending(key: string) {
  try {
    return sessionStorage.getItem(key)
  } catch {
    return null
  }
}

export function RefreshResult({ receipt }: { receipt: RefreshReceipt }) {
  const t = useTranslations('connectionRefresh')
  const { status, changes, held } = receipt
  const removed = new Set(changes.filter((c) => c.kind === 'removed').map((c) => c.name))
  const paused = held.filter((name) => !removed.has(name))
  return (
    <section className="my-2 min-w-0 space-y-2 rounded-lg border p-3 text-sm [overflow-wrap:anywhere]">
      <p role="status" className="font-medium">
        {status === 'complete'
          ? changes.length
            ? t('summary', { count: changes.length })
            : t('same')
          : t(status)}
      </p>
      {receipt.last_checked_at && (
        <p className="text-muted-foreground">{t('last', { time: receipt.last_checked_at })}</p>
      )}
      {paused.length > 0 && <p>{t('paused', { names: paused.join(', ') })}</p>}
      {changes.length > 0 && (
        <details>
          <summary className="min-h-11 cursor-pointer py-3">{t('details')}</summary>
          <ul className="divide-y">
            {changes.map((c) => (
              <li key={c.name} className="py-2">
                <strong>{c.name}</strong> · {t(c.kind)}
                {c.fields.length > 0 && <p>{c.fields.map((k) => t(k)).join(' · ')}</p>}
                {c.previous && <p className="text-xs">{t('before', { hash: c.previous })}</p>}
                {c.current && <p className="text-xs">{t('after', { hash: c.current })}</p>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}

export function ConnectionRefresh({
  asset,
  latest,
  affected,
  finished,
}: {
  asset: Asset
  latest?: RefreshReceipt | null
  affected: Awaited<ReturnType<typeof openInstallation>>['affected_sessions']
  finished: (receipt: RefreshReceipt) => Promise<void>
}) {
  const { csrfToken, user, locale } = useWorkbench()
  const [history, setHistory] = useState(false)
  const t = useTranslations('connectionRefresh')
  const c = useTranslations('capabilities')
  const key = 'sunmoon.mcp.refresh.' + user?.actorId + '.' + asset.id
  const [operation, remember] = useState(() => pending(key))
  const request = useMutation({
    retry: false,
    gcTime: 0,
    mutationFn: async () => {
      const prior = pending(key) ?? operation
      if (prior) return checkOperations(asset.id, prior)
      if (latest && (latest.status === 'fetching' || latest.status === 'unknown')) {
        const original = (await refreshHistory(asset.id)).items.find(
          (i) => i.discovery_id === latest.discovery_id,
        )
        if (!original) throw new Error('Original discovery missing')
        return original
      }
      const id = crypto.randomUUID()
      sessionStorage.setItem(key, id)
      remember(id)
      return checkOperations(asset.id, id, { csrfToken, revision: asset.revision })
    },
    onSuccess: async (receipt) => {
      if (!['fetching', 'unknown'].includes(receipt.status)) {
        sessionStorage.removeItem(key)
        remember(null)
        await finished(receipt)
      }
    },
    onError: (error) => {
      if (error instanceof WorkbenchError && [403, 409, 422].includes(error.status ?? 0)) {
        sessionStorage.removeItem(key)
        remember(null)
      }
    },
  })
  const receipt = request.data ?? latest
  const running = receipt?.status === 'fetching' || receipt?.status === 'unknown'
  return (
    <>
      {receipt && <RefreshResult receipt={receipt} />}
      {affected.length > 0 && (
        <div className="space-y-2 text-sm">
          <p>{t('affected')}</p>
          {affected.map((s) => (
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
      )}
      <details onToggle={(e) => setHistory(e.currentTarget.open)}>
        <summary className="min-h-11 cursor-pointer py-3 text-sm">{t('history')}</summary>
        {history && <RefreshHistory id={asset.id} />}
      </details>
      {request.isError && <p role="alert">{operation ? t('lost') : t('checkConnection')}</p>}
      {(operation || asset.status === 'active') && (
        <Button
          type="button"
          className="min-h-11"
          variant="outline"
          disabled={!user?.actorId || request.isPending}
          onClick={() => request.mutate()}
        >
          {request.isPending
            ? t('loading')
            : operation || running
              ? t('retrieve')
              : receipt?.status === 'incomplete'
                ? t('retry')
                : c('refreshTools')}
        </Button>
      )}
    </>
  )
}

function RefreshHistory({ id }: { id: string }) {
  const { csrfToken, user } = useWorkbench()
  const t = useTranslations('connectionRefresh')
  const [before, setBefore] = useState<string>()
  const client = useQueryClient()
  const key = [...methodSkillCenterKey, user?.actorId, 'refreshes', id, before]
  const query = useQuery({
    queryKey: key,
    queryFn: () => refreshHistory(id, before),
    gcTime: 0,
    retry: false,
  })
  const ack = useMutation({
    retry: false,
    gcTime: 0,
    mutationFn: (receipt: RefreshReceipt) => receiveRefresh(receipt, csrfToken),
    onSuccess: () => client.invalidateQueries({ queryKey: methodSkillCenterKey }),
  })
  if (query.isError)
    return <RequestFailure error={query.error} retry={() => void query.refetch()} />
  if (!query.data) return <p>{t('loading')}</p>
  return (
    <div className="space-y-2">
      {query.data.items.length === 0 && <p>{t('empty')}</p>}
      {query.data.items.map((r) => (
        <div key={r.discovery_id} className="py-1">
          <p>{t('record', { id: r.discovery_id.slice(0, 8), revision: r.revision })}</p>
          <RefreshResult receipt={r} />
          {r.unread && (
            <Button
              type="button"
              className="min-h-11"
              disabled={ack.isPending}
              variant="outline"
              onClick={() => ack.mutate(r)}
            >
              {t('seen')}
            </Button>
          )}
        </div>
      ))}
      {ack.isError && <RequestFailure error={ack.error} retry={() => void query.refetch()} />}
      {query.data.before && (
        <Button variant="outline" onClick={() => setBefore(query.data?.before ?? undefined)}>
          {t('older')}
        </Button>
      )}
      {before && (
        <Button variant="outline" onClick={() => setBefore(undefined)}>
          {t('latest')}
        </Button>
      )}
    </div>
  )
}
