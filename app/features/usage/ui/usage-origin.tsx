'use client'

import { useState } from 'react'
import { TrialHistory } from '@/components/program-editor/shared/program-trial-receipt'
import type { TrialTarget } from '@/lib/program-editor/trials'
import Link from 'next/link'
import { useTranslations } from 'next-intl'

import { ExecutionSummary } from '@/components/workbench/agent-details'
import { useWorkbench } from '@/lib/workbench/context'
import { conversationRoute, routes } from '@/lib/workbench/routes'
import { CrossAppLink } from '@/components/common/cross-app-link'
import { BillingLinks } from '@/components/workbench/billing-links'
import { useUsageOrigin } from '../api/usage-origin'

function OriginalTrial({ id, target }: { id: string; target: TrialTarget }) {
  const t = useTranslations('usageOrigin')
  const [open, setOpen] = useState(false)
  return (
    <>
      <p>{t('trialNumber', { id })}</p>
      <button
        type="button"
        className="inline-flex min-h-11 items-center rounded-lg border px-3 py-2"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {t(open ? 'hideTrial' : 'openTrial')}
      </button>
      {open && <TrialHistory target={target} cursor={{ trial_id: id }} />}
    </>
  )
}

export function UsageOrigin({ reference }: { reference: string }) {
  const { locale } = useWorkbench()
  const t = useTranslations('usageOrigin')
  const { valid, data, result, lastChecked } = useUsageOrigin(reference)
  const action = 'inline-flex min-h-11 items-center rounded-lg border px-3 py-2'
  return (
    <div className="h-full overflow-y-auto">
      <section className="mx-auto max-w-2xl space-y-4 px-4 py-6 text-sm leading-6 wrap-anywhere">
        <h1 className="text-xl font-semibold">{t('title')}</h1>
        {data ? (
          <>
            <BillingLinks receipts={[data.receipt]} />
            {data.kind === 'library-organize' ? (
              <>
                <p>{t('organization', { id: data.operation })}</p>
                <CrossAppLink
                  to="knowbase.library"
                  values={{ organization_work: data.operation }}
                  className={action}
                  fallback={<p>{t('noLink')}</p>}
                >
                  {t('openOrganization')}
                </CrossAppLink>
              </>
            ) : data.kind === 'program-trial' ? (
              <OriginalTrial key={data.trial_id} id={data.trial_id} target={data.target} />
            ) : (
              <>
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2">
                  <dt>{t('number')}</dt>
                  <dd>{data.receipt.reference}</dd>
                  <dt>{t('session')}</dt>
                  <dd>{data.session_id}</dd>
                  {data.task_id && (
                    <>
                      <dt>{t('task')}</dt>
                      <dd>{data.task_id}</dd>
                    </>
                  )}
                  {data.attempt_id && (
                    <>
                      <dt>{t('attempt')}</dt>
                      <dd>{data.attempt_id}</dd>
                    </>
                  )}
                  {data.step && (
                    <>
                      <dt>{t('step')}</dt>
                      <dd>{data.step}</dd>
                    </>
                  )}
                </dl>
                {data.execution && data.execution.path !== 'unknown' ? (
                  <div className="space-y-3 rounded-xl border p-4">
                    <h2 className="font-medium">{t(data.execution.path)}</h2>
                    <ExecutionSummary record={data.execution} />
                  </div>
                ) : (
                  <p role="status">{t('pending')}</p>
                )}
                {data.archived && <p>{t('archived')}</p>}
                <Link
                  className={action}
                  href={conversationRoute(locale, {
                    id: data.session_id,
                    kind: data.kind,
                    project_id: data.project_id,
                  })}
                >
                  {t('open')}
                </Link>
              </>
            )}
          </>
        ) : lastChecked ? (
          <p role="status">
            {t('lastReceipt', {
              id: reference,
              time: new Date(lastChecked).toLocaleString(locale),
            })}
          </p>
        ) : (
          <p role="status">{t(valid && result.isFetching ? 'loading' : 'missing')}</p>
        )}
        <div className="flex flex-wrap gap-2">
          {valid && (
            <button
              type="button"
              className={action}
              onClick={() => void result.refetch()}
              disabled={result.isFetching}
            >
              {t('refresh')}
            </button>
          )}
          <Link className={action} href={routes.home(locale)}>
            {t('home')}
          </Link>
        </div>
      </section>
    </div>
  )
}
