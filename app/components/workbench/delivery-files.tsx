'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { CrossAppLink } from '@/components/common/cross-app-link'
import { Button } from '@/components/ui/button'
import { type DeliveryFile, deliveryFileSchema } from '@/contracts/workbench-v2'
import { useWorkbench } from '@/lib/workbench/context'
import { seg, sendJson } from '@/lib/workbench/http'

type Result = DeliveryFile & { unavailable?: boolean }

function current(original: DeliveryFile, result?: Result): Result {
  if (!result || original.status === 'saved' || original.status === 'written') return original
  if (original.operation && original.operation !== result.operation && original.status === 'saving')
    return original
  return result
}

export function DeliveryFiles({ task, files }: { task: string; files: DeliveryFile[] }) {
  const t = useTranslations('expert.files')
  const { csrfToken } = useWorkbench()
  const [results, setResults] = useState<Record<string, Result>>({})
  const [busy, setBusy] = useState(false)
  const rows = files.map((file) => current(file, results[file.id]))
  const selected = rows.filter((x) => x.preview)
  if (!rows.length) return null

  function keep(item: Result) {
    setResults((previous) => ({ ...previous, [item.id]: item }))
  }
  async function handle(items: Result[], confirm: boolean) {
    if (busy) return
    setBusy(true)
    try {
      for (const item of items) {
        const operation = confirm ? crypto.randomUUID() : null
        try {
          const result = await sendJson(
            deliveryFileSchema,
            '/api/workbench/tasks/' + seg(task) + '/files/' + seg(item.id) + '/filing',
            {
              csrfToken,
              body: operation ? { operation, preview: item.preview } : { action: 'check' },
            },
          )
          if (
            result.id !== item.id ||
            result.sha256 !== item.sha256 ||
            result.version !== item.version ||
            result.run !== item.run ||
            result.revision !== item.revision
          ) {
            keep({ ...item, status: 'conflict', preview: undefined })
            continue
          }
          keep(result)
        } catch {
          keep(
            operation
              ? { ...item, operation, status: 'saving', preview: undefined }
              : { ...item, unavailable: true },
          )
        }
      }
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="min-w-0 space-y-3 text-sm" aria-label={t('file')} aria-busy={busy}>
      {rows.map((item) => {
        const status = item.status
        if (status === 'failed')
          return (
            <p key={item.id} data-testid="task-output-not-saved" className="break-words">
              {t('history', {
                name: item.path.split('/').pop() ?? item.path,
                reason: item.reason ?? '—',
              })}
            </p>
          )
        const ready = status === 'workspace' || status === 'declined'
        const lookup = status === 'saving' || status === 'unconfirmed' || status === 'conflict'
        return (
          <div key={item.id} className="space-y-1 rounded-md border p-2 break-all">
            <div className="font-medium">{item.path}</div>
            {item.version && item.revision ? (
              <div>{t('version', { revision: item.revision, version: item.version })}</div>
            ) : null}
            <details className="text-muted-foreground text-xs">
              <summary>{t('details')}</summary>
              {item.run && <p>{t('run', { run: item.run })}</p>}
              {item.sha256 && <p>{t('digest', { digest: item.sha256 })}</p>}
            </details>
            {item.operation && (
              <p className="text-muted-foreground text-xs">
                {t('ref', { operation: item.operation })}
              </p>
            )}
            {status === 'saved' && item.material_id && item.version_no ? (
              <div role="status">
                <p>{t('saved', { version: item.version_no })}</p>
                <CrossAppLink
                  to="knowbase.library"
                  values={{
                    category: 'uploaded',
                    material: item.material_id,
                    version_no: String(item.version_no),
                  }}
                  refValue={task}
                  className="underline"
                  fallback={<span>{t('unavailable')}</span>}
                >
                  {t('open')}
                </CrossAppLink>
              </div>
            ) : status !== 'workspace' && status !== 'saved' && !item.preview ? (
              <p role="status">{t(status)}</p>
            ) : null}
            {status === 'declined' &&
            !item.preview &&
            (item.reason === 'quota_exceeded' ||
              item.reason === 'changed' ||
              item.reason === 'offline') ? (
              <p>{t(item.reason)}</p>
            ) : null}
            {item.unavailable ? <p role="alert">{t('failedRead')}</p> : null}
            {item.preview ? (
              <div className="space-y-1">
                <p>{t('scope')}</p>
                {item.incomplete ? <p>{t('partial')}</p> : null}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => keep({ ...item, preview: undefined })}
                >
                  {t('cancel')}
                </Button>
              </div>
            ) : ready || lookup ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => void handle([item], false)}
              >
                {lookup ? t('check') : status === 'declined' ? t('retry') : t('save')}
              </Button>
            ) : null}
          </div>
        )
      })}
      {selected.length > 0 ? (
        <Button type="button" size="sm" disabled={busy} onClick={() => void handle(selected, true)}>
          {t('confirm', { count: selected.length })}
        </Button>
      ) : null}
    </section>
  )
}
