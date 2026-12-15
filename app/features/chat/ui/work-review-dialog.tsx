'use client'

import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useWorkbench } from '@/lib/workbench/context'
import { useConversationActions, useWorkReview } from '@/lib/workbench/conversation'
import { WorkbenchError } from '@/lib/workbench/http'
import { routes } from '@/lib/workbench/routes'

export function WorkReviewDialog({
  id,
  project,
  onClose,
}: {
  id: string
  project: string
  onClose: () => void
}) {
  const t = useTranslations('chat.review')
  const { locale } = useWorkbench()
  const review = useWorkReview(id, project)
  const { turnIntoWork: submit } = useConversationActions(id)
  const reading = review.isFetching
  const locked = submit.isPending || submit.isSuccess
  const failure = review.error ?? submit.error
  const code = failure instanceof WorkbenchError ? failure.code : 'other'
  const check =
    code === 'machine_not_connected'
      ? { href: routes.computer(locale) + '#link-status', label: t('computerLink') }
      : code === 'no_sandbox'
        ? { href: routes.computer(locale) + '#agent-token', label: t('sandboxLink') }
        : { href: routes.project(locale, project), label: t('projectLink') }
  const row = review.data
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !locked) onClose()
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        {reading ? (
          <p role="status">{t('checking')}</p>
        ) : failure ? (
          <div className="space-y-3 text-sm">
            <p role="alert">{t(t.has('error.' + code) ? 'error.' + code : 'error.other')}</p>
            <Link className="underline" href={check.href}>
              {check.label}
            </Link>
          </div>
        ) : row ? (
          <dl className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-3 text-sm [overflow-wrap:anywhere]">
            <dt>{t('project')}</dt>
            <dd>
              {row.project_title} · {row.project_id.slice(0, 8)}
            </dd>
            <dt>{t('computer')}</dt>
            <dd>
              {row.environment_name} · {row.environment_id.slice(0, 8)}
            </dd>
            <dt>{t('directory')}</dt>
            <dd dir="auto">{row.directory}</dd>
            <dt>{t('sandbox')}</dt>
            <dd>{row.sandbox_id.slice(0, 8)}</dd>
            <dt>{t('capabilities')}</dt>
            <dd>
              {row.capabilities.length ? (
                <ul>
                  {row.capabilities.map((label, index) => (
                    <li key={index}>{label}</li>
                  ))}
                </ul>
              ) : (
                t('none')
              )}
            </dd>
          </dl>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={locked}>
            {t('cancel')}
          </Button>
          {failure ? (
            <Button
              disabled={reading || locked}
              onClick={() => {
                submit.reset()
                void review.refetch()
              }}
            >
              {t('retry')}
            </Button>
          ) : (
            <Button
              disabled={!row || reading || locked}
              onClick={() => {
                if (row) submit.mutate(row, { onSuccess: onClose })
              }}
            >
              {t(locked ? 'saving' : 'confirm')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
