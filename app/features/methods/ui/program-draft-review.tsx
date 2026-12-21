'use client'

import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { DraftDiff } from '@/components/program-editor/shared/draft-diff'
import { RequestFailure } from '@/components/common/request-failure'
import { Button } from '@/components/ui/button'
import { useWorkbench } from '@/lib/workbench/context'
import { loadSource } from '@/lib/workbench/method-skill-center'
import { listDrafts, readDraft } from '@/lib/workbench/program-drafts'
import type { ProgramTarget, DirectSource } from '@/lib/program-editor/sources'
import type { DraftSummary, ProgramDraft, ProgramFields } from '@/lib/program-editor/drafts'
import {
  operationPrefix,
  programFields,
} from '@/components/program-editor/shared/use-program-draft'
import { pendingSubmission } from '@/components/program-editor/shared/pending-submission'

export function VersionReview({
  target,
  mine,
  removed,
  disabled,
  accept,
}: {
  target: ProgramTarget
  mine: ProgramFields
  removed?: boolean
  disabled?: boolean
  accept?: () => void
}) {
  const t = useTranslations('directRegistry.draft')
  const { user } = useWorkbench()
  const current = useQuery({
    queryKey: ['program-comparison', user?.actorId, target],
    queryFn: () => loadSource(target),
    enabled: !removed,
    retry: false,
    gcTime: 0,
  })
  return (
    <details className="min-w-0 space-y-3 rounded border p-3" open={!!accept}>
      <summary className="cursor-pointer font-medium">
        {t(accept ? 'changed' : 'compare', { version: target.version })}
      </summary>
      {removed ? (
        <p>{t('removed', { version: target.version })}</p>
      ) : current.isError ? (
        <RequestFailure error={current.error} retry={() => void current.refetch()} />
      ) : current.data ? (
        <DraftDiff mine={mine} theirs={programFields(current.data)} />
      ) : (
        <p>{t('checking')}</p>
      )}
      {accept && (removed || (current.isSuccess && !current.isFetching)) && (
        <Button type="button" variant="outline" disabled={disabled} onClick={accept}>
          {t('acknowledge', { version: target.version })}
        </Button>
      )}
    </details>
  )
}

function unresolved(actor?: string) {
  const prefix = operationPrefix(actor)
  try {
    return Object.keys(sessionStorage)
      .filter((k) => k.startsWith(prefix))
      .map((k) => k.slice(prefix.length))
      .filter((id) => /^[\da-f-]{36}$/.test(id))
  } catch {
    return []
  }
}
export function DraftShelf({
  open,
  saved,
}: {
  open: (row: ProgramDraft) => void
  saved: (row: DirectSource) => void
}) {
  const t = useTranslations('directRegistry.draft')
  const { user, locale } = useWorkbench()
  const [pages, navigate] = useState<DraftSummary[]>([])
  const after = pages.at(-1)
  const query = useQuery({
    queryKey: ['program-drafts', user?.actorId, after?.updated_at, after?.draft_id],
    queryFn: () => listDrafts(after),
    retry: false,
    gcTime: 0,
    enabled: !!user?.actorId,
  })
  const [busy, loading] = useState(false)
  const [error, fail] = useState(false)
  const [held, setHeld] = useState(() => unresolved(user?.actorId))
  const active = useRef(false)
  useEffect(() => {
    active.current = true
    return () => {
      active.current = false
    }
  }, [])
  const resume = async (id: string) => {
    loading(true)
    fail(false)
    try {
      const row = await readDraft(id)
      if (!active.current) return
      const pending = pendingSubmission(operationPrefix(user?.actorId) + id)
      const op = pending.read()
      if (op && !row.operation_id) {
        fail(true)
        return
      }
      if (row.operation_id) {
        if (op === row.operation_id) pending.clear(op)
        setHeld(unresolved(user?.actorId))
        if (row.saved) saved(row.saved)
        else await query.refetch()
      } else open(row)
    } catch {
      fail(true)
    } finally {
      loading(false)
    }
  }
  const data = query.data
  if (!held.length && !query.isError && !after && !data?.items.length) return null
  return (
    <fieldset disabled={busy} className="min-w-0 space-y-2 rounded border p-3 text-sm">
      <legend>{t('resume')}</legend>
      {held.map((id) => (
        <Button key={id} type="button" variant="outline" onClick={() => void resume(id)}>
          {t('check')} · {id.slice(0, 8)}
        </Button>
      ))}
      {error && <p role="alert">{t('lookupFailed')}</p>}
      {query.isError && <RequestFailure error={query.error} retry={() => void query.refetch()} />}
      {data?.items.map((item) => (
        <button
          key={item.draft_id}
          type="button"
          className="block min-h-11 w-full rounded border p-2 text-left [overflow-wrap:anywhere]"
          onClick={() => void resume(item.draft_id)}
        >
          <strong>{item.name.trim() || t('unnamed')}</strong> · {item.draft_id.slice(0, 8)} ·{' '}
          {t('revision', { revision: item.revision })}
          <span className="block">
            {new Date(item.updated_at).toLocaleString(locale)}
            {item.origin_version ? ' · ' + t('from', { version: item.origin_version }) : ''}
          </span>
        </button>
      ))}
      <div className="flex flex-wrap gap-2">
        {after && (
          <Button type="button" variant="outline" onClick={() => navigate(pages.slice(0, -1))}>
            {t('previous')}
          </Button>
        )}
        {data?.more && (
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate([...pages, data.items.at(-1)!])}
          >
            {t('next')}
          </Button>
        )}
      </div>
    </fieldset>
  )
}
