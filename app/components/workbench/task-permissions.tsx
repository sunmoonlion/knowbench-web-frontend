'use client'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations, useFormatter } from 'next-intl'
import { Button } from '@/components/ui/button'
import { permissionList } from '@/contracts/native-approval'
import { useWorkbench } from '@/lib/workbench/context'
import { getJson, seg, sendJson } from '@/lib/workbench/http'
import { PermissionDetails } from './native-request'

export function useTaskPermissions(task: string, beat: number) {
  const { csrfToken } = useWorkbench()
  const client = useQueryClient()
  const base = ['workbench', 'native-permissions', task]
  const queryKey = [...base, beat]
  const path = '/api/workbench/tasks/' + seg(task) + '/native-permissions'
  const query = useQuery({
    queryKey,
    queryFn: () => getJson(permissionList, path),
    retry: false,
    refetchOnWindowFocus: true,
  })
  const revoke = useMutation({
    mutationFn: (ids: string[]) =>
      sendJson(permissionList, path + '/revoke', { csrfToken, body: { grant_ids: ids } }),
    onSuccess: (r) => {
      if (r.task_id === task) client.setQueryData(queryKey, r)
    },
    onSettled: () => client.invalidateQueries({ queryKey: base }),
    retry: false,
  })
  const page = !query.isError && query.data?.task_id === task ? query.data : null
  return { page, revoke, query }
}

export function TaskPermissions({ model }: { model: ReturnType<typeof useTaskPermissions> }) {
  const { page, query, revoke } = model
  const t = useTranslations('nativeApproval')
  const fmt = useFormatter()
  const date = (value: string) =>
    fmt.dateTime(new Date(value), { dateStyle: 'medium', timeStyle: 'medium' })
  if (!page)
    return (
      <p role="status">
        {query.isError ? t('unavailable') : t('checking')}
        {query.isError && (
          <Button variant="ghost" size="sm" onClick={() => void query.refetch()}>
            {t('refresh')}
          </Button>
        )}
      </p>
    )
  const locked = revoke.isPending || query.isFetching
  const story = (row: (typeof page.active)[number]) => (
    <details className="mt-2 text-xs [overflow-wrap:anywhere]">
      <summary className="cursor-pointer">{t('origin')}</summary>
      <p>
        {t('since')} {date(row.created_at)}
      </p>
      <p>
        {t('turnId')} <code>{row.turn_id}</code>
      </p>
      <p>
        {t('item')} <code>{row.item_id}</code>
      </p>
      <p>
        {t('request')} <code>{row.request_id}</code>
      </p>
    </details>
  )
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h3 className="font-medium">{t('active', { count: page.count })}</h3>
        {page.count > 0 && (
          <Button
            variant="outline"
            size="sm"
            disabled={locked}
            onClick={() => revoke.mutate(page.active.map((g) => g.id))}
          >
            {t('all')}
          </Button>
        )}
      </div>
      {revoke.isError && (
        <p role="alert">
          {t('unconfirmed')}{' '}
          <Button size="sm" variant="ghost" onClick={() => void query.refetch()}>
            {t('refresh')}
          </Button>
        </p>
      )}
      {page.count === 0 && <p className="text-muted-foreground">{t('empty')}</p>}
      {page.active.map((row) => (
        <article key={row.id} className="space-y-2 rounded-lg border p-3">
          <PermissionDetails scope={row.scope} />
          {story(row)}
          <Button
            variant="outline"
            size="sm"
            disabled={locked}
            onClick={() => revoke.mutate([row.id])}
          >
            {t('revoke')}
          </Button>
        </article>
      ))}
      {page.history.length > 0 && (
        <details>
          <summary className="cursor-pointer">{t('history')}</summary>
          {page.history.map((row) => (
            <article key={row.id} className="mt-2 border-t py-2">
              <p>
                {row.revoked_at
                  ? t('revoked', { time: date(row.revoked_at) })
                  : row.expired_at
                    ? t('expired', { time: date(row.expired_at) })
                    : t('unresolved')}
              </p>
              <PermissionDetails scope={row.scope} />
              {story(row)}
            </article>
          ))}
        </details>
      )}
    </section>
  )
}
