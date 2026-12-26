'use client'

import { useMutation } from '@tanstack/react-query'
import { useLocale, useNow, useTranslations } from 'next-intl'
import { useEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { OriginalOrigin } from '@/components/program-editor/shared/trial-originals'
import { useWorkbench } from '@/lib/workbench/context'
import {
  checkOriginal,
  type OriginalChoice,
  type OriginalReceipt,
  type OriginalSource,
} from '@/lib/workbench/program-original'

export function ProgramOriginal({ source, owner }: { source: OriginalSource; owner: string }) {
  const { user } = useWorkbench()
  if (!user?.actorId || user.actorId !== owner) return null
  return <OriginalAction key={JSON.stringify(source)} source={source} />
}

function OriginalAction({ source }: { source: OriginalSource }) {
  const t = useTranslations('programOriginal')
  const { csrfToken } = useWorkbench()
  const request = useMutation({
    mutationFn: (choice?: OriginalChoice) => checkOriginal(source, csrfToken, choice),
    retry: false,
    gcTime: 0,
  })
  // Mutation notifications can arrive after a second click. Keep this receipt
  // locked until the next response or error has actually replaced the controls.
  const busy = useRef(false)
  useEffect(() => {
    if (request.data || request.error) busy.current = false
  }, [request.data, request.error])
  function submit(choice?: OriginalChoice) {
    if (busy.current || request.isPending) return
    busy.current = true
    request.mutate(choice)
  }
  const receipt = request.data
  const paired = 'device_id' in source
  return (
    <section className="space-y-2 pt-2" aria-label={t('title')} aria-busy={request.isPending}>
      <div aria-live="polite">
        {request.isPending && (
          <p>{t(paired && request.variables?.action === 'download' ? 'selecting' : 'checking')}</p>
        )}
        {request.isError && <p role="alert">{t(request.variables ? 'lost' : 'unavailable')}</p>}
        {receipt && <OriginalDetails receipt={receipt} />}
      </div>
      <div className="flex flex-wrap gap-2">
        {receipt?.status === 'available' && (
          <Button
            type="button"
            className="min-h-11"
            onClick={() => submit({ action: 'download', basis: receipt.basis })}
          >
            {t(paired ? 'select' : 'download')}
          </Button>
        )}
        {receipt && (receipt.status === 'requesting' || receipt.status === 'staged') && (
          <Button
            type="button"
            className="min-h-11"
            variant="outline"
            onClick={() => submit({ action: 'discard', basis: receipt.basis })}
          >
            {t('discard')}
          </Button>
        )}
        <Button
          type="button"
          className="min-h-11"
          variant="outline"
          disabled={request.isPending}
          onClick={() => submit()}
        >
          {t(request.isIdle ? 'open' : 'refresh')}
        </Button>
      </div>
    </section>
  )
}

function OriginalDetails({ receipt }: { receipt: OriginalReceipt }) {
  const t = useTranslations('programOriginal')
  const locale = useLocale()
  const time = (s: string) => new Date(s).toLocaleString(locale)
  const { target, status, approved_at, received_at, expires_at, cleared_at } = receipt
  return (
    <div className="space-y-1">
      <strong>
        {receipt.trial_task_id && status === 'staged'
          ? t('assigned', { task: receipt.trial_task_id })
          : t(status === 'available' && 'device_id' in target ? 'localConsent' : status)}
      </strong>
      {receipt.trial_task_id && status !== 'staged' && (
        <p>{t('assigned', { task: receipt.trial_task_id })}</p>
      )}
      {receipt.trial_task_id && (
        <p>
          {receipt.program_received_at
            ? t('delivered', { time: time(receipt.program_received_at) })
            : t('pendingDelivery')}
        </p>
      )}
      <p>
        <OriginalOrigin target={target} />
      </p>
      <p>{t('workspace', { id: target.workspace, revision: target.workspace_revision })}</p>
      <p>{t('purpose', { minutes: target.retention_minutes })}</p>
      {approved_at && <p>{t('approved', { time: time(approved_at) })}</p>}
      {received_at && <p>{t('received', { time: time(received_at) })}</p>}
      {expires_at && !cleared_at && ['requesting', 'staged'].includes(status) && (
        <Expiry at={expires_at} />
      )}
      {cleared_at ? (
        <p>{t('cleared', { time: time(cleared_at) })}</p>
      ) : (
        ['expired', 'revoked'].includes(status) && <p>{t('pending')}</p>
      )}
    </div>
  )
}

function Expiry({ at }: { at: string }) {
  const t = useTranslations('programOriginal')
  const locale = useLocale()
  const now = useNow({ updateInterval: 1000 })
  return (
    <p>
      {now.getTime() >= Date.parse(at)
        ? t('due')
        : t('until', { time: new Date(at).toLocaleString(locale) })}
    </p>
  )
}
