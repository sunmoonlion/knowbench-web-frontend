'use client'

import type { MessageResources } from './message-resources'
import type { TurnChoice } from '@/contracts/turn-models'
import { useRef } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { SessionRequestError } from '@/lib/auth/session-recovery'
import { useWorkbench } from './context'
import { getJson, sendJson, WorkbenchError } from './http'
import { turnAcceptedSchema, turnReceiptSchema } from '@/contracts/workbench-v2'

const path = '/api/workbench/turn-requests'
const pending = z
  .object({
    id: z.uuid(),
    revision: z.number().int().nonnegative().optional(),
    checkOnly: z.literal(true).optional(),
  })
  .strict()
type Stored = z.infer<typeof pending>
export type FirstInput = {
  kind: 'chat' | 'work'
  project: string | null
  text: string
  modelChoice: TurnChoice
  resources?: 'session' | 'none'
}
type Followup = {
  resources: MessageResources
  conversation: string
  text: string
  revision?: number
  modelChoice: TurnChoice
}
type Input = FirstInput | Followup
type Draft = Omit<FirstInput, 'modelChoice'>
const prefix = (actor: string) => 'workbench:turn:' + actor + ':'
const lookup = (id: string, signal?: AbortSignal) =>
  getJson(
    turnReceiptSchema.refine((row) => row.request_id === id),
    path + '/' + id,
    signal ? (input, init) => fetch(input, { ...init, signal }) : undefined,
  )
const recoverKey = (actor?: string) => ['workbench', 'recover-turns', actor] as const

// Keep only recovery metadata. Text stays with the tab's draft.
// Reopening the same question looks up its receipt before any further submission.
async function storageKey(actor: string | undefined, input: Draft | Followup) {
  if (!actor || !globalThis.crypto.subtle) return null
  const source =
    'conversation' in input
      ? ['followup', input.conversation]
      : ['first', input.kind, input.project]
  const bytes = new TextEncoder().encode(JSON.stringify([actor, ...source, input.text]))
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return (
    prefix(actor) +
    Array.from(new Uint8Array(hash), (x) => x.toString(16).padStart(2, '0')).join('')
  )
}

function read(key: string | null): Stored | null {
  if (!key) return null
  try {
    return pending.parse(JSON.parse(localStorage.getItem(key) ?? 'null'))
  } catch {
    return null
  }
}

export function forgetTurn(key: string | null, id: string) {
  if (key && read(key)?.id === id) {
    try {
      localStorage.removeItem(key)
    } catch {
      /* A surviving receipt can only recover its original work. */
    }
  }
}

async function check(id: string) {
  try {
    return await lookup(id)
  } catch (error) {
    if (error instanceof WorkbenchError && error.status === 404 && error.code === 'not_found')
      return null
    throw error
  }
}

function uncertain(error: unknown) {
  if (!(error instanceof WorkbenchError) || !error.status) return true
  // A timeout, interrupted proxy connection or unreadable error page is not
  // evidence that the application rejected the original submission.
  return (
    error.status < 400 ||
    error.status >= 500 ||
    error.status === 408 ||
    error.status === 499 ||
    error.code === 'backend_unavailable'
  )
}

export function useSubmitTurn() {
  const { user, csrfToken } = useWorkbench()
  const actor = user?.actorId
  const cache = useQueryClient()
  const memory = useRef(new Map<string, Stored>())
  return async (input: Input) => {
    const key = await storageKey(actor, input)
    const slot =
      key ??
      JSON.stringify([
        actor,
        'conversation' in input ? input.conversation : [input.kind, input.project],
        input.text,
      ])
    const local = memory.current.get(slot)
    const previous = local ?? read(key)
    const submission = previous ?? {
      id: crypto.randomUUID(),
      revision: 'conversation' in input ? input.revision : undefined,
    }
    const id = submission.id
    const follow = 'conversation' in input
    const matches = (row: z.infer<typeof turnReceiptSchema>) =>
      row.request_id === id &&
      (follow
        ? row.entry === 'followup' && row.session_id === input.conversation
        : row.entry === 'first' && row.kind === input.kind && row.project_id === input.project)
    const complete = () => {
      if (memory.current.get(slot)?.id === id) memory.current.delete(slot)
      forgetTurn(key, id)
      void cache.invalidateQueries({ queryKey: recoverKey(actor) })
    }
    if (previous) {
      const found = await check(id)
      if (found) {
        if (!matches(found)) throw new WorkbenchError('contract_invalid')
        complete()
        return found
      }
      if (!local || previous.checkOnly) throw new WorkbenchError('verification_required', 409)
    }
    const remember = (value: Stored) => {
      memory.current.set(slot, value)
      if (key) {
        try {
          localStorage.setItem(key, JSON.stringify(value))
        } catch {
          /* Use the in-memory id for this tab. */
        }
      }
    }
    remember({ ...submission, checkOnly: true })
    try {
      const receipt = follow
        ? await sendJson(
            turnAcceptedSchema.refine(
              (row) =>
                row.request_id === id &&
                (row.session_id === undefined || row.session_id === input.conversation) &&
                (row.entry === undefined || row.entry === 'followup'),
            ),
            `/api/workbench/sessions/${encodeURIComponent(input.conversation)}/turns`,
            {
              csrfToken,
              body: {
                request_id: id,
                expected_revision: submission.revision,
                text: input.text,
                model_choice: input.modelChoice,
                resources: input.resources,
              },
            },
          )
        : await sendJson(turnReceiptSchema.refine(matches), path, {
            csrfToken,
            body: {
              request_id: id,
              kind: input.kind,
              project_id: input.project,
              text: input.text,
              model_choice: input.modelChoice,
              resources: input.resources,
            },
          })
      if (receipt.status === 'verification_required')
        throw new WorkbenchError('verification_required', 409)
      complete()
      return receipt
    } catch (error) {
      if (error instanceof SessionRequestError) throw error
      if (error instanceof WorkbenchError && error.code === 'verification_required') {
        // Legacy requested events can predate the command and lookup tables.
        // A missing lookup must never turn those into a new POST.
        remember({ ...submission, checkOnly: true })
        void cache.invalidateQueries({ queryKey: recoverKey(actor) })
      } else if (uncertain(error)) {
        const found = await check(id).catch(() => null)
        if (found && matches(found)) {
          complete()
          return found
        }
        void cache.invalidateQueries({ queryKey: recoverKey(actor) })
        if (error instanceof WorkbenchError && error.code !== 'contract_invalid') {
          throw new WorkbenchError('submission_unknown', error.status, { cause: error })
        }
      } else {
        forgetTurn(key, id)
        if (
          error instanceof WorkbenchError &&
          ['stale_state_version', 'model_selection_changed', 'ai_role_unavailable'].includes(
            error.code,
          )
        )
          complete()
        else memory.current.set(slot, submission)
      }
      throw error
    }
  }
}

// Read only the currently waiting command. Keep its identity separate from
// draft recovery, which is keyed by the original submitted text.
export function useWaitingTurn(session: string, request: string, command: string) {
  const actor = useWorkbench().user?.actorId
  const active =
    !!actor && z.uuid().safeParse(request).success && z.uuid().safeParse(command).success
  const result = useQuery({
    queryKey: ['workbench', 'waiting-turn', actor, session, request, command],
    enabled: active,
    queryFn: async ({ signal }) => {
      const row = await lookup(request, signal)
      if (row.session_id !== session || row.command_id !== command)
        throw new WorkbenchError('contract_invalid')
      return row
    },
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchInterval: (q) =>
      ['accepted', 'version_hold', 'project_hold', 'device_hold', 'verification_required'].includes(
        q.state.data?.status ?? '',
      )
        ? 15000
        : false,
  })
  return active && result.isSuccess && !result.isPlaceholderData ? result.data : null
}

export function useRecoverTurns() {
  const actor = useWorkbench().user?.actorId
  return useQuery({
    queryKey: recoverKey(actor),
    enabled: Boolean(actor),
    retry: false,
    staleTime: 0,
    queryFn: async () => {
      if (!actor) return []
      let keys: string[]
      try {
        keys = Object.keys(localStorage).filter((k) => k.startsWith(prefix(actor)))
      } catch {
        return []
      }
      const results = []
      for (const key of keys) {
        const entry = read(key)
        if (!entry) continue
        const row = await check(entry.id)
        results.push({
          key,
          row: row ?? { request_id: entry.id, turn_id: null, status: 'unconfirmed' as const },
        })
      }
      return results
    },
  })
}

export async function matchesDraft(actor: string | undefined, input: Draft, key: string) {
  return (await storageKey(actor, input)) === key
}
