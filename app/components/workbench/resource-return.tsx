'use client'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useWorkbench } from '@/lib/workbench/context'
import { commissionRoute } from '@/lib/workbench/routes'
import { resolveLocation, type ReturnRoute } from '@/lib/workbench/resource-returns'
import { GrantEvidence } from './resource-grants'
import { UsageEvidence } from './resource-history'

export function ResourceReturn({ scope }: { scope: ReturnRoute }) {
  const { locale, user } = useWorkbench()
  const t = useTranslations('resourceReturn')
  const h = useTranslations('resourceHistory')
  const [expired, expire] = useState(false)
  const active = !expired && !!scope.actor_id && user?.actorId === scope.actor_id
  const query = useQuery({
    queryKey: ['workbench', 'resource-return', scope.actor_id, scope],
    queryFn: ({ signal }) => resolveLocation(scope, signal),
    enabled: active,
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchInterval: ({ state }) => (state.error ? false : 30000),
  })
  const row = query.data
  const until = row?.until
  useEffect(() => {
    if (until === undefined) return
    const check = () => {
      if (Date.now() >= until) expire(true)
    }
    const timer = window.setTimeout(check, Math.max(0, until - Date.now() + 1))
    document.addEventListener('visibilitychange', check)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [until])
  if (!active || query.isError)
    return (
      <p className="p-4" role="alert">
        {t('unavailable')}
      </p>
    )
  if (!row || query.isFetching)
    return (
      <p className="p-4" role="status">
        {t('checking')}
      </p>
    )
  const u = row.usage
  return (
    <section
      className="min-h-0 min-w-0 flex-1 space-y-3 overflow-y-auto p-4 text-sm [overflow-wrap:anywhere]"
      aria-label={t('title')}
    >
      <h2 className="text-base font-semibold">{t('title')}</h2>
      <p>
        {t('commission')} · {row.commission_id}
      </p>
      <p>
        {h('field.task_id')} · {row.task_id} · {t('state.' + row.state)}
      </p>
      {row.closed && <p>{t('closed')}</p>}
      <p>
        {t('delivery')} · {row.deliveries.join(' / ') || t('unverified')}
      </p>
      {u && (
        <article className="space-y-2 rounded-lg border p-3">
          <h3 className="font-medium">
            {[u.name ?? h('resource.' + u.resource), u.version, u.account, u.step]
              .filter(Boolean)
              .join(' · ')}
          </h3>
          <p>
            {['skill_read', 'method'].includes(u.action) ? h('labels.' + u.action) : u.action} ·{' '}
            {h('status.' + u.status)} · {new Date(u.at).toLocaleString(locale)}
          </p>
          <UsageEvidence row={u} />
        </article>
      )}
      {row.grant && <GrantEvidence owner={scope.actor_id} item={row.grant} />}
      <p className="text-muted-foreground">
        {t('checked', { time: new Date(row.checked_at).toLocaleTimeString(locale) })}
      </p>
      <div className="flex flex-wrap gap-4">
        <button className="min-h-10 underline" type="button" onClick={() => void query.refetch()}>
          {t('refresh')}
        </button>
        <Link
          className="inline-flex min-h-10 items-center underline"
          href={commissionRoute(locale, { ...row, id: row.commission_id })}
        >
          {t('open')}
        </Link>
      </div>
    </section>
  )
}
