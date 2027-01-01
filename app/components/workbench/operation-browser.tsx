'use client'

import { useTranslations } from 'next-intl'
import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import type { Asset, OperationReview, RefreshReceipt } from '@/lib/workbench/capabilities'
import { LookupTerms } from './lookup-evidence'
import { OperationCaption, OperationDefinition, OperationResources } from './operation-caption'

type Descriptor = NonNullable<Asset['detail']['tools']>[number]
type Row = {
  tool: Descriptor
  review?: OperationReview
  added?: boolean
  extra?: ReactNode
}
type Choice = {
  selected: string[]
  stale: string[]
  limit: number
  change: (key: string, on: boolean) => void
}
const pageSize = 10

export function OperationBrowser({
  operationName,
  service,
  account,
  revision,
  url,
  listing,
  paired,
  rows,
  choice,
}: {
  operationName?: string
  service: string
  account: string
  revision: number
  url: string
  listing?: RefreshReceipt['status'] | null
  paired?: Asset['detail']['paired']
  rows: Row[]
  choice?: Choice
}) {
  const t = useTranslations('connectionOperations')
  const capabilities = useTranslations('capabilities')
  const refresh = useTranslations('connectionRefresh')
  const words = useTranslations('operationLabels')
  const [search, setSearch] = useState(operationName ?? '')
  const [category, setCategory] = useState('')
  const [browsePage, setBrowsePage] = useState(0)
  const [searchPage, setSearchPage] = useState(0)
  const query = search.trim().toLocaleLowerCase()
  const groupOf = (row: Row) => row.review?.label?.wording?.category || words('ungrouped')
  const groups = new Map<string, number>()
  if (rows.length > pageSize) {
    for (const row of rows) {
      const group = groupOf(row)
      groups.set(group, (groups.get(group) ?? 0) + 1)
    }
  }
  const current = groups.has(category) ? category : groups.keys().next().value
  const matches = rows.filter((row) => {
    if (operationName && search === operationName) return row.tool.name === operationName
    if (!query) return !current || groupOf(row) === current
    const wording = row.review?.label?.wording
    return [
      row.tool.name,
      row.tool.description,
      wording?.title,
      wording?.purpose,
      wording?.category,
    ].some((value) => value?.toLocaleLowerCase().includes(query))
  })
  const pages = Math.ceil(matches.length / pageSize)
  const page = Math.min(query ? searchPage : browsePage, Math.max(0, pages - 1))
  const turn = query ? setSearchPage : setBrowsePage
  const visible = new Set(matches.slice(page * pageSize, (page + 1) * pageSize))
  const pending = listing && listing !== 'complete' ? listing : null
  function find(value: string) {
    setSearch(value)
    setSearchPage(0)
  }
  return (
    <section
      className="min-w-0 space-y-2 text-sm [overflow-wrap:anywhere]"
      aria-label={service + ' · ' + account}
    >
      <p className="font-medium">
        {service} · {t('account', { account, revision })}
      </p>
      <p className="text-muted-foreground">
        {paired
          ? t('pairedDestination', { url, device: paired.device_id.slice(-8) })
          : t('destination', { url })}
      </p>
      {choice && (
        <p>
          {t('availableHere', {
            count: rows.filter(
              ({ review }) => review?.eligibility === 'active' && review.agent_approved,
            ).length,
          })}
        </p>
      )}
      {pending && (
        <p role="status" className="text-amber-700">
          {refresh(pending)}
        </p>
      )}
      {rows.length > 0 && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-0 grow">
            {t('search')}
            <input
              type="search"
              className="block min-h-11 w-full rounded-md border px-3 text-base"
              value={search}
              onChange={(e) => find(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.preventDefault()
              }}
            />
          </label>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={() => find('')}
            disabled={!search}
          >
            {t('clear')}
          </Button>
        </div>
      )}
      {groups.size > 0 && !query && (
        <label className="block">
          {t('group')}
          <select
            className="block min-h-11 w-full rounded-md border px-2 text-base"
            value={current}
            onChange={(e) => {
              setCategory(e.target.value)
              setBrowsePage(0)
            }}
          >
            {[...groups].map(([name, count]) => (
              <option key={name} value={name}>
                {name} · {count}
              </option>
            ))}
          </select>
        </label>
      )}
      {query && (
        <p role="status">
          {pending
            ? t('snapshot', { count: matches.length })
            : matches.length
              ? t('matches', { count: matches.length })
              : t('noMatch')}
        </p>
      )}
      {!rows.length && !pending && <p>{t('empty')}</p>}
      {pages > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            className="min-h-11"
            variant="outline"
            disabled={page === 0}
            onClick={() => turn(page - 1)}
          >
            {t('previous')}
          </Button>
          <span role="status">{t('page', { page: page + 1, pages })}</span>
          <Button
            type="button"
            className="min-h-11"
            variant="outline"
            disabled={page === pages - 1}
            onClick={() => turn(page + 1)}
          >
            {t('next')}
          </Button>
        </div>
      )}
      {/* Keep the original row mounted so editing and expanded contracts survive searches. */}
      <ul className="divide-y">
        {rows.map((row) => {
          const { tool, review, added, extra } = row
          const key = tool.key
          const replaced =
            !!key && review?.eligibility === 'active' && !!choice?.stale.includes(key)
          const selected = !!key && !replaced && !!choice?.selected.includes(key)
          const title = (
            <span className="block min-w-0 font-medium">
              <OperationCaption name={tool.name} label={review?.label} />
              {added && ' · ' + t('added')}
            </span>
          )
          return (
            <li key={key ?? tool.name} hidden={!visible.has(row)} className="space-y-2 py-3">
              {choice && key ? (
                <label className="flex min-h-11 items-start gap-2">
                  <input
                    type="checkbox"
                    className="mt-1 size-5 shrink-0"
                    checked={selected}
                    disabled={
                      !selected &&
                      (replaced ||
                        review?.eligibility !== 'active' ||
                        !review.agent_approved ||
                        !review.effect ||
                        choice.selected.length >= choice.limit)
                    }
                    onChange={(e) => choice.change(key, e.target.checked)}
                  />
                  <span className="min-w-0">
                    {title}
                    <small className="text-muted-foreground block">
                      {service} · {account}
                    </small>
                  </span>
                </label>
              ) : (
                <h4>{title}</h4>
              )}
              <p>
                {t(review?.effect ?? 'unknown')} · {t(review?.eligibility ?? 'unverified')}
              </p>
              {review?.operation_version && (
                <p>
                  {t('operationVersion', { version: review.operation_version })} ·{' '}
                  {capabilities(review.verified_zero_cost ? 'zeroActionCost' : 'unknownActionCost')}
                </p>
              )}
              {review?.operation_version && (
                <p>
                  {t(review.agent_approved ? 'agentOn' : 'agentOff')} ·{' '}
                  {t(review.direct_approved ? 'directOn' : 'directOff')}
                </p>
              )}
              {review?.effect && <OperationResources op={review} />}
              <LookupTerms scope={review?.browser ?? review?.local} paired={paired} />
              <OperationDefinition tool={tool} digest={review?.descriptor_digest} />
              {extra}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
