'use client'
import { OperationCaption, OperationDefinition } from '@/components/workbench/operation-caption'

import { LookupTerms } from '@/components/workbench/lookup-evidence'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { RequestFailure } from '@/components/common/request-failure'
import { Button } from '@/components/ui/button'
import { useWorkbench } from '@/lib/workbench/context'
import { getPublicOperations, type ConnectionService } from '@/lib/workbench/capabilities'
import { methodSkillCenterKey } from '@/lib/workbench/method-skill-center'

export function PublicOperations({
  service,
  reload,
}: {
  service: ConnectionService
  reload: () => void
}) {
  const t = useTranslations('publicOperations')
  const [expanded, toggle] = useState(false)
  const listing = service.public_listing
  if (!listing)
    return (
      <p role="status" className="text-muted-foreground text-sm">
        {t('unavailable')}
      </p>
    )
  if (listing.status === 'login') return <p className="text-sm">{t('login')}</p>
  return (
    <section className="min-w-0 text-sm [overflow-wrap:anywhere]">
      <Button
        type="button"
        variant="outline"
        className="min-h-11"
        aria-expanded={expanded}
        onClick={() => toggle(!expanded)}
      >
        {t('show', { count: listing.count })}
      </Button>
      {expanded && <Listing key={listing.digest} service={service} reload={reload} />}
    </section>
  )
}

function Listing({ service, reload }: { service: ConnectionService; reload: () => void }) {
  const { user, locale } = useWorkbench()
  const t = useTranslations('publicOperations'),
    c = useTranslations('connectionOperations')
  const [term, type] = useState('')
  const [{ q, offset }, filter] = useState({ q: '', offset: 0 })
  const page = useQuery({
    queryKey: [
      ...methodSkillCenterKey,
      user?.actorId,
      'public',
      service.service_id,
      service.revision,
      service.public_listing?.digest,
      q,
      offset,
    ],
    queryFn: () => getPublicOperations(service, q, offset),
    retry: false,
    gcTime: 0,
    enabled: !!user?.actorId,
  })
  const result = page.data
  return (
    <div className="mt-3 space-y-3 rounded-lg border p-3">
      <p>{t('scope')}</p>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          filter({ q: term.trim(), offset: 0 })
        }}
      >
        <label className="min-w-0 grow">
          {c('search')}
          <input
            type="search"
            maxLength={110}
            className="block min-h-11 w-full rounded-md border px-3 text-base"
            value={term}
            onChange={(e) => type(e.target.value)}
          />
        </label>
        <Button className="min-h-11" type="submit" variant="outline">
          {t('search')}
        </Button>
        <Button
          className="min-h-11"
          type="button"
          variant="ghost"
          disabled={!term && !q}
          onClick={() => {
            type('')
            filter({ q: '', offset: 0 })
          }}
        >
          {c('clear')}
        </Button>
      </form>
      {page.isError ? (
        <RequestFailure error={page.error} retry={reload} />
      ) : !result || page.isFetching ? (
        <p role="status">{t('checking')}</p>
      ) : (
        <>
          <p className="text-muted-foreground">
            {t('checked', {
              revision: result.revision,
              at: new Date(result.listing.checked_at).toLocaleString(locale),
            })}
          </p>
          <p>
            {t('counts', {
              published: result.listing.count ?? 0,
              reviewed: result.approved_count,
              agent: result.agent_count,
              direct: result.direct_count,
            })}
          </p>
          <p role="status">
            {result.total
              ? t('range', {
                  first: offset + 1,
                  last: offset + result.items.length,
                  total: result.total,
                })
              : t('none')}
          </p>
          <ul className="divide-y">
            {result.items.map((tool) => (
              <li key={tool.name} className="space-y-2 py-3">
                <h4 className="font-medium">
                  <OperationCaption name={tool.name} label={tool.label} />
                </h4>
                <p>
                  {tool.reviewed
                    ? t('policy', {
                        effect: c(tool.reviewed.effect),
                        operation: tool.reviewed.operation,
                        version: tool.reviewed.version,
                      })
                    : c('unverified')}
                </p>
                {tool.reviewed && (
                  <p>
                    {c(tool.reviewed.agent_approved ? 'agentOn' : 'agentOff')} ·{' '}
                    {c(tool.reviewed.direct_approved ? 'directOn' : 'directOff')}
                  </p>
                )}
                <LookupTerms scope={tool.reviewed?.browser ?? tool.reviewed?.local} />
                <OperationDefinition tool={tool} digest={tool.descriptor_digest} />
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            {offset > 0 && (
              <Button
                className="min-h-11"
                type="button"
                variant="outline"
                onClick={() => filter({ q, offset: Math.max(0, offset - 10) })}
              >
                {t('previous')}
              </Button>
            )}
            {offset + result.items.length < result.total && (
              <Button
                className="min-h-11"
                type="button"
                variant="outline"
                onClick={() => filter({ q, offset: offset + result.items.length })}
              >
                {t('next')}
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  )
}
