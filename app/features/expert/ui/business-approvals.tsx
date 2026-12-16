import { useMutation, useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { RequestFailure } from '@/components/common/request-failure'
import { Button } from '@/components/ui/button'
import { PendingConnectorAction } from '@/components/workbench/capability-action-card'
import { useWorkbench } from '@/lib/workbench/context'
import {
  type BusinessItem,
  businessApprovals,
  previewWithdrawal,
  withdrawApprovals,
} from '../api/business-approvals'

const describe = (row: BusinessItem) => [row.title, row.path.join(' / '), row.operation].join(' · ')

export function BusinessApprovals({
  task,
  session,
  live,
}: {
  task: string
  session: string
  live: boolean
}) {
  const { csrfToken, user } = useWorkbench()
  const t = useTranslations('businessApprovals')
  const [selected, setSelected] = useState<string[]>([])
  const [viewCall, setViewCall] = useState<string | null>(null)
  const list = useQuery({
    queryKey: ['workbench', 'business-approvals', task, user?.actorId, live],
    queryFn: () => businessApprovals(task),
    refetchInterval: live ? 5000 : false,
  })
  const preview = useMutation({
    mutationFn: (ids: string[] | null) => previewWithdrawal(task, csrfToken, ids),
    retry: false,
    onSuccess: () => void list.refetch(),
  })
  const confirm = useMutation({
    mutationFn: (input: Parameters<typeof withdrawApprovals>[2]) =>
      withdrawApprovals(task, csrfToken, input),
    retry: false,
    onSuccess: async () => {
      setSelected([])
      await list.refetch()
    },
  })
  const items = list.data?.items ?? []
  const remaining = items.flatMap((i) =>
    i.status === 'approved' && i.decision_id ? [i.decision_id] : [],
  )
  const chosen = remaining.filter((id) => selected.includes(id))
  const impact = preview.data
  const result = confirm.data
  const locked =
    preview.isPending || confirm.isPending || !!(impact && !result && impact.items.length)
  function check(ids: string[] | null) {
    confirm.reset()
    preview.mutate(ids)
  }
  if (!items.length && !impact && !list.isError) return null
  return (
    <section className="m-3 space-y-3 rounded-lg border p-3 text-sm">
      <h3 className="font-medium">{t('title')}</h3>
      {list.isError && <RequestFailure error={list.error} retry={() => void list.refetch()} />}
      <ul className="divide-y">
        {items.map((row) => {
          const id = row.decision_id
          const can = id && row.status === 'approved' && !list.isError
          return (
            <li key={row.path.join('/')} className="space-y-2 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex min-w-0 flex-1 items-center gap-2 break-all">
                  {can && (
                    <input
                      type="checkbox"
                      disabled={locked}
                      checked={chosen.includes(id)}
                      onChange={(e) =>
                        setSelected(
                          e.target.checked
                            ? [...chosen, id]
                            : chosen.filter((value) => value !== id),
                        )
                      }
                    />
                  )}
                  {describe(row)}
                </label>
                <span>{t(`state.${row.status}`)}</span>
                {can && (
                  <Button variant="outline" size="sm" disabled={locked} onClick={() => check([id])}>
                    {t('one')}
                  </Button>
                )}
                {row.call_id && row.status !== 'awaiting_approval' && (
                  <Button
                    variant="outline"
                    size="sm"
                    aria-expanded={viewCall === row.call_id}
                    onClick={() => setViewCall(viewCall === row.call_id ? null : row.call_id)}
                  >
                    {t(viewCall === row.call_id ? 'hide' : 'receipt')}
                  </Button>
                )}
              </div>
              {row.call_id && row.call_id === viewCall && (
                <PendingConnectorAction sessionId={session} callId={row.call_id} />
              )}
            </li>
          )
        })}
      </ul>
      {remaining.length > 0 && !list.isError && (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={locked || !chosen.length}
            onClick={() => check(chosen)}
          >
            {t('selected', { count: chosen.length })}
          </Button>
          <Button variant="outline" size="sm" disabled={locked} onClick={() => check(null)}>
            {t('all')}
          </Button>
        </div>
      )}
      {preview.isError && <p role="alert">{t('previewFailed')}</p>}
      {impact && !result && (
        <div className="bg-muted/50 space-y-2 rounded-md p-3">
          <p className="font-medium">{t('impact', { count: impact.items.length })}</p>
          <ul>
            {impact.items.map((item) => (
              <li key={item.decision_id}>{describe(item)}</li>
            ))}
            {impact.excluded.map((item) => (
              <li key={item.decision_id}>
                {describe(item)} · {t(`state.${item.status}`)}
              </li>
            ))}
          </ul>
          <p>
            {t('unaffected', {
              done: impact.completed,
              started: impact.in_progress,
              unknown: impact.unknown,
            })}
          </p>
          {impact.items.length > 0 && <p>{t('consequence')}</p>}
          {confirm.isError && <p role="alert">{t('retry')}</p>}
          <div className="flex flex-wrap gap-2">
            {impact.items.length > 0 && (
              <Button
                disabled={confirm.isPending}
                onClick={() => confirm.mutate(impact.confirmation)}
              >
                {t(confirm.isError ? 'retryReceipt' : 'confirm')}
              </Button>
            )}
            <Button
              variant="outline"
              disabled={confirm.isPending}
              onClick={() => {
                preview.reset()
                confirm.reset()
                void list.refetch()
              }}
            >
              {t(confirm.isError || !impact.items.length ? 'close' : 'cancel')}
            </Button>
          </div>
        </div>
      )}
      {result && impact && (
        <div role="status">
          <p>{t('actual', { count: result.revoked_count })}</p>
          <ul>
            {result.results.map((row, index) => (
              <li key={row.decision_id}>
                {describe(impact.items[index])} · {t(`state.${row.status}`)}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
