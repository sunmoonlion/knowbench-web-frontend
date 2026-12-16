'use client'

import { useTranslations } from 'next-intl'
import type { RunControl, RunStep } from '@/contracts/workbench-v2'

export function CancellationReceipt({
  receipt,
  steps,
}: {
  receipt: NonNullable<RunControl['cancellation']>
  steps: RunStep[]
}) {
  const t = useTranslations('expert')
  const callStatus = useTranslations('businessApprovals.state')
  return (
    <section className="space-y-1 border-b px-4 py-3 text-sm" aria-label={t('stop.receipt')}>
      <h2 className="font-medium">{t('stop.receipt')}</h2>
      <p role="status">
        {t(`stop.turn.${receipt.turn}`)}{' '}
        {t(receipt.fees_pending ? 'stop.feesPending' : 'stop.fees')}
      </p>
      {receipt.calls.length ? (
        <ul>
          {receipt.calls.map((c) => {
            const step = steps.find((s) => s.attempts.some((a) => a.attempt_id === c.attempt_id))
            return (
              <li key={c.id} className="break-words">
                {step?.title} {t('stop.call', { id: c.id.slice(0, 8) })} · {callStatus(c.status)}
              </li>
            )
          })}
        </ul>
      ) : (
        <p>{t('stop.noCalls')}</p>
      )}
    </section>
  )
}
