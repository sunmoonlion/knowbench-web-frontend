import { z } from 'zod'
import { getJson, sendJson, seg } from './http'

const base = '/api/workbench/personal-agents'
export const scenes = ['chat', 'work', 'expert', 'immediate'] as const
export const states = ['configured', 'disabled', 'retired'] as const
export const actions = ['create', 'copy', 'edit', 'disable', 'restore', 'retire'] as const
const action = z.enum(actions)
const time = z.iso.datetime({ offset: true })
const cursor = z.object({ at: time, after: z.uuid() }).strict()
const reference = z.object({ agent_id: z.uuid(), revision: z.number().int().positive() }).strict()
const profile = z
  .object({ name: z.string(), duty: z.string(), scenes: z.array(z.enum(scenes)) })
  .strict()
const agent = reference.extend({
  profile,
  created_at: time,
  updated_at: time,
  state: z.enum(states),
  generation: z.number().int().positive(),
  actions: z.array(action),
  execution: z.literal('not_open'),
  last_used_at: z.null(),
  linked_plans: z.literal(0),
})
export const request = z.object({ operation_id: z.uuid(), action }).strict()
const receipt = request.extend({ saved: reference, current: agent })
export type Registration = z.infer<typeof agent>
export type Profile = z.infer<typeof profile>
export type Operation = z.infer<typeof request>
export type Change = Operation & { agent_id?: string; expected_revision: number; profile?: Profile }
export type Filter = Registration['state'] | 'all'
export type Cursor = z.infer<typeof cursor> | null
export type Receipt = z.infer<typeof receipt>

export function list(q: string, state: Filter, page: Cursor) {
  const params = new URLSearchParams()
  if (q) params.set('q', q)
  if (state !== 'all') params.set('state', state)
  if (page) {
    params.set('at', page.at)
    params.set('after', page.after)
  }
  return getJson(
    z.object({ items: z.array(agent), next: cursor.nullable() }).strict(),
    base + (params.size ? '?' + params.toString() : ''),
  )
}
export const detail = (id: string) => getJson(agent, base + '/' + seg(id))
export const lookup = (op: Operation) =>
  getJson(receipt, base + '/operations/' + seg(op.action) + '/' + seg(op.operation_id))
export const save = (body: Change, csrfToken: string) =>
  sendJson(receipt, base, { body, csrfToken, signal: AbortSignal.timeout(20_000) })
