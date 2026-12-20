'use client'

import { useState } from 'react'
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { CrossAppLink } from '@/components/common/cross-app-link'
import { RequestFailure } from '@/components/common/request-failure'
import { useWorkbench } from '@/lib/workbench/context'
import { type UsageFilters } from '@/lib/workbench/resource-history'
import {
  programVersions,
  loadSource,
  withdrawSource,
  methodSkillCenterKey,
  resourcePages,
  type DirectSource,
} from '@/lib/workbench/method-skill-center'

import { ProgramEditor, type ProgramRevision } from './program-editor'
import { ProgramEnvironmentRequest } from './program-environment-request'

const sourceKey = [...methodSkillCenterKey, 'sources']

function SourceDetail({
  source,
  close,
  latest,
  onEdit,
  saved,
  editing,
}: {
  source: DirectSource
  close: () => void
  latest: boolean
  onEdit: (d: ProgramRevision) => void
  saved: (row: DirectSource) => void
  editing: boolean
}) {
  const t = useTranslations('directRegistry')
  const { csrfToken, user, locale } = useWorkbench()
  const client = useQueryClient()
  const withdraw = useMutation({
    mutationFn: () => withdrawSource(source, csrfToken),
    onSuccess: close,
    onSettled: () => client.invalidateQueries({ queryKey: resourcePages(user?.actorId, locale) }),
  })
  const query = useQuery({
    queryKey: [...sourceKey, user?.actorId, source.source_id, source.version, source.digest],
    queryFn: () => loadSource(source),
    gcTime: 0,
  })
  const contract = query.data?.program_contract
  if (query.isError)
    return <RequestFailure error={query.error} retry={() => void query.refetch()} />
  if (!query.data) return <p>{t('loading')}</p>
  const revision = query.data
  const { content } = revision
  return (
    <div className="min-w-0 space-y-2 [overflow-wrap:anywhere]">
      {contract ? (
        <>
          <p>{contract.purpose}</p>
          <p>
            {t('entrypoint')}: {contract.entrypoint.path}
          </p>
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
      <pre className="max-h-64 overflow-auto rounded border p-2 text-sm">{content}</pre>
      {contract && <ProgramEnvironmentRequest source={source} saved={saved} editing={editing} />}
      {latest && (
        <Button variant="outline" onClick={() => onEdit(revision)}>
          {t('revise')}
        </Button>
      )}
      {latest && (
        <Button
          variant="outline"
          disabled={withdraw.isPending}
          onClick={() => {
            if (window.confirm(t('withdrawConfirm', { name: source.name }))) withdraw.mutate()
          }}
        >
          {t('withdraw')}
        </Button>
      )}
      {withdraw.isError && <RequestFailure error={withdraw.error} />}
    </div>
  )
}

export function Program({
  pin,
  records,
  grants,
  saved,
  close,
}: {
  pin?: { id: string; revision: number }
  grants: import('@/lib/workbench/resource-grants').GrantLink
  records: (scope: UsageFilters) => void
  saved: (source: DirectSource) => void
  close: () => void
}) {
  const tabs = useTranslations('methodSkillCenter.tabs')
  const t = useTranslations('directRegistry')
  const { user } = useWorkbench()
  const query = useQuery({
    queryKey: [...sourceKey, user?.actorId, pin],
    queryFn: () => programVersions(pin!.id, pin!.revision),
    enabled: !!pin,
    retry: false,
    gcTime: 0,
  })
  const [edit, setEdit] = useState<ProgramRevision | 'new' | null>(pin ? null : 'new')
  const [selected, select] = useState(pin ? pin.id + '/' + pin.revision : '')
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
          saved={(row) => {
            setEdit(null)
            saved(row)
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
              {key === selected && (
                <SourceDetail
                  source={row}
                  close={close}
                  latest={!edit && pin.revision === row.version}
                  onEdit={setEdit}
                  saved={saved}
                  editing={!!edit}
                />
              )}
            </article>
          )
        })
      )}
    </div>
  )
}
