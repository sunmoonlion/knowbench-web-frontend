import { z } from 'zod'

import { aiRoleSchema } from '@/contracts/workbench-settings'
import type { ConversationEvent } from '@/contracts/workbench-v2'

// Only use assignments on server receipts. A model's message cannot supply its own identity.
const assignment = z
  .object({
    definition_id: z.literal('knowbench.default'),
    definition_version: z.string().min(1),
    participant_id: z.uuid(),
    role_version: z.string().min(1),
    human_role: z.enum(['session_owner', 'not_required']),
    ai_role: aiRoleSchema,
    role_phase: z.enum(['blind', 'comparison', 'review', 'revision']).optional(),
  })
  .refine(
    (a) => !a.role_phase || a.ai_role === (a.role_phase === 'revision' ? 'executor' : 'reviewer'),
  )

export type AgentAssignment = z.infer<typeof assignment>

export function turnAssignments(events: readonly ConversationEvent[]) {
  const turns = new Map<string, AgentAssignment>()
  for (const event of events) {
    if (event.type !== 'turn/accepted' || typeof event.payload.request_id !== 'string') continue
    const result = assignment.safeParse(event.payload.agent_dispatch)
    if (
      result.success &&
      result.data.human_role === 'session_owner' &&
      result.data.ai_role === 'interactor'
    )
      turns.set(event.payload.request_id, result.data)
  }
  return turns
}

export function taskAssignments(events: readonly ConversationEvent[], task: string) {
  const attempts = new Map<string, AgentAssignment>()
  let paused = false
  for (const event of events) {
    if (event.task_id !== task) continue
    if (event.type === 'agent/paused') paused = true
    if (event.type === 'agent/assigned') paused = false
    if (event.type !== 'attempt/opened' || !event.attempt_id) continue
    const result = assignment.safeParse(event.payload.agent_dispatch)
    if (result.success && result.data.human_role === 'not_required')
      attempts.set(event.attempt_id, result.data)
  }
  return { attempts, paused }
}
