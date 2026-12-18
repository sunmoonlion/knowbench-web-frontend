import { z } from 'zod'

import { rules } from './collaboration-rules'
import { turnBudget } from '@/contracts/turn-models'
import { aiRoleSchema } from '@/contracts/workbench-settings'
import type { ConversationEvent } from '@/contracts/workbench-v2'

// Only use assignments on server receipts. A model's message cannot supply its own identity.
const assignment = z
  .object({
    definition_id: z.literal('knowbench.default'),
    work_id: z.uuid(),
    agent_id: z.never().optional(),
    agent_target: z.never().optional(),
    definition_version: z.string().min(1),
    participant_id: z.uuid(),
    collaboration: rules.optional(),
    role_version: z.string().min(1),
    planned_model: z
      .strictObject({ provider: z.string().min(1), model: z.string().min(1) })
      .optional(),
    platform_budget: turnBudget.optional(),
    model_source: z.enum(['default', 'personal', 'turn', 'task']).optional(),
    model_connection: z
      .strictObject({
        credential_id: z.uuid(),
        provider: z.string().min(1),
        model: z.string().min(1),
      })
      .optional(),
    credential_revision: z.number().int().positive().optional(),
    model_basis: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    sandbox_revision: z.uuid().optional(),
    human_role: z.enum(['session_owner', 'not_required']),
    ai_role: aiRoleSchema,
    role_phase: z.enum(['blind', 'comparison', 'review', 'revision']).optional(),
  })
  .refine(
    (a) =>
      !a.model_source ||
      (a.planned_model &&
        a.model_basis &&
        (a.human_role === 'not_required'
          ? a.model_source !== 'turn' &&
            (a.sandbox_revision ? a.ai_role === 'executor' && !a.role_phase : !!a.model_connection)
          : !!a.sandbox_revision && a.model_source !== 'task') &&
        (a.model_connection
          ? a.model_connection.provider === a.planned_model.provider &&
            a.model_connection.model === a.planned_model.model &&
            !!a.credential_revision
          : a.model_source === 'default' && !a.credential_revision)),
  )
  .refine(
    (a) => !a.role_phase || a.ai_role === (a.role_phase === 'revision' ? 'executor' : 'reviewer'),
  )

export type ReceiptSource = { session: string; event: string; task?: string }
const source = (event: ConversationEvent) => ({ session: event.session_id, event: event.id })

export type AgentAssignment = z.infer<typeof assignment> &
  ReceiptSource & { previousVersion?: string; recovered?: true }

export type AttemptDispatch =
  | AgentAssignment
  | (ReceiptSource & { ai_role: 'not_required'; human_role: 'not_required'; role_phase?: never })

export function turnAssignments(events: readonly ConversationEvent[]) {
  const turns = new Map<string, AgentAssignment>()
  const requested = new Map<string, ConversationEvent | null>()
  const accepted = new Map<string, ConversationEvent | null>()
  for (const event of events) {
    if (event.type !== 'turn/accepted' && event.type !== 'turn/requested') continue
    const id = event.payload.request_id
    if (typeof id !== 'string' || !id) continue
    const index = event.type === 'turn/requested' ? requested : accepted
    index.set(id, index.has(id) ? null : event)
  }
  for (const [id, event] of accepted) {
    const original = requested.get(id)
    if (
      !original ||
      !event ||
      event.session_id !== original.session_id ||
      original.payload.command_id !== event.payload.command_id
    )
      continue
    const result = assignment.safeParse(event.payload.agent_dispatch)
    if (
      !result.success ||
      result.data.human_role !== 'session_owner' ||
      result.data.ai_role !== 'interactor'
    )
      continue
    // A compatible release may have changed version. It cannot change the
    // accepted work or participant, even when two questions read identically.
    let previousVersion: string | undefined
    if ('agent_dispatch' in original.payload) {
      const prior = assignment.safeParse(original.payload.agent_dispatch)
      if (
        !prior.success ||
        prior.data.work_id !== result.data.work_id ||
        prior.data.participant_id !== result.data.participant_id ||
        prior.data.human_role !== result.data.human_role ||
        prior.data.ai_role !== result.data.ai_role ||
        prior.data.role_version !== result.data.role_version ||
        JSON.stringify(prior.data.platform_budget) !==
          JSON.stringify(result.data.platform_budget) ||
        prior.data.model_source !== result.data.model_source ||
        prior.data.model_basis !== result.data.model_basis ||
        prior.data.sandbox_revision !== result.data.sandbox_revision ||
        prior.data.credential_revision !== result.data.credential_revision ||
        JSON.stringify(prior.data.model_connection) !==
          JSON.stringify(result.data.model_connection) ||
        JSON.stringify(prior.data.planned_model) !== JSON.stringify(result.data.planned_model) ||
        prior.data.collaboration?.revision !== result.data.collaboration?.revision ||
        prior.data.collaboration?.limits_version !== result.data.collaboration?.limits_version ||
        prior.data.collaboration?.mode !== result.data.collaboration?.mode ||
        prior.data.collaboration?.allow_requests !== result.data.collaboration?.allow_requests
      )
        continue
      if (prior.data.definition_version !== result.data.definition_version)
        previousVersion = prior.data.definition_version
    }
    if (result.data.collaboration && !('agent_dispatch' in original.payload)) continue
    turns.set(id, {
      ...result.data,
      ...source(event),
      ...(event.payload.receipt_source === 'thread_history' &&
      typeof event.payload.command_id === 'string' &&
      event.payload.command_id &&
      'agent_dispatch' in original.payload
        ? { recovered: true as const }
        : {}),
      ...(previousVersion ? { previousVersion } : {}),
    })
  }
  return turns
}

export function taskAssignments(events: readonly ConversationEvent[], task: string) {
  const attempts = new Map<string, AttemptDispatch>()
  const opened = new Set<string>()
  let paused = false
  for (const event of events) {
    if (event.task_id !== task) continue
    if (event.type === 'agent/paused') paused = true
    if (event.type === 'agent/assigned') paused = false
    if (event.type !== 'attempt/opened' || !event.attempt_id) continue
    if (opened.has(event.attempt_id)) {
      attempts.delete(event.attempt_id)
      continue
    }
    opened.add(event.attempt_id)
    if (
      event.payload.role === 'execute' &&
      event.payload.human_role === 'not_required' &&
      event.payload.ai_role === 'not_required' &&
      event.payload.attempt_id === event.attempt_id &&
      !('agent_dispatch' in event.payload)
    ) {
      attempts.set(event.attempt_id, {
        ...source(event),
        task,
        ai_role: 'not_required',
        human_role: 'not_required',
      })
      continue
    }
    const result = assignment.safeParse(event.payload.agent_dispatch)
    if (result.success && result.data.human_role === 'not_required')
      attempts.set(event.attempt_id, { ...result.data, ...source(event), task })
  }
  return { attempts, paused }
}
