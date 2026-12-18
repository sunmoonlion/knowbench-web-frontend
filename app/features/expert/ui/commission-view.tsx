'use client'

import { CheckIcon, ChevronDownIcon } from 'lucide-react'
import { useTranslations, useFormatter } from 'next-intl'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useState } from 'react'

import { RequestFailure } from '@/components/common/request-failure'
import { CommissionFacts, displayCosts } from '@/components/workbench/commission-facts'
import type { CommissionDetail } from '@/contracts/workbench-v2'
import { useWorkbench } from '@/lib/workbench/context'
import { commissionRoute, routes } from '@/lib/workbench/routes'

import { ReportedStep } from './reported-step'
import { ResourceReturn } from '@/components/workbench/resource-return'
import { useCommissionMenu } from '../api/commissions'
import { ExpertRunScreen } from './expert-run-screen'

function History({ item }: { item: CommissionDetail }) {
  const t = useTranslations('commission')
  const format = useFormatter()
  return (
    <details className="max-h-40 shrink-0 overflow-y-auto border-b px-4 py-1.5 text-xs">
      <summary className="min-h-11 cursor-pointer py-3">{t('history')}</summary>
      <ol className="divide-y">
        {item.history.map((step) => (
          <li key={step.task_id} className="space-y-1 py-2">
            <p className="font-medium">
              {t(`role.${step.role}`)} ·{' '}
              {format.dateTime(new Date(step.at), { dateStyle: 'short', timeStyle: 'medium' })} ·{' '}
              {step.spent === null
                ? t('checkCosts')
                : displayCosts([{ currency: step.currency, spent: step.spent }])}
            </p>
            <p className="break-words">{step.question}</p>
            <p className="text-muted-foreground break-all">
              {t('task')} {step.task_id}
            </p>
          </li>
        ))}
      </ol>
    </details>
  )
}

function Delivered({ item, children }: { item: CommissionDetail; children: React.ReactNode }) {
  const t = useTranslations('commission')
  const [process, setProcess] = useState(false)
  const delivery = item.delivery
  if (!delivery) return children
  return (
    <>
      <button
        type="button"
        className="self-start px-4 py-2 text-xs underline"
        aria-expanded={process}
        onClick={() => setProcess(!process)}
      >
        {process ? t('showResult') : t('showProcess')}
      </button>
      {process ? (
        children
      ) : (
        <section
          aria-label={t('delivery')}
          className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3 text-sm"
        >
          <h3 className="font-medium">
            {t('delivery')} · {t('version', { n: delivery.version })}
          </h3>
          {typeof delivery.content === 'object' &&
          delivery.content !== null &&
          !Array.isArray(delivery.content) ? (
            <dl className="space-y-3">
              {Object.entries(delivery.content).map(([key, value]) => (
                <div key={key}>
                  <dt className="text-muted-foreground break-words">{key}</dt>
                  <dd className="break-words whitespace-pre-wrap">
                    {typeof value === 'string' ? value : JSON.stringify(value, null, 2)}
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="break-words whitespace-pre-wrap">
              {typeof delivery.content === 'string'
                ? delivery.content
                : JSON.stringify(delivery.content, null, 2)}
            </p>
          )}
        </section>
      )}
    </>
  )
}

type CommissionProps = { project: string; conversation: string; cost?: React.ReactNode }
export function CommissionView(props: CommissionProps) {
  const params = useSearchParams()
  const { user } = useWorkbench()
  const owner = user?.actorId ?? ''
  const refs = params.getAll('resource')
  const selected = params.getAll('commission')
  const reports = params.getAll('report')
  if (reports.length) {
    const id = reports.length === 1 && !refs.length ? reports[0] : ''
    const commission = selected.length === 1 ? selected[0] : ''
    return (
      <ReportedStep
        key={JSON.stringify([owner, id, commission, props.project, props.conversation])}
        owner={owner}
        id={id}
        commission={commission}
        {...props}
      />
    )
  }
  if (refs.length) {
    const scope = {
      actor_id: owner,
      project_id: props.project,
      session_id: props.conversation,
      reference: refs.length === 1 ? refs[0] : '',
      commission_id: selected.length === 1 ? selected[0] : '',
    }
    return <ResourceReturn key={JSON.stringify(scope)} scope={scope} />
  }
  return <Commission key={owner} {...props} />
}

function Commission({ project, conversation, cost }: CommissionProps) {
  const { locale } = useWorkbench()
  const t = useTranslations('commission')
  const params = useSearchParams()
  const selected = params.getAll('commission')
  const wanted = selected.length > 1 ? '' : (selected[0] ?? null)
  const query = useCommissionMenu(project, conversation, wanted)
  const [open, setOpen] = useState(false)
  // Keep the last successful body mounted while another selection is being read.
  const [prior, setPrior] = useState<CommissionDetail | null>(null)
  if (query.denied && prior) setPrior(null)
  else if (query.current !== undefined && query.current !== prior) setPrior(query.current)
  const item = query.denied ? null : query.current === undefined ? prior : query.current
  const retry = <RequestFailure error={query.error} retry={() => void query.refetch()} />
  const back = (
    <Link href={routes.project(locale, project)} className="text-sm underline">
      {t('backProject')}
    </Link>
  )
  if (!item) {
    if (query.isPending)
      return (
        <p role="status" className="p-4">
          {t('loading')}
        </p>
      )
    return (
      <section className="space-y-2 p-4">
        {query.isError ? retry : <p>{t('empty')}</p>}
        {back}
      </section>
    )
  }
  const multiple = query.choices.length > 1 || query.hasNextPage
  const current = item.session_id === conversation
  const name = item.question || t('unnamed')
  const visit = (id: string) => {
    setOpen(false)
    if (id === item.id && (!wanted || wanted === id)) return
    const url = new URL(window.location.href)
    url.searchParams.set('commission', id)
    window.history.pushState(null, '', url)
  }
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col">
      <div className="relative shrink-0 space-y-1 border-b px-4 py-2">
        {multiple ? (
          <button
            aria-expanded={open}
            aria-haspopup="menu"
            className="flex max-w-full items-center gap-2 font-medium"
            onClick={() => setOpen(!open)}
            type="button"
          >
            <span className="truncate">{name}</span>
            <ChevronDownIcon className="size-4 shrink-0" />
          </button>
        ) : (
          <h2 className="truncate font-medium">{name}</h2>
        )}
        <CommissionFacts item={item} />
        {current && !query.denied && cost}
        {open && multiple ? (
          <div
            role="menu"
            aria-label={t('switch')}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setOpen(false)
            }}
            className="bg-background absolute top-full left-2 z-30 max-h-64 w-96 max-w-[95%] overflow-y-auto rounded-md border p-1 shadow-md"
          >
            {query.choices.map((c) => (
              <button
                key={c.id}
                type="button"
                role="menuitemradio"
                aria-checked={c.id === item.id}
                className="hover:bg-muted flex w-full items-center gap-2 rounded p-2 text-left text-sm"
                onClick={() => visit(c.id)}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{c.question || t('unnamed')}</span>
                  <span className="text-muted-foreground text-xs">
                    {t(`phase.${c.phase}`)} · {c.id.slice(-6)}
                  </span>
                </span>
                {c.id === item.id ? <CheckIcon aria-hidden className="size-4" /> : null}
              </button>
            ))}
            {query.isFetchNextPageError ? (
              <p role="alert" className="p-1 text-xs">
                {t('readFailed')}
              </p>
            ) : null}
            {query.hasNextPage ? (
              <button
                type="button"
                className="px-2 py-1 text-xs underline"
                disabled={query.isFetching}
                onClick={() => void query.fetchNextPage()}
              >
                {query.isFetchNextPageError ? t('retry') : t('more')}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      {query.isError && !query.isFetchNextPageError ? retry : null}
      {query.isPending ? (
        <p role="status" className="px-4 text-xs">
          {t('loading')}
        </p>
      ) : null}
      <History key={`history:${item.id}`} item={item} />
      {!current ? (
        <Link className="p-4 underline" href={commissionRoute(locale, item)}>
          {t('continue')}
        </Link>
      ) : item.phase === 'unverified' ? (
        <p role="status" className="p-4">
          {t('unknown')}
        </p>
      ) : item.match_id && !['execution', 'ended', 'delivered'].includes(item.phase) ? (
        <section className="space-y-4 overflow-auto p-4">
          <p>{item.question}</p>
          <Link
            className="underline"
            href={
              routes.askExpert(locale, project) +
              '?formalMatch=' +
              encodeURIComponent(item.match_id)
            }
          >
            {t('openMatch')}
          </Link>
        </section>
      ) : (
        <Delivered key={`delivery:${item.id}`} item={item}>
          <div className="min-h-0 flex-1">
            <ExpertRunScreen
              task={item.task_id}
              key={item.task_id}
              scope={{ project, conversation }}
            />
          </div>
        </Delivered>
      )}
    </div>
  )
}
