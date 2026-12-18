'use client'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useEffect, type ReactNode } from 'react'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { RequestFailure } from '@/components/common/request-failure'
import { MaintenanceState } from '@/components/workbench/maintenance-links'
import { useWorkbench } from '@/lib/workbench/context'
import { routes } from '@/lib/workbench/routes'
import {
  cancel,
  choose,
  progress,
  handoffKey,
  original,
  type Receipt,
} from '@/lib/workbench/resource-handoffs'

export function Maintenance({
  reference,
  authorization,
  children,
}: {
  reference: string
  authorization: (id: string, reference: string) => ReactNode
  children: (r: Receipt) => ReactNode
}) {
  const t = useTranslations('maintenance'),
    c = useTranslations('capabilities')
  const { user, locale, csrfToken } = useWorkbench()
  const key = handoffKey(user?.actorId, reference)
  const valid = z.uuid().safeParse(reference).success
  const query = useQuery({
    queryKey: key,
    queryFn: () => progress(reference),
    enabled: valid && !!user?.actorId,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: 'always',
  })
  const client = useQueryClient()
  const stop = useMutation({
    mutationFn: () => cancel(reference, csrfToken),
    retry: false,
    onSuccess: (r) => client.setQueryData(key, r),
    onError: () => void query.refetch(),
  })
  const revision = query.data?.result_revision
  useEffect(() => {
    if (!revision || typeof BroadcastChannel === 'undefined') return
    const channel = new BroadcastChannel('maintenance-' + reference)
    channel.postMessage(null)
    channel.close()
  }, [reference, revision])
  if (!valid) return <p role="alert">{t('invalid')}</p>
  if (query.isError)
    return <RequestFailure error={query.error} retry={() => void query.refetch()} />
  const r = query.data
  if (!r) return <p>{c('loading')}</p>
  const back = original(locale, r)
  const active = r.source === 'current' && r.status === 'open'
  return (
    <div className="min-w-0 space-y-4">
      <section className="bg-muted space-y-3 rounded-xl p-4">
        <MaintenanceState receipt={r} />
        <div className="flex flex-wrap items-center gap-3">
          {back && (
            <Link className="text-sm underline" href={back}>
              {c('returnToConversation')}
            </Link>
          )}
          {r.asset_id && (
            <Link
              className="text-sm underline"
              href={routes.methods(locale) + '?kind=' + r.kind + '&asset=' + r.asset_id}
            >
              {t('view')}
            </Link>
          )}
          <Button
            size="sm"
            variant="outline"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            {t('check')}
          </Button>
          {active && (
            <Button
              size="sm"
              variant="outline"
              disabled={stop.isPending}
              onClick={() => stop.mutate()}
            >
              {t('cancel')}
            </Button>
          )}
        </div>
        {stop.isError && <RequestFailure error={stop.error} retry={() => void query.refetch()} />}
      </section>
      {r.authorization_id && authorization(r.authorization_id, r.reference)}
      {active && children(r)}
    </div>
  )
}

export function ConfirmVersion({
  reference,
  pin,
}: {
  reference: string
  pin: { id: string; revision: number }
}) {
  const t = useTranslations('maintenance')
  const { user, csrfToken } = useWorkbench()
  const key = handoffKey(user?.actorId, reference)
  const client = useQueryClient()
  const check = () => void client.invalidateQueries({ queryKey: key })
  const save = useMutation({
    mutationFn: () => choose(reference, pin, csrfToken),
    retry: false,
    onSuccess: (r) => client.setQueryData(key, r),
    onError: check,
  })
  return (
    <>
      <Button size="sm" disabled={save.isPending} onClick={() => save.mutate()}>
        {t('choice')}
      </Button>
      {save.isError && <RequestFailure error={save.error} retry={check} />}
    </>
  )
}

export function useCheckResult(reference: string | null) {
  const { user } = useWorkbench()
  const client = useQueryClient()
  return () => {
    if (reference) void client.invalidateQueries({ queryKey: handoffKey(user?.actorId, reference) })
  }
}
