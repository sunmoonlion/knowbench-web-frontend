'use client'

import { useMutation } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { RequestFailure, requestFailureKind } from '@/components/common/request-failure'
import { useWorkbench } from '@/lib/workbench/context'
import { WorkbenchError } from '@/lib/workbench/http'
import {
  keyOf,
  withdrawMaterial,
  type Receipt,
  type MaterialReceipt,
} from '@/lib/workbench/material-uses'
import { recall, remember } from '@/lib/workbench/operation-number'

type Review = { key: string; preview: string }
type Request = { key: string; operation: string; receipt: Receipt }
type Refresh = () => Promise<unknown>

export function lostMaterialAccess(error: unknown): boolean {
  return ['authentication', 'forbidden', 'notFound', 'differentAccount', 'contract'].includes(
    requestFailureKind(error),
  )
}

function refused(error: unknown): boolean {
  return (
    error instanceof WorkbenchError &&
    [400, 401, 403, 404, 409, 422].includes(error.status ?? 0) &&
    error.code !== 'capability_outcome_unknown'
  )
}

type ReviewState = {
  receipt: Receipt | undefined
  reviewing: boolean
  changed: boolean
  pending: boolean
  unknown: string | null
  failure: Error | null
  start: () => void
  cancel: () => void
  confirm: () => void
  refresh: Refresh
}

export function useMaterialWithdrawal(
  source: Receipt | null | undefined,
  refresh: Refresh,
): ReviewState {
  const { user, csrfToken } = useWorkbench()
  const key = source ? `material-withdraw:${user?.actorId}:${keyOf(source)}` : ''
  const [review, setReview] = useState<Review>()
  const mutation = useMutation({
    retry: false,
    mutationFn: async (request: Request): Promise<Receipt> => {
      remember(request.key, request.operation)
      return withdrawMaterial(request.receipt, request.operation, csrfToken)
    },
    onSettled: async (saved, error, request): Promise<void> => {
      if (saved || refused(error)) remember(request.key, null)
      await refresh()
    },
  })
  const same = mutation.variables?.key === key
  const receipt = same && mutation.data ? mutation.data : (source ?? undefined)
  const sent =
    same && mutation.variables && !refused(mutation.error)
      ? mutation.variables.operation
      : key
        ? recall(key)
        : null
  const unknown = sent && sent !== receipt?.withdrawal_id ? sent : null
  useEffect(() => {
    if (key && source?.withdrawal_id && recall(key) === source.withdrawal_id) remember(key, null)
  }, [key, source?.withdrawal_id])
  const shown = review?.key === key
  const reviewing = shown && review?.preview === receipt?.preview_id
  function confirm(): void {
    if (
      !receipt ||
      !reviewing ||
      mutation.isPending ||
      unknown ||
      receipt.state !== 'active' ||
      Date.parse(receipt.expires_at) <= Date.now()
    )
      return
    setReview(undefined)
    mutation.mutate({ key, receipt, operation: crypto.randomUUID() })
  }
  return {
    receipt,
    reviewing,
    changed: shown && !reviewing,
    pending: mutation.isPending,
    unknown,
    failure: same && refused(mutation.error) ? mutation.error : null,
    start: (): void => {
      if (!receipt || unknown) return
      mutation.reset()
      setReview({ key, preview: receipt.preview_id })
    },
    cancel: (): void => setReview(undefined),
    confirm,
    refresh,
  }
}

export function MethodPath({ read }: { read: MaterialReceipt['read'] }): React.JSX.Element {
  const t = useTranslations('capabilities')
  return (
    <details className="break-all">
      <summary className="min-h-11 cursor-pointer py-2">
        {t('materialPath', { count: read.path.length })}
      </summary>
      <p>{t('materialTask', { id: read.task_id })}</p>
      <ol className="ml-5 list-decimal">
        {read.path.map((node) => (
          <li key={node.call_id}>
            {node.method_id}
            {node.version && ' · v' + node.version}
            <p>{node.definition_digest}</p>
            <p>{t('operationId', { id: node.call_id })}</p>
          </li>
        ))}
      </ol>
    </details>
  )
}

export function MaterialWithdrawal({
  state,
  active,
  disabled = false,
  closed = false,
}: {
  state: ReviewState
  active: boolean
  disabled?: boolean
  closed?: boolean
}): React.JSX.Element | null {
  const t = useTranslations('capabilities')
  const r = state.receipt
  if (!r) return null
  const method = 'read' in r
  const off = state.pending || disabled
  return (
    <div className="space-y-2 [overflow-wrap:anywhere]">
      <p>{t('materialReceipt', { id: r.grant_id, revision: r.revision })}</p>
      {r.withdrawal_id && <p>{t('operationId', { id: r.withdrawal_id })}</p>}
      {state.unknown ? (
        <div role="status">
          <p>{t('materialUnknown', { id: state.unknown })}</p>
          <Button variant="outline" disabled={state.pending} onClick={() => void state.refresh()}>
            {t('materialCheck')}
          </Button>
        </div>
      ) : (
        <>
          <p role="status">
            {t(
              r.state === 'revoked'
                ? method
                  ? 'materialWithdrawn'
                  : 'itemWithdrawn'
                : !active
                  ? 'materialExpired'
                  : method
                    ? 'materialActive'
                    : 'itemActive',
            )}
          </p>
          {state.failure && (
            <RequestFailure error={state.failure} retry={() => void state.refresh()} />
          )}
          {active && state.changed && <p role="status">{t('materialChanged')}</p>}
          {active &&
            !closed &&
            (state.reviewing ? (
              <div className="space-y-2">
                <p>{t(method ? 'materialImpact' : 'itemImpact')}</p>
                <p>
                  {t(method ? 'materialActivity' : 'itemActivity', {
                    released: r.released,
                    pending: r.in_flight,
                  })}
                </p>
                {!method && (
                  <p>{t('itemRemaining', { items: r.other_items, independent: r.independent })}</p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button variant="destructive" disabled={off} onClick={state.confirm}>
                    {t('materialConfirm')}
                  </Button>
                  <Button variant="outline" disabled={off} onClick={state.cancel}>
                    {t('materialKeep')}
                  </Button>
                </div>
              </div>
            ) : (
              <Button variant="outline" disabled={off} onClick={state.start}>
                {t(method ? 'materialRevoke' : 'itemRevoke')}
              </Button>
            ))}
        </>
      )}
    </div>
  )
}
