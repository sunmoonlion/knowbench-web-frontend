'use client'

import { useTranslations } from 'next-intl'
import type { z } from 'zod'
import type { personalOffer, turnReceipt } from '@/lib/program-editor/bounded-turn'

type Offer = z.infer<typeof personalOffer>
type Receipt = z.infer<typeof turnReceipt>

export function TurnPrice({ view }: { view: Offer | Receipt }) {
  const t = useTranslations('wordingRequest')
  return (
    <>
      <p>
        {view.provider} · {view.model}
      </p>
      <p>{t('cost', { maximum: view.maximum, currency: view.currency })}</p>

      {'basis' in view ? (
        <>
          <p>{t('recipient', { connection: view.connection, version: view.version })}</p>
          <p>
            <bdi>{view.destination}</bdi>
          </p>
          <p>{t('price', { time: view.price_as_of })}</p>
        </>
      ) : (
        <>
          <p>
            {t(view.meter, {
              amount: view.estimated ?? '',
              currency: view.currency,
              count: view.tokens?.total ?? 0,
            })}
          </p>

          <p>
            {t('task')} <bdi>{view.task_id}</bdi>
          </p>
          {view.attempt_id && (
            <p>
              {t('attempt')} <bdi>{view.attempt_id}</bdi>
            </p>
          )}
        </>
      )}
    </>
  )
}
