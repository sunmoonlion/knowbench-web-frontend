import { browserScope, localScope } from './capabilities'
import { z } from 'zod'
import { turnBudget, turnLimit } from '@/contracts/turn-models'
import { getJson, sendJson } from './http'

const option = z.strictObject({
  browser: browserScope.nullish(),
  local: localScope.nullish(),
  key: z.string(),
  connection_id: z.uuid(),
  revision: z.number().int().positive(),
  name: z.string(),
  account: z.string(),
  service: z.string(),
  operation: z.string(),
  description: z.string(),
  effect: z.enum(['read', 'write', 'send']),
  proof: z.string().regex(/^[a-f0-9]{64}$/),
  selected: z.boolean(),
})
const operation = z.strictObject({
  id: z.uuid(),
  request_id: z.string(),
  turn_id: z.string(),
  raised_at: z.iso.datetime({ offset: true }),
  temporary: z.boolean(),
  demand: z.strictObject({
    operation: z.string(),
    reference: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .nullable(),
    reason: z.string(),
    service: z.string().nullable(),
    account: z.string().nullable(),
  }),
  status: z.enum([
    'open',
    'declined',
    'waiting',
    'queued',
    'started',
    'completed',
    'cancelled',
    'blocked',
    'checking',
    'replaced',
  ]),
  reason: z
    .enum([
      'stopped',
      'replaced',
      'control',
      'account',
      'operation',
      'capacity',
      'runtime',
      'original_action',
      'model',
      'sandbox',
      'not_loaded',
      'dispatch',
      'another',
      'unconfirmed',
      'selection',
      'project',
    ])
    .nullable(),
  revision: z.int().nonnegative(),
  options: z.array(option),
  choice: option.nullable(),
  decision_id: z.uuid().nullable(),
  platform_budget: turnBudget.extend({ limit: turnLimit.nullable() }).nullable(),
  continuation_id: z.string().nullable(),
  continuation_turn: z.string().nullable(),
  call_ids: z.array(z.uuid()),
})
const collection = z.strictObject({ session_id: z.uuid(), items: z.array(operation) })
export type OperationNeed = z.infer<typeof operation>
const root = (sid: string) => '/api/workbench/sessions/' + z.uuid().parse(sid) + '/operation-needs'
export const needsKey = (sid: string, owner?: string) =>
  ['workbench', 'operation-needs', sid, owner] as const
export async function needs(sid: string) {
  const result = await getJson(collection, root(sid))
  if (result.session_id !== sid) throw new Error('Unexpected conversation')
  return result.items
}
export async function stopWaiting(sid: string, item: OperationNeed, csrfToken: string) {
  const response = await sendJson(operation, root(sid) + '/' + item.id + '/stop', {
    csrfToken,
    body: { decision_id: item.decision_id },
  })
  if (
    response.id !== item.id ||
    response.decision_id !== item.decision_id ||
    response.request_id !== item.request_id ||
    response.temporary !== item.temporary ||
    response.turn_id !== item.turn_id
  )
    throw new Error('Unexpected progress')
  return response
}
export async function decide(
  sid: string,
  item: OperationNeed,
  decision_id: string,
  csrfToken: string,
  proof?: string,
) {
  const response = await sendJson(operation, root(sid) + '/' + item.id, {
    csrfToken,
    body: {
      revision: item.revision,
      decision_id,
      ...(proof
        ? {
            action: item.temporary ? 'enable_once' : 'enable',
            proof,
            platform_budget: item.platform_budget,
          }
        : { action: 'decline' }),
    },
  })
  if (
    response.id !== item.id ||
    response.decision_id !== decision_id ||
    response.request_id !== item.request_id ||
    response.temporary !== item.temporary ||
    response.turn_id !== item.turn_id
  )
    throw new Error('Unexpected operation decision')
  return response
}
