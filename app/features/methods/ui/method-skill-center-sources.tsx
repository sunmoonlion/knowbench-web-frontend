'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useFormatter, useNow, useTranslations } from 'next-intl'
import type { ProgramListing } from '@/lib/program-editor/sources'
import { Button } from '@/components/ui/button'
import { CrossAppLink } from '@/components/common/cross-app-link'
import { RequestFailure } from '@/components/common/request-failure'
import { useWorkbench } from '@/lib/workbench/context'
import { type UsageFilters } from '@/lib/workbench/resource-history'
import {
  programVersions,
  type ListedProgram,
  loadSource,
  methodSkillCenterKey,
} from '@/lib/workbench/method-skill-center'

import type { ShowClassification } from './resource-specialties'
import { ProgramEditor } from './program-editor'
import { ProgramComparison } from './program-comparison'
import { ProgramTrials } from './program-trials'
import { launchKey, programEntries } from '@/lib/program-editor/launch'
import { LaunchSummary } from '@/components/program-editor/shared/program-launch'
import type {
  ProgramRevision,
  ProgramSaved,
} from '@/components/program-editor/shared/use-program-draft'
import { ProgramControls } from './program-controls'
import { ProgramRecommendation } from './program-recommendation'
import { ProgramReferences } from './program-references'
import { ProgramEnvironmentRequest } from './program-environment-request'

const sourceKey = [...methodSkillCenterKey, 'sources']

type Terms = { source: ListedProgram; classify?: ShowClassification }
function SourceTerms({ source, classify }: Terms) {
  const t = useTranslations('directRegistry')
  const contract = source.program_contract
  return (
    <>
      {contract ? (
        <>
          <p>{contract.purpose}</p>
          <p>
            {t('callers.title')} · {t('callers.' + (contract.caller_limit ?? 'both'))}
          </p>
          {programEntries(contract).map((entry) => {
            const key =
              source.access !== 'owner' && source.access.entry_key
                ? source.access.entry_key
                : contract.alternatives?.length
                  ? launchKey(entry)
                  : entry.path
            return (
              <div key={key} className="min-w-0 space-y-1">
                <LaunchSummary entry={entry} />
                {classify?.(source.units[key])}
              </div>
            )
          })}
          <p>
            {t('pythonVersion')}: Python {contract.environment.version}
          </p>
          <p>
            {t('dependencies')} {contract.environment.dependencies.join(', ') || t('none')}
          </p>
          <pre className="max-h-48 overflow-auto rounded border p-2 text-xs">
            {JSON.stringify(
              { input: contract.input_schema, output: contract.output_schema },
              null,
              2,
            )}
          </pre>
        </>
      ) : (
        <p role="status">{t('missingContract')}</p>
      )}
      <p className="font-mono text-xs break-all">
        {source.source_id} · {source.digest}
      </p>
    </>
  )
}

function PlatformVersion({ source, classify }: Terms) {
  const t = useTranslations('directRegistry')
  const format = useFormatter()
  const now = useNow({ updateInterval: 1000 })
  if (source.access === 'owner') return null
  const access = source.access
  const until = new Date(access.expires_at)
  if (until <= now) return <p role="status">{t('licenseExpired')}</p>
  return (
    <>
      <div className="bg-muted space-y-1 rounded-lg p-3 text-sm">
        <p className="font-medium">
          {t(
            access.reference
              ? access.trial
                ? 'platformBoth'
                : 'platformReference'
              : access.trial
                ? 'platformTrial'
                : 'platformView',
          )}
        </p>
        <p>
          {t('platformLimit', {
            until: format.dateTime(until, { dateStyle: 'medium', timeStyle: 'short' }),
          })}
        </p>
      </div>
      <SourceTerms source={source} classify={classify} />
      {access.trial && <ProgramTrials source={source} editing={false} />}
    </>
  )
}

function SourceDetail({
  source,
  editing,
  onEdit,
}: {
  source: ProgramListing
  editing: boolean
  onEdit: (d: ProgramRevision) => void
}) {
  const t = useTranslations('directRegistry')
  const { user } = useWorkbench()
  const [opened, setOpened] = useState(false)
  const query = useQuery({
    queryKey: [...sourceKey, user?.actorId, source.source_id, source.version, source.digest],
    queryFn: () => loadSource(source),
    enabled: opened,
    gcTime: 0,
  })
  if (!opened)
    return (
      <Button className="min-h-11" variant="outline" onClick={() => setOpened(true)}>
        {t('viewSource')}
      </Button>
    )
  if (query.isError)
    return <RequestFailure error={query.error} retry={() => void query.refetch()} />
  if (!query.data) return <p>{t('loading')}</p>
  const revision = query.data
  const { content } = revision
  return (
    <div className="min-w-0 space-y-2 [overflow-wrap:anywhere]">
      <pre className="max-h-64 overflow-auto rounded border p-2 text-sm">{content}</pre>
      {!editing && (
        <Button variant="outline" onClick={() => onEdit(revision)}>
          {t('revise')}
        </Button>
      )}
    </div>
  )
}

export function Program({
  pin,
  classify,
  initialVersion,
  records,
  grants,
  saved,
  close,
}: {
  pin?: { id: string; revision: number }
  classify?: ShowClassification
  initialVersion?: number
  grants: import('@/lib/workbench/resource-grants').GrantLink
  records: (scope: UsageFilters) => void
  saved: ProgramSaved
  close: () => void
}) {
  const tabs = useTranslations('methodSkillCenter.tabs')
  const state = useTranslations('methodSkillCenter.state')
  const t = useTranslations('directRegistry')
  const { user } = useWorkbench()
  const query = useQuery({
    queryKey: [...sourceKey, user?.actorId, 'versions', pin],
    queryFn: () => programVersions(pin!.id, pin!.revision),
    refetchInterval: (q) => (q.state.data?.some((s) => s.access !== 'owner') ? 15000 : false),
    enabled: !!pin,
    retry: false,
    gcTime: 0,
  })
  const [edit, setEdit] = useState<ProgramRevision | 'new' | null>(pin ? null : 'new')
  const [selected, select] = useState(pin ? pin.id + '/' + (initialVersion ?? pin.revision) : '')
  return (
    <div className="space-y-4">
      <p className="text-muted-foreground text-sm">
        {t('scope')}{' '}
        <CrossAppLink to="knowlab.studio" values={{ method_kind: 'tool' }} className="underline">
          {t('openStudio')}
        </CrossAppLink>
      </p>
      {edit && (
        <ProgramEditor
          source={edit === 'new' ? undefined : edit}
          saved={(row, receipt) => {
            setEdit(null)
            saved(row, receipt)
          }}
          cancel={() => (pin ? setEdit(null) : close())}
        />
      )}
      {!pin ? null : query.isError ? (
        <RequestFailure error={query.error} retry={() => void query.refetch()} />
      ) : !query.data ? (
        <p>{t('loading')}</p>
      ) : query.data.length === 0 ? (
        <p>{t('empty')}</p>
      ) : (
        query.data.map((row) => {
          const key = row.source_id + '/' + row.version
          return (
            <article
              key={key}
              className="min-w-0 space-y-2 rounded border p-3 [overflow-wrap:anywhere]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  className="text-left underline"
                  aria-expanded={key === selected}
                  onClick={() => select(key === selected ? '' : key)}
                >
                  {row.name} · v{row.version} · {t(row.kind)}
                  {row.program_contract &&
                    ' · ' + t('callers.' + (row.program_contract.caller_limit ?? 'both'))}
                  {row.state !== 'active' && ' · ' + state(row.state)}
                  {row.recommended && ' · ' + t('recommendation.badge')}
                  {row.unread && ' · ' + t('control.unread')}
                </button>
              </div>
              {grants && (
                <Button
                  variant="outline"
                  onClick={() => grants({ asset_id: row.source_id, version: String(row.version) })}
                >
                  {tabs('grants')}
                </Button>
              )}
              {records && (
                <Button
                  variant="outline"
                  onClick={() => records({ asset_id: row.source_id, version: String(row.version) })}
                >
                  {tabs('usage')}
                </Button>
              )}
              {key === selected && row.access !== 'owner' && (
                <PlatformVersion source={row} classify={classify} />
              )}
              {key === selected && row.access === 'owner' && (
                <div className="space-y-2">
                  {row.state !== 'deleting' && row.state !== 'deleted' && (
                    <ProgramComparison version={row} versions={query.data} />
                  )}
                  <ProgramRecommendation selected={row} busy={!!edit || query.isFetching} />
                  {row.program_contract && <ProgramReferences source={row} versions={query.data} />}
                  <SourceTerms source={row} classify={classify} />
                  {row.program_contract && (
                    <ProgramTrials key={user?.actorId} source={row} editing={!!edit} />
                  )}
                  {row.state !== 'deleting' && row.state !== 'deleted' && (
                    <SourceDetail source={row} editing={!!edit} onEdit={setEdit} />
                  )}
                  {row.program_contract && (
                    <ProgramEnvironmentRequest source={row} saved={saved} editing={!!edit} />
                  )}
                  <ProgramControls source={row} editing={!!edit} />
                </div>
              )}
            </article>
          )
        })
      )}
    </div>
  )
}
