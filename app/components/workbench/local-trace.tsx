'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useLocale, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { controlLocal, type CapabilityCall, type LinkCommand } from '@/lib/workbench/capabilities'
import { useWorkbench } from '@/lib/workbench/context'

export function LocalTrace({
  call,
  progress: p,
}: {
  call: CapabilityCall
  progress: NonNullable<CapabilityCall['local_progress']>
}) {
  const t = useTranslations('localOperation')
  const b = useTranslations('browserOperation')
  const locale = useLocale()
  const { csrfToken } = useWorkbench()
  const client = useQueryClient()
  const change = useMutation({
    mutationFn: (command: LinkCommand) => controlLocal(call, command, csrfToken),
    retry: false,
    onSettled: () => client.invalidateQueries({ queryKey: ['capability-calls', call.session_id] }),
  })
  const active =
    call.status === 'dispatching' && ['submitted', 'waiting', 'active', 'paused'].includes(p.status)
  const mutable = active && p.control !== 'stop'
  const command = (key: LinkCommand) => (
    <Button
      type="button"
      variant="outline"
      className="min-h-11"
      disabled={change.isPending}
      onClick={() => change.mutate(key)}
    >
      {t(key)}
    </Button>
  )
  return (
    <div className="min-w-0 space-y-2 text-sm [overflow-wrap:anywhere]">
      <div role="status">
        <p>
          {t('reported', {
            state: t('status.' + p.status),
            time: new Date(p.recorded_at).toLocaleString(locale),
          })}
        </p>
        {p.reason !== 'none' && <p>{t('reason.' + p.reason)}</p>}
        {active && <p>{t('requested.' + p.control)}</p>}
        {active && (
          <p>{t('expires', { time: new Date(p.expires * 1000).toLocaleTimeString(locale) })}</p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {mutable && p.control === 'run' && command('pause')}
        {mutable && p.control === 'pause' && p.status === 'paused' && command('resume')}
        {mutable && command('stop')}
        {call.status === 'unknown' && command('inspect')}
      </div>
      {change.isError && <p role="alert">{t('uncertain')}</p>}
      <details>
        <summary className="min-h-11 cursor-pointer py-3">
          {t('trace', { n: p.events.length })}
        </summary>
        <p>{b('action', { id: call.id, generation: p.generation })}</p>
        <ol className="divide-y">
          {p.events.map((e) => (
            <li key={e.stage} className="space-y-1 py-2">
              <p>{t('events.' + e.stage)}</p>
              <p className="text-muted-foreground font-mono text-xs">SHA-256 {e.proof}</p>
            </li>
          ))}
        </ol>
      </details>
    </div>
  )
}
