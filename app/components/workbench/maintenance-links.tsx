'use client'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { RequestFailure } from '@/components/common/request-failure'
import { useWorkbench } from '@/lib/workbench/context'
import { routes } from '@/lib/workbench/routes'
import { needsKey } from '@/lib/workbench/operation-needs'
import { remember, recall } from '@/lib/workbench/operation-number'
import {
  begin,
  progress,
  handoffKey,
  withHandoff,
  type Origin,
  type Receipt,
} from '@/lib/workbench/resource-handoffs'

export function MaintenanceState({ receipt: r }: { receipt: Receipt }) {
  const t = useTranslations('maintenance')
  return (
    <div role="status" className="space-y-1 text-sm">
      <p>{t('status.' + r.status)}</p>
      {r.asset_revision !== null && <p>{t('version', { revision: r.asset_revision })}</p>}
      {r.source !== 'current' && <p>{t('source.' + r.source)}</p>}
    </div>
  )
}

export function MaintenanceLinks({
  origin,
  disabled = false,
  receiptOnly = false,
}: {
  origin: Origin
  disabled?: boolean
  receiptOnly?: boolean
}) {
  const { user } = useWorkbench()
  const owner = user?.actorId
  const key = JSON.stringify([
    'maintenance',
    owner,
    'session_id' in origin ? origin.session_id : origin.task_id,
    'need_id' in origin ? origin.need_id : 'request_id' in origin ? origin.request_id : null,
  ])
  return (
    <Launcher
      receiptOnly={receiptOnly}
      key={key}
      storageKey={key}
      origin={origin}
      disabled={disabled}
    />
  )
}

function Launcher({
  receiptOnly,
  storageKey,
  origin,
  disabled,
}: {
  receiptOnly: boolean
  storageKey: string
  origin: Origin
  disabled: boolean
}) {
  const { user, locale, csrfToken } = useWorkbench()
  const owner = user?.actorId
  const t = useTranslations('maintenance'),
    c = useTranslations('capabilities')
  const client = useQueryClient()
  const need = 'need_id' in origin ? origin.need_id : null
  const [returning] = useState(() =>
    typeof window === 'undefined' ||
    (need
      ? window.location.hash !== '#operation-' + need
      : window.location.hash.startsWith('#operation-'))
      ? undefined
      : z.uuid().safeParse(new URLSearchParams(window.location.search).get('maintenance')).data,
  )
  const [ref, update] = useState<string | null>(() => returning ?? recall(storageKey))
  const focused = useRef(false)
  const target = useRef<HTMLDivElement>(null)
  const session = 'session_id' in origin ? origin.session_id : null
  const task = 'task_id' in origin ? origin.task_id : null
  const request = 'request_id' in origin ? origin.request_id : null
  const receipt = useQuery({
    queryKey: handoffKey(owner, ref),
    queryFn: () => progress(ref!),
    enabled: !!ref && !!owner,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: 'always',
    // A popup and its source can both stay visible, without visibilitychange.
    refetchInterval: ({ state: { data } }) =>
      data?.source === 'current' &&
      (data.status === 'open' || data.status === 'authorizing') &&
      Date.parse(data.expires_at) > Date.now()
        ? 5000
        : false,
  })
  const r = receipt.isError ? undefined : receipt.data
  const match =
    !!r?.location &&
    (task
      ? r.location.task_id === task && r.location.request_id === (request ?? null)
      : r.location.session_id === session && !r.location.task_id && r.location.need_id === need)
  useEffect(() => {
    if (!ref || !owner) return
    const refresh = () => void client.invalidateQueries({ queryKey: handoffKey(owner, ref) })
    window.addEventListener('focus', refresh)
    const channel =
      typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('maintenance-' + ref)
    if (channel) channel.onmessage = refresh
    return () => {
      window.removeEventListener('focus', refresh)
      channel?.close()
    }
  }, [client, ref, owner])
  const revision = match ? r?.result_revision : null
  useEffect(() => {
    if (!match || !ref) return
    remember(storageKey, ref)
    if (returning === ref && !focused.current) {
      target.current?.focus()
      focused.current = true
    }
    if (revision) {
      if (session) void client.invalidateQueries({ queryKey: needsKey(session, owner) })
      void client.invalidateQueries({
        queryKey: task
          ? ['workbench', 'resource-permissions', owner, task]
          : ['capability-selection', session],
      })
    }
  }, [client, owner, ref, storageKey, match, revision, session, task, returning])
  const operation = useRef<{ id: string; key: string } | null>(null)
  const issue = useMutation({
    retry: false,
    gcTime: 0,
    mutationFn: ({ kind, id }: { kind: Receipt['kind']; id: string; tab: Window | null }) =>
      begin({ ...origin, kind, operation_id: id }, csrfToken),
    onSuccess: (result, { tab }) => {
      operation.current = null
      client.setQueryData(handoffKey(owner, result.reference), result)
      remember(storageKey, result.reference)
      update(result.reference)
      if (tab && !tab.closed)
        tab.location.replace(withHandoff(routes.methods(locale), result.reference))
    },
    onError: (_e, { tab }) => tab?.close(),
  })
  function open(kind: Receipt['kind']) {
    if (issue.isPending) return
    if (match && r && r.kind === kind && r.status === 'open' && r.source === 'current') {
      window.open(withHandoff(routes.methods(locale), r.reference), '_blank', 'noopener')
      return
    }
    const key = JSON.stringify([origin, kind])
    if (operation.current?.key !== key) operation.current = { key, id: crypto.randomUUID() }
    const tab = window.open('about:blank', '_blank')
    if (tab) tab.opener = null
    issue.mutate({ kind, id: operation.current.id, tab })
  }
  const shown = match || (!r?.location && ref !== returning)
  if (receiptOnly && !ref) return null
  return (
    <div ref={target} tabIndex={-1} className="min-w-0 space-y-2">
      <div className="flex flex-wrap gap-2">
        {!receiptOnly &&
          (['mcp', 'skill'] as const)
            .filter((kind) => !need || kind === 'mcp')
            .map((kind) => (
              <Button
                type="button"
                variant="outline"
                size="sm"
                key={kind}
                disabled={
                  disabled ||
                  issue.isPending ||
                  (!!ref && receipt.isPending) ||
                  (shown &&
                    r?.kind === kind &&
                    (r.status === 'authorizing' || r.status === 'unknown'))
                }
                onClick={() => open(kind)}
              >
                {c(kind === 'mcp' ? 'connections' : 'skills')}
              </Button>
            ))}
      </div>
      {!receiptOnly && issue.isError && (
        <RequestFailure error={issue.error} retry={() => open(issue.variables.kind)} />
      )}
      {receipt.isError && ref && (
        <RequestFailure error={receipt.error} retry={() => void receipt.refetch()} />
      )}
      {shown && r && (
        <>
          <MaintenanceState receipt={r} />
          <div className="flex flex-wrap items-center gap-3">
            <Link
              className="underline"
              target="_blank"
              rel="noopener"
              href={withHandoff(routes.methods(locale), r.reference)}
            >
              {t('inspect')}
            </Link>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={receipt.isFetching}
              onClick={() => void receipt.refetch()}
            >
              {t('check')}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
