'use client'

import { useRef, useState, useSyncExternalStore } from 'react'
import { z } from 'zod'

import { useWorkbench } from './context'
import type { Mode } from './routes'
import { discardDraftMarkers, useVisitDraft } from './visit-draft'

const prefix = 'workbench:draft:'
const draft = z.object({ text: z.string(), project: z.string().nullable(), incoming: z.string() })
type Draft = z.infer<typeof draft>
const noSubscription = () => () => {}
const noSnapshot = () => null

// Keep unsent text in this tab only. A different account, entry point or
// project cannot inherit the selection or an incoming expert reference.
export function clearOtherDrafts(actor?: string) {
  try {
    discardDraftMarkers(actor)
    for (const key of Object.keys(sessionStorage)) {
      if (
        key === 'workbench.question' ||
        (key.startsWith(prefix) && (!actor || !key.startsWith(prefix + actor + ':')))
      )
        sessionStorage.removeItem(key)
    }
  } catch {
    /* No persistent fallback when browser storage is disabled. */
  }
}

export function useHomeDraft(
  actor: string | undefined,
  mode: Mode,
  given: string | null,
  reference: string | null,
  incoming: string,
) {
  const key = prefix + (actor ?? '') + ':' + JSON.stringify([mode, given, reference])
  const [edits, setEdits] = useState<Record<string, Draft>>({})
  const latest = useRef<Record<string, Draft | undefined>>({})
  const raw = useSyncExternalStore(
    noSubscription,
    () => {
      if (!actor) return null
      try {
        return sessionStorage.getItem(key)
      } catch {
        return null
      }
    },
    noSnapshot,
  )
  let saved = edits[key]
  if (!saved && raw) {
    try {
      const parsed = draft.safeParse(JSON.parse(raw))
      if (parsed.success) saved = parsed.data
    } catch {
      /* Ignore unusable tab state. */
    }
  }
  const current =
    saved?.incoming === incoming ? saved : { text: incoming, project: given, incoming }
  const projectId = given ?? (mode === 'chat' ? null : current.project)
  useVisitDraft(
    key,
    current.text || projectId !== given ? JSON.stringify(current) : null,
    !!actor && !reference && !incoming,
  )
  function write(value: Draft | null) {
    latest.current[key] = value ?? undefined
    setEdits((prev) => {
      const next = { ...prev }
      if (value) next[key] = value
      else delete next[key]
      return next
    })
    if (!actor) return
    try {
      if (value) sessionStorage.setItem(key, JSON.stringify(value))
      else sessionStorage.removeItem(key)
    } catch {
      /* Continue editing in memory. */
    }
  }
  return {
    text: current.text,
    projectId,
    setText: (text: string) => write({ ...current, text }),
    setProjectId: (project: string) => write({ ...current, project }),
    clearDraft: () => {
      if (latest.current[key] === edits[key]) write(null)
    },
  }
}

export function useConversationDraft(conversation?: string) {
  const actor = useWorkbench().user?.actorId
  const key = prefix + (actor ?? '') + ':conversation:' + (conversation ?? '')
  const persist = !!actor && !!conversation
  const [edits, setEdits] = useState<Record<string, string>>({})
  const latest = useRef<Record<string, string>>({})
  const saved = useSyncExternalStore(
    noSubscription,
    () => {
      try {
        return persist ? sessionStorage.getItem(key) : null
      } catch {
        return null
      }
    },
    noSnapshot,
  )
  const draft = edits[key] ?? saved ?? ''
  useVisitDraft(key, draft || null, persist)
  function setDraft(text: string) {
    latest.current[key] = text
    setEdits((old) => ({ ...old, [key]: text }))
    if (!persist) return
    try {
      if (text) sessionStorage.setItem(key, text)
      else sessionStorage.removeItem(key)
    } catch {
      /* Keep editing in memory. */
    }
  }
  function clearIfUnchanged() {
    if ((latest.current[key] ?? draft) !== draft) return
    if (persist) {
      try {
        if (sessionStorage.getItem(key) !== draft) return
      } catch {
        /* memory only */
      }
    }
    setDraft('')
  }
  return { draft, setDraft, clearIfUnchanged }
}
