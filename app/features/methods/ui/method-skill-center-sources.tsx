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
  saveSource,
  withdrawSource,
  methodSkillCenterKey,
  type DirectSource,
  type SourceInput,
} from '@/lib/workbench/method-skill-center'

const maxSourceBytes = 256 * 1024
const sourceKey = [...methodSkillCenterKey, 'sources']
type Edit = SourceInput & { id: string; version: number }
function SourceDetail({
  source,
  close,
  latest,
  onEdit,
}: {
  source: DirectSource
  close: () => void
  latest: boolean
  onEdit: (d: Edit) => void
}) {
  const t = useTranslations('directRegistry')
  const { csrfToken, user } = useWorkbench()
  const client = useQueryClient()
  const withdraw = useMutation({
    mutationFn: () => withdrawSource(source, csrfToken),
    onSuccess: close,
    onSettled: () => client.invalidateQueries({ queryKey: methodSkillCenterKey }),
  })
  const query = useQuery({
    queryKey: [...sourceKey, user?.actorId, source.source_id, source.version, source.digest],
    queryFn: () => loadSource(source),
    gcTime: 0,
  })
  if (query.isError)
    return <RequestFailure error={query.error} retry={() => void query.refetch()} />
  if (!query.data) return <p>{t('loading')}</p>
  const { content } = query.data
  return (
    <div className="space-y-2">
      <p className="font-mono text-xs break-all">
        {source.source_id} · {source.digest}
      </p>
      <pre className="max-h-64 overflow-auto rounded border p-2 text-sm">{content}</pre>
      {latest && (
        <Button
          variant="outline"
          onClick={() =>
            onEdit({
              id: source.source_id,
              version: source.version + 1,
              kind: source.kind,
              name: source.name,
              content,
            })
          }
        >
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
  const { csrfToken, user } = useWorkbench()
  const client = useQueryClient()
  const query = useQuery({
    queryKey: [...sourceKey, user?.actorId, pin],
    queryFn: () => programVersions(pin!.id, pin!.revision),
    enabled: !!pin,
    retry: false,
    gcTime: 0,
  })
  const [edit, setEdit] = useState<Edit | null>(() =>
    pin ? null : { id: crypto.randomUUID(), version: 1, name: '', content: '', kind: 'script' },
  )
  const [selected, select] = useState(pin ? pin.id + '/' + pin.revision : '')
  const [fileError, setFileError] = useState(false)
  const [loadingFile, setLoadingFile] = useState(false)
  const action = useMutation({
    mutationFn: ({ id, version, kind, name, content }: Edit) =>
      saveSource(id, version, { kind, name, content }, csrfToken),
    onSuccess: async (row) => {
      setEdit(null)
      saved(row)
      await client.invalidateQueries({ queryKey: methodSkillCenterKey })
    },
  })
  const contentTooLarge =
    !!edit && new TextEncoder().encode(edit.content).byteLength > maxSourceBytes
  const canSave =
    !!edit &&
    !!edit.name.trim() &&
    !!edit.content.trim() &&
    !contentTooLarge &&
    !fileError &&
    !loadingFile &&
    !action.isPending
  function start(d: Edit) {
    action.reset()
    setFileError(false)
    setEdit(d)
  }
  return (
    <div className="space-y-4">
      <p className="text-muted-foreground text-sm">
        {t('scope')}{' '}
        <CrossAppLink to="knowlab.studio" values={{ method_kind: 'tool' }} className="underline">
          {t('openStudio')}
        </CrossAppLink>
      </p>
      {edit && (
        <form
          className="space-y-3 rounded-lg border p-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (canSave) action.mutate(edit)
          }}
        >
          <fieldset disabled={action.isPending || loadingFile} className="grid gap-3">
            <label>
              {t('name')}{' '}
              <input
                required
                maxLength={200}
                className="rounded border p-1"
                value={edit.name}
                onChange={(e) => setEdit({ ...edit, name: e.target.value })}
              />
            </label>
            <label>
              {t('file')}{' '}
              <input
                type="file"
                onChange={async (e) => {
                  const file = e.target.files?.[0]
                  if (!file) return
                  setLoadingFile(true)
                  try {
                    if (file.size > maxSourceBytes) throw new RangeError()
                    const content = new TextDecoder('utf-8', {
                      fatal: true,
                      ignoreBOM: true,
                    }).decode(await file.arrayBuffer())
                    setEdit({ ...edit, content, name: edit.name || file.name })
                    setFileError(false)
                  } catch {
                    setFileError(true)
                  } finally {
                    setLoadingFile(false)
                  }
                }}
              />
            </label>
            <label>
              {t('content')}{' '}
              <textarea
                required
                rows={9}
                className="block w-full rounded border p-2 font-mono"
                value={edit.content}
                onChange={(e) => {
                  setFileError(false)
                  setEdit({ ...edit, content: e.target.value })
                }}
              />
            </label>
            {(fileError || contentTooLarge) && <p role="alert">{t('fileError')}</p>}
            <div className="flex gap-2">
              <Button type="submit" disabled={!canSave}>
                {t('save', { version: edit.version })}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => (pin ? setEdit(null) : close())}
              >
                {t('cancel')}
              </Button>
            </div>
          </fieldset>
          {action.isError && (
            <RequestFailure
              error={action.error}
              retry={canSave ? () => action.mutate(edit) : undefined}
            />
          )}
        </form>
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
            <article key={key} className="space-y-2 rounded border p-3">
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
                  onEdit={start}
                />
              )}
            </article>
          )
        })
      )}
    </div>
  )
}
