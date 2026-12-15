'use client'

import { useState, useSyncExternalStore } from 'react'
import { z } from 'zod'

import type { Mode } from './routes'

const prefix = 'workbench:draft:'
const draft = z.object({ text: z.string(), project: z.string().nullable(), incoming: z.string() })
type Draft = z.infer<typeof draft>
const noSubscription = () => () => {}
const noSnapshot = () => null

// Keep unsent text in this tab only. A different account, entry point or
// project cannot inherit the selection or an incoming expert reference.
export function clearOtherDrafts(actor?: string) {
  try {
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
  function write(value: Draft | null) {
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
    clearDraft: () => write(null),
  }
}
