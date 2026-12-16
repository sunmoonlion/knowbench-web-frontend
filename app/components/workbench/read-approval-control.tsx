'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { RequestFailure } from '@/components/common/request-failure'
import { Button } from '@/components/ui/button'
import { useWorkbench } from '@/lib/workbench/context'
import { recall, remember } from '@/lib/workbench/operation-number'
import { WorkbenchError } from '@/lib/workbench/http'
import {
  readPreview,
  readReceipt,
  withdrawRead,
  type ReadReceipt,
} from '@/lib/workbench/read-approvals'

type Props = { approvalId: string; sessionId: string; owner: string; revoked: boolean }

export function ReadApprovalControl(props: Props) {
  const { user } = useWorkbench()
  if (!user?.actorId || user.actorId !== props.owner) return null
  return <Withdrawal key={props.owner + '/' + props.approvalId} {...props} />
}

function Withdrawal({ approvalId: id, sessionId, owner, revoked }: Props) {
  const { csrfToken, locale } = useWorkbench()
  const t = useTranslations('capabilities')
  const client = useQueryClient()
  const key = ['workbench', 'read-approval', owner, id]
  const storage = key.join('/')
  const [uncertain, setUncertain] = useState(() => recall(storage))
  const [open, setOpen] = useState(!!uncertain)
  const [saved, setSaved] = useState<ReadReceipt | null>(null)
  const preview = useQuery({
    queryKey: [...key, sessionId],
    queryFn: () => readPreview(id, sessionId),
    enabled: open && !uncertain && !saved,
    retry: false,
    staleTime: 0,
    gcTime: 0,
  })
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['capability-calls', sessionId] })
    void client.invalidateQueries({ queryKey: ['workbench', 'resource-history', owner] })
    void client.invalidateQueries({ queryKey: ['workbench', 'resource-grants', owner] })
    void client.invalidateQueries({ queryKey: [...key, sessionId], exact: true })
  }
  const accept = (result: ReadReceipt) => {
    remember(storage, null)
    setSaved(result)
    setUncertain(null)
    refresh()
  }
  const lookup = useQuery({
    queryKey: [...key, 'receipt', uncertain],
    queryFn: () => readReceipt(id, uncertain!),
    enabled: !!uncertain,
    refetchOnWindowFocus: false,
    gcTime: 0,
    retry: false,
  })
  const action = useMutation({
    retry: false,
    mutationFn: (body: { operation_id: string; revision: string }) => {
      remember(storage, body.operation_id)
      return withdrawRead(id, body, csrfToken)
    },
    onSuccess: accept,
    onError: (error, body) => {
      const status = error instanceof WorkbenchError ? error.status : undefined
      if (status && [400, 403, 404, 409, 422].includes(status)) {
        remember(storage, null)
        refresh()
      } else setUncertain(body.operation_id)
    },
  })
  const view = preview.isError ? undefined : preview.data
  const receipt = saved ?? lookup.data ?? view?.receipt
  const closed = revoked || !!receipt
  const unavailable = lookup.error instanceof WorkbenchError && lookup.error.status === 404
  const close = () => {
    if (lookup.data) accept(lookup.data)
    setOpen(false)
    action.reset()
  }
  return (
    <div className="mt-2 min-w-0 space-y-2 [overflow-wrap:anywhere] [&_button]:h-auto [&_button]:min-h-11 [&_button]:max-w-full [&_button]:whitespace-normal">
      {closed && <p role="status">{t('readRevoked')}</p>}
      {!open ? (
        <Button variant="outline" onClick={() => setOpen(true)}>
          {t(closed || uncertain ? 'readReceipt' : 'revokeRead')}
        </Button>
      ) : (
        <section aria-label={t('readPreview')} className="space-y-2 rounded-md border p-2 sm:p-3">
          <h4 className="font-semibold">{t('readPreview')}</h4>
          <p>{t('readNumber', { id })}</p>
          {receipt ? (
            <div role="status">
              <p>
                {t('readStopped', { time: new Date(receipt.withdrawn_at).toLocaleString(locale) })}
              </p>
              <p>
                {t('readReceipt')} · {receipt.operation_id}
              </p>
            </div>
          ) : uncertain ? (
            <div className="space-y-2">
              <p role="status">
                {t('readFinding')} · {uncertain}
              </p>
              {lookup.isError && (
                <RequestFailure error={lookup.error} retry={() => void lookup.refetch()} />
              )}
              {unavailable && (
                <Button
                  variant="outline"
                  onClick={() => {
                    remember(storage, null)
                    setUncertain(null)
                    action.reset()
                    refresh()
                  }}
                >
                  {t('refreshRead')}
                </Button>
              )}
            </div>
          ) : preview.isError ? (
            <RequestFailure error={preview.error} retry={() => void preview.refetch()} />
          ) : view ? (
            <>
              <p>
                {view.operation} · {new Date(view.expires_at).toLocaleString(locale)}
              </p>
              {view.resources.map((r, i) => (
                <p key={i}>
                  {r.resource_role} · {r.values.join(', ')}
                </p>
              ))}
              <p>{view.impact ? t('readCounts', view.impact) : t('readPartial')}</p>
              <p>{t('readScopeOnly')}</p>
              {action.isError && (
                <RequestFailure
                  error={action.error}
                  retry={() => {
                    action.reset()
                    void preview.refetch()
                  }}
                />
              )}
              {view.state === 'expired' ? (
                <p role="status">{t('readExpired')}</p>
              ) : (
                !closed && (
                  <Button
                    disabled={action.isPending || preview.isFetching}
                    onClick={() =>
                      action.mutate({ operation_id: crypto.randomUUID(), revision: view.revision })
                    }
                  >
                    {t('stopOneRead')}
                  </Button>
                )
              )}
            </>
          ) : (
            <p role="status">{t('loadingApproval')}</p>
          )}
          <div>
            <Button variant="outline" disabled={action.isPending} onClick={close}>
              {t('closeRead')}
            </Button>
          </div>
        </section>
      )}
    </div>
  )
}
