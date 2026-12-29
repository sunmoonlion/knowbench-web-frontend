'use client'

import { useRef, useState, useSyncExternalStore } from 'react'
import { z } from 'zod'

import { useWorkbench } from './context'
import { readMethod } from './formal-method-reference'
import type { Mode } from './routes'
import { discardDraftMarkers, useVisitDraft } from './visit-draft'

const prefix = 'workbench:draft:'
const draft = z.object({
  text: z.string(),
  project: z.string().nullable(),
  incoming: z.string(),
  resources: z.enum(['session', 'none']).optional(),
})
const noSubscription = () => () => {}
const noSnapshot = () => null

export function useTabDraft<T extends object>(key: string, schema: z.ZodType<T>, enabled: boolean) {
  const [edits, setEdits] = useState<Record<string, T>>({})
  const latest = useRef<Record<string, T | undefined>>({})
  const raw = useSyncExternalStore(
    noSubscription,
    () => {
      if (!enabled) return null
      try {
        return sessionStorage.getItem(key)
      } catch {
        return null
      }
    },
    noSnapshot,
  )
  let saved: T | undefined = edits[key]
  if (!saved && raw) {
    try {
      const parsed = schema.safeParse(JSON.parse(raw))
      if (parsed.success) saved = parsed.data
    } catch {
      /* Ignore unusable tab state. */
    }
  }
  function write(value: T | null) {
    latest.current[key] = value ?? undefined
    setEdits((prev) => {
      const next = { ...prev }
      if (value) next[key] = value
      else delete next[key]
      return next
    })
    if (!enabled) return
    try {
      if (value) sessionStorage.setItem(key, JSON.stringify(value))
      else sessionStorage.removeItem(key)
    } catch {
      /* Continue editing in memory. */
    }
  }
  function clearIfUnchanged() {
    if (latest.current[key] !== edits[key]) return
    write(null)
  }
  return { saved, write, clearIfUnchanged }
}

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
  const pin = readMethod(reference)
  const key = prefix + (actor ?? '') + ':' + JSON.stringify([mode, given, pin ?? reference])
  const { saved, write, clearIfUnchanged } = useTabDraft(key, draft, !!actor)
  const current =
    saved && (saved.incoming === incoming || (pin && !incoming))
      ? saved
      : { text: incoming, project: given, incoming }
  const projectId = given ?? (mode === 'chat' ? null : current.project)
  useVisitDraft(
    key,
    current.text || projectId !== given ? JSON.stringify(current) : null,
    !!actor && (pin !== undefined || (reference === null && !incoming)),
  )
  return {
    text: current.text,
    projectId,
    resources: current.resources ?? 'session',
    setResources: (resources: 'session' | 'none') => write({ ...current, resources }),
    setText: (text: string) => write({ ...current, text }),
    setProjectId: (project: string) => write({ ...current, project }),
    clearDraft: clearIfUnchanged,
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
