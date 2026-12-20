'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useFormatter, useTranslations } from 'next-intl'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useWorkbench } from '@/lib/workbench/context'
import { approveWording, reviewWording, type WordingTarget } from '@/lib/workbench/capabilities'
import { methodSkillCenterKey } from '@/lib/workbench/method-skill-center'

export function WordingRequest({
  id,
  target,
  requested,
}: {
  id: string
  target: WordingTarget
  requested: boolean
}) {
  const { csrfToken } = useWorkbench()
  const t = useTranslations('wordingRequest')
  const fmt = useFormatter()
  const client = useQueryClient()
  const [submitted, mark] = useState(false)
  const [view, show] = useState<Awaited<ReturnType<typeof reviewWording>> | null>(null)
  const request = useMutation({
    retry: false,
    mutationFn: (basis?: string) =>
      basis
        ? approveWording(id, { ...target, basis, operation_id: crypto.randomUUID() }, csrfToken)
        : reviewWording(id, target),
    onSuccess: async (value) => {
      show(value)
      if ('state' in value) {
        await Promise.all(
          [methodSkillCenterKey, ['capability-selection']].map((queryKey) =>
            client.invalidateQueries({ queryKey }),
          ),
        )
      }
    },
    onError: () => show(null),
  })
  const busy = request.isPending
  const consult = () => request.mutate(undefined)
  if (!view)
    return (
      <div className="space-y-2">
        {request.isError && <p role="alert">{t(submitted ? 'uncertain' : 'unavailable')}</p>}
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          disabled={busy}
          onClick={consult}
        >
          {t(requested || submitted ? 'check' : 'review')}
        </Button>
      </div>
    )
  const close = () => {
    show(null)
    request.reset()
  }
  return (
    <section
      aria-label={t('heading')}
      className="space-y-2 rounded-md border p-3 [overflow-wrap:anywhere]"
    >
      <p className="font-medium">
        {t('heading')} · <bdi>{target.name}</bdi>
      </p>
      <p>
        {view.provider} · {view.model}
      </p>
      <p>{t('cost', { maximum: view.maximum, currency: view.currency })}</p>
      {'basis' in view ? (
        <div className="space-y-2">
          <p>{t('recipient', { connection: view.connection, version: view.version })}</p>
          <p>
            <bdi>{view.destination}</bdi>
          </p>
          <p>{t('price', { time: view.price_as_of })}</p>
          <p>{t('scope', { revision: target.revision })}</p>
          <blockquote className="bg-muted rounded-md p-2 whitespace-pre-wrap">
            <bdi>{view.description}</bdi>
          </blockquote>
          <div className="flex flex-wrap gap-2">
            <Button
              className="min-h-11"
              type="button"
              variant="outline"
              disabled={busy}
              onClick={close}
            >
              {t('cancel')}
            </Button>
            <Button
              className="min-h-11"
              type="button"
              disabled={busy}
              onClick={() => {
                mark(true)
                request.mutate(view.basis)
              }}
            >
              {t('confirm')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <p role="status">{t(view.state)}</p>
          <p>
            {t(view.meter, {
              amount: view.estimated ?? '',
              currency: view.currency,
              count: view.tokens?.total ?? 0,
            })}
          </p>
          <p>
            {t('original', {
              revision: view.revision,
              time: fmt.dateTime(new Date(view.request_time), {
                dateStyle: 'medium',
                timeStyle: 'medium',
              }),
            })}
          </p>
          <p>
            {t('request')} <bdi>{view.operation_id}</bdi>
          </p>
          <p>
            {t('task')} <bdi>{view.task_id}</bdi>
          </p>
          {view.attempt_id && (
            <p>
              {t('attempt')} <bdi>{view.attempt_id}</bdi>
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              className="min-h-11"
              variant="outline"
              disabled={busy}
              onClick={close}
            >
              {t('close')}
            </Button>
            <Button type="button" className="min-h-11" disabled={busy} onClick={consult}>
              {t('check')}
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}
