'use client'

import { useLayoutEffect } from 'react'
import { z } from 'zod'

// The editor owns the text. Only a random revision travels to our own browser backend.
const markerPrefix = 'workbench:visit-draft:'
const marker = z.strictObject({
  key: z.string().startsWith('workbench:draft:'),
  digest: z.string(),
  expires: z.number().int(),
})
type Entry = { key: string; value: string | null; supported: boolean; nonce?: string }
const mounted = new Set<Entry>()
export class DraftUnavailable extends Error {}

export function useVisitDraft(key: string, value: string | null, supported: boolean) {
  useLayoutEffect(() => {
    const entry = { key, value, supported }
    mounted.add(entry)
    return () => {
      mounted.delete(entry)
    }
  }, [key, value, supported])
}

export function discardDraftMarkers(actor?: string) {
  for (const key of Object.keys(sessionStorage)) {
    if (!key.startsWith(markerPrefix)) continue
    const item = marker.safeParse(safeRead(key))
    if (
      !actor ||
      !item.success ||
      !item.data.key.startsWith('workbench:draft:' + actor + ':') ||
      item.data.expires <= Date.now()
    )
      sessionStorage.removeItem(key)
  }
}

function safeRead(key: string) {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? 'null')
  } catch {
    return null
  }
}

async function fingerprint(id: string, key: string) {
  const encoded = JSON.stringify([id, key, sessionStorage.getItem(key)])
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(encoded))
  return Array.from(new Uint8Array(bytes), (x) => x.toString(16).padStart(2, '0')).join('')
}

function persist(key: string, value: string | null) {
  if (value === null) sessionStorage.removeItem(key)
  else sessionStorage.setItem(key, value)
  if (sessionStorage.getItem(key) !== value) throw new DraftUnavailable()
}

// Check synchronously before creating any window. A failed save can be retried
// from memory, including when a previous version still exists in storage.
export function prepareVisitDraft() {
  const entries = [...mounted]
  if (entries.length === 0) return null
  if (entries.length !== 1) throw new DraftUnavailable()
  const current = entries[0]
  const { key, value, supported } = current
  try {
    if (!supported) throw new DraftUnavailable()
    if (value === null) {
      if (sessionStorage.getItem(key) !== null) persist(key, null)
      return null
    }
    persist(key, value)
    const id = (current.nonce ??= crypto.randomUUID())
    const page = window.location.href
    const stillCurrent = () =>
      mounted.has(current) && page === window.location.href && sessionStorage.getItem(key) === value
    return {
      id,
      async save() {
        try {
          const digest = await fingerprint(id, key)
          if (!stillCurrent()) throw new DraftUnavailable()
          persist(
            markerPrefix + id,
            JSON.stringify({ key, digest, expires: Date.now() + 30 * 60 * 1000 }),
          )
        } catch {
          throw new DraftUnavailable()
        }
      },
      check() {
        try {
          if (stillCurrent()) return
        } catch {
          /* Fail closed if the browser withdrew storage access. */
        }
        throw new DraftUnavailable()
      },
    }
  } catch {
    throw new DraftUnavailable()
  }
}

export async function draftIsCurrent(id: string) {
  try {
    const item = marker.safeParse(safeRead(markerPrefix + id))
    return (
      item.success &&
      item.data.expires > Date.now() &&
      item.data.digest === (await fingerprint(id, item.data.key))
    )
  } catch {
    return false
  }
}
