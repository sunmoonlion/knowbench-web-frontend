'use client'

import { useEffect, useEffectEvent, useState, type RefObject } from 'react'
import { useTranslations, useFormatter } from 'next-intl'
import { Button } from '@/components/ui/button'
import type {
  AssistanceQuote,
  AssistanceRequest,
  AssistanceReceipt,
  ExplanationPermission,
  PermissionCommand,
} from '@/lib/program-editor/assistance'
import { useEditor } from '../host'
import { pendingSubmission } from './pending-submission'
import { TurnPrice } from './turn-receipt'

type Open = { revision: number; stamp: string }

export function usePermission(
  anchor: string,
  id: string,
  opening: RefObject<string | undefined>,
  eligible: Open | null,
  receive: (result: AssistanceReceipt) => void,
) {
  const { csrfToken, explanationPermission } = useEditor()
  const pending = pendingSubmission(anchor + '/permission')
  const [unknown, track] = useState(pending.read)
  const [permission, save] = useState<ExplanationPermission>()
  const [problem, fail] = useState(false)
  const request = (body: PermissionCommand) => explanationPermission(id, body, csrfToken)
  const accept = (result: ExplanationPermission) => {
    pending.clear(result.operation_id)
    track(pending.read())
    fail(false)
    save(result)
    if (result.receipt) receive(result.receipt)
  }
  const check = async (operation_id: string) => {
    opening.current = undefined
    const result = await request({ action: 'check', operation_id })
    if (!result) throw Error()
    accept(result)
  }
  const send = async (body: Exclude<PermissionCommand, { action: 'check' }>) => {
    const op = body.action === 'allow' ? body.approval.operation_id : body.operation_id
    try {
      const result = await pending.submit(() => request(body), op)
      if (!result) throw Error()
      accept(result)
    } catch {
      track(pending.read())
      fail(true)
    }
  }
  const allow = (request: AssistanceRequest, offer: AssistanceQuote) => {
    opening.current = undefined
    return send({
      action: 'allow',
      approval: { ...request, basis: offer.basis, operation_id: crypto.randomUUID() },
    })
  }
  const start = useEffectEvent(async (signal: AbortSignal) => {
    if (!eligible || opening.current !== eligible.stamp || pending.read() !== null) return
    const { revision, stamp } = eligible
    try {
      const saved = await request({ action: 'check', operation_id: null })
      if (signal.aborted || opening.current !== stamp) return
      opening.current = undefined
      if (!saved) return
      if (saved.stamp !== stamp || saved.revision !== revision) {
        fail(true)
        return
      }
      accept(saved)
      if (saved.status === 'allowed') {
        await send({ action: 'complete', operation_id: saved.operation_id, revision, stamp })
      }
    } catch {
      if (!signal.aborted) fail(true)
    }
  })
  const stamp = eligible?.stamp
  useEffect(() => {
    if (!stamp || opening.current !== stamp) return
    const controller = new AbortController()
    const timer = setTimeout(() => void start(controller.signal), 0)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [stamp, opening])

  return {
    permission,
    unknown,
    problem,
    check,
    allow,
    withdraw: (operation_id: string) => send({ action: 'withdraw', operation_id }),
  }
}

export function PermissionNotice({
  control,
  paused,
  perform,
  revision,
  row,
}: {
  control: ReturnType<typeof usePermission>
  paused: boolean
  perform: (task: () => Promise<void>) => void
  revision?: number
  row: AssistanceReceipt | null
}) {
  const t = useTranslations('programAssistance')
  const fmt = useFormatter()
  const { permission: p, unknown, problem } = control
  if (unknown)
    return (
      <div role="alert" className="space-y-2">
        <p>{t('permissionUnknown')}</p>
        <Button
          type="button"
          variant="outline"
          disabled={paused}
          onClick={() => perform(() => control.check(unknown))}
        >
          {t('checkPermission')}
        </Button>
      </div>
    )
  const receipt = row?.operation_id === p?.operation_id ? row : p?.receipt
  const pending =
    receipt &&
    receipt.meter === 'not_called' &&
    (receipt.state === 'queued' || receipt.state === 'processing')
  const visible = p && p.revision === revision && (p.status !== 'used' || pending)
  return (
    <>
      {problem && <p role="alert">{t('permissionFailed')}</p>}
      {visible && (
        <div className="space-y-2 rounded-lg border p-3">
          {p.status !== 'used' && <p role="status">{t('permission.' + p.status)}</p>}
          {p.status === 'allowed' && (
            <>
              <p>
                {t('lines', {
                  first: p.first_line,
                  last: p.last_line,
                  time: fmt.dateTime(new Date(p.expires_at), {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  }),
                })}
              </p>
              <TurnPrice view={p.offer} />
            </>
          )}
          {(p.status === 'allowed' || p.status === 'used') && (
            <Button
              type="button"
              variant="outline"
              disabled={paused}
              onClick={() => perform(() => control.withdraw(p.operation_id))}
            >
              {t('withdraw')}
            </Button>
          )}
        </div>
      )}
    </>
  )
}
