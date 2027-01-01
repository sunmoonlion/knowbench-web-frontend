'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useEditor } from '../host'
import { WorkbenchError } from '../error'
import { type DirectSource, type ProgramTarget } from '@/lib/program-editor/sources'
import {
  type ProgramDraft,
  detail,
  type ProgramFields,
  type DraftAction,
  sameFields,
  sameTarget,
  sameReview,
  reviewed,
} from '@/lib/program-editor/drafts'
import { schema } from '@/lib/program-editor/inspection'
import { versionLaunch } from '@/lib/program-editor/launch'
import { pendingSubmission } from './pending-submission'

export type ProgramSaved = (source: DirectSource, receipt?: ProgramDraft) => void
export type ProgramRevision = DirectSource & { content: string }
export function programFields(source?: ProgramRevision): ProgramFields {
  const c = source?.program_contract
  return {
    filename: null,
    manual: source ? [...detail.options] : [],
    name: source?.name ?? '',
    content: source?.content ?? '',
    purpose: c?.purpose ?? '',
    input_schema: c ? JSON.stringify(c.input_schema, null, 2) : schema([]),
    output_schema: c ? JSON.stringify(c.output_schema, null, 2) : schema([]),
    entrypoint_path: c?.entrypoint.path ?? '',
    launch: versionLaunch(c?.entrypoint),
    ...(c?.alternatives ? { alternatives: c.alternatives.map(versionLaunch) } : {}),
    caller_limit: c?.caller_limit,
    python_version: c?.environment.version ?? '',
    dependencies: c?.environment.dependencies.join('\n') ?? '',
  }
}
export const operationPrefix = (actor: string | undefined) => 'program-draft/' + actor + '/'
export function useProgramDraft(
  source: ProgramRevision | undefined,
  initial: ProgramDraft | undefined,
  saved: ProgramSaved | undefined,
  close: () => void,
  preset?: { id: string; fields: ProgramFields },
) {
  const { csrfToken, user, readDraft, writeDraft, decideDraft } = useEditor()
  const [id] = useState(() => initial?.draft_id ?? preset?.id ?? crypto.randomUUID())
  const key = operationPrefix(user?.actorId) + id
  const [base, setBase] = useState(initial)
  const [origin] = useState<ProgramTarget | null>(() =>
    initial
      ? initial.origin
      : source
        ? { source_id: source.source_id, version: source.version, digest: source.digest }
        : null,
  )
  const [compared, setCompared] = useState(initial?.compared ?? null)
  const [original] = useState(() => initial?.fields ?? preset?.fields ?? programFields(source))
  const [fields, edit] = useState(original)
  const [busy, setBusy] = useState<'save' | 'close' | null>(null)
  const [remote, conflict] = useState<ProgramDraft | null>(null)
  const [error, fail] = useState<'unsaved' | 'unknown' | 'rejected' | 'missing' | 'storage' | null>(
    null,
  )
  const running = useRef(false)
  const dirty = base
    ? !sameFields(base.fields, fields) || !sameReview(base.compared, compared)
    : !!origin || !sameFields(original, fields)
  const moved = !!base && !reviewed(base, compared)
  const oversized = new TextEncoder().encode(fields.content).length > 262144
  const locked = busy === 'close' || error === 'unknown'
  const applyInspection = useCallback((next: (prev: ProgramFields) => ProgramFields) => {
    fail((previous) => (previous === 'rejected' ? null : previous))
    edit(next)
  }, [])
  const update = (next: ProgramFields) => {
    if (error === 'rejected' || error === 'unsaved') fail(null)
    const changed = detail.options.filter((k) => fields[k] !== next[k])
    edit({ ...next, manual: [...new Set([...next.manual, ...changed])] })
  }
  const resolve = useCallback(async () => {
    const pending = pendingSubmission(key)
    const op = pending.read()
    try {
      const row = await readDraft(id)
      if (row.operation_id) {
        if (row.operation_id === op) pending.clear(op)
        fail(null)
        if (row.operation_id === op && row.saved) saved?.(row.saved, row)
        else if (row.operation_id === op) close()
        else conflict(row)
      } else if (op) fail('unknown')
      else if (base?.revision === row.revision && base?.stamp === row.stamp) {
        setBase(row)
        setCompared(row.compared)
        fail(reviewed(row) ? 'unsaved' : null)
      } else if (
        row.revision === (base?.revision ?? 0) + 1 &&
        sameTarget(origin, row.origin) &&
        sameReview(compared, row.compared) &&
        sameFields(row.fields, fields)
      ) {
        setBase(row)
        fail(null)
      } else {
        fail(null)
        conflict(row)
      }
    } catch (e) {
      fail(
        op
          ? 'unknown'
          : e instanceof WorkbenchError && e.status === 404 && base
            ? 'missing'
            : 'unsaved',
      )
    }
  }, [base, close, compared, fields, id, key, origin, saved, readDraft])
  const flush = useCallback(
    async (intent: 'save' | 'leave' | DraftAction) => {
      if (intent === 'register' && !saved) return
      if (running.current || remote || locked || !user?.actorId || oversized) return
      running.current = true
      setBusy(intent === 'save' ? 'save' : 'close')
      fail(null)
      const pending = pendingSubmission(key)
      try {
        if (pending.read()) return await resolve()
        let row = base
        if (!row || dirty) {
          row = await writeDraft(id, row?.revision ?? 0, origin, fields, csrfToken, compared)
          setBase(row)
        }
        if (intent === 'save') return row
        if (intent === 'leave') return close()
        if (intent === 'register' && !reviewed(row)) return
        if (pending.read() === undefined) return fail('storage')
        const checked = row
        const result = await pending.submit((op) => decideDraft(checked, intent, op, csrfToken))
        if (result.saved) saved?.(result.saved, result)
        else close()
      } catch (e) {
        if (e instanceof WorkbenchError && e.status === 422) fail('rejected')
        else if (e instanceof WorkbenchError && [400, 401, 403, 404].includes(e.status ?? 0))
          fail('unsaved')
        else await resolve()
      } finally {
        running.current = false
        setBusy(null)
      }
    },
    [
      base,
      close,
      compared,
      csrfToken,
      writeDraft,
      decideDraft,
      dirty,
      fields,
      id,
      key,
      locked,
      origin,
      oversized,
      remote,
      resolve,
      saved,
      user?.actorId,
    ],
  )
  useEffect(() => {
    if (!dirty || busy || error || remote || oversized) return
    const timer = setTimeout(() => void flush('save'), 650)
    return () => clearTimeout(timer)
  }, [dirty, busy, error, remote, oversized, flush])
  useEffect(() => {
    if (!dirty && !busy) return
    const guard = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [dirty, busy])
  function reconcile(choice: 'mine' | 'remote') {
    if (!remote?.fields) return
    setBase(remote)
    setCompared(remote.compared)
    if (choice === 'remote') edit(remote.fields)
    conflict(null)
    fail(null)
  }
  function confirmComparison() {
    if (!busy && moved && base?.latest) setCompared(base.latest)
  }
  function applied(row: ProgramDraft, revision: number) {
    if (row.draft_id !== id || !row.fields || row.revision !== revision || dirty) {
      conflict(row)
      return
    }
    setBase(row)
    setCompared(row.compared)
    edit(row.fields)
    fail(null)
  }
  return {
    id,
    fields,
    update,
    applyInspection,
    applied,
    origin,
    base,
    dirty,
    moved,
    remote,
    reconcile,
    confirmComparison,
    error,
    operation: error === 'unknown' ? pendingSubmission(key).read() : null,
    locked,
    busy,
    oversized,
    flush,
    resolve,
  }
}
