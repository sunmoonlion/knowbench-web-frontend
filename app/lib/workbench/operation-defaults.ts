import { z } from 'zod'
import { getJson, sendJson } from './http'

const key = z.string().regex(/^c_[0-9a-f]{32}_[0-9a-f]{16}$/)
const column = z.strictObject({
  selected: z.array(key),
  unavailable: z.array(z.string()),
  remaining: z.int().min(0).max(50),
})
const view = z.strictObject({
  connection_id: z.uuid(),
  asset_revision: z.int().positive(),
  revision: z.int().nonnegative(),
  reason: z.enum(['unset', 'legacy', 'saved', 'inactive', 'renewed']),
  basis: z.string().regex(/^[0-9a-f]{64}$/),
  options: z.array(z.strictObject({ key, name: z.string(), available: z.boolean() })),
  chat: column,
  work: column,
})
const receipt = z.strictObject({
  connection_id: z.uuid(),
  revision: z.int().positive(),
  operation_id: z.uuid(),
})
const path = (id: string) =>
  '/api/workbench/method-skill-center/connections/' + z.uuid().parse(id) + '/defaults'
export type Defaults = z.infer<typeof view>
export type Picks = Record<'chat' | 'work', string[]>
export const readDefaults = (id: string) => getJson(view, path(id))
export const saveDefaults = (
  { connection_id, asset_revision, basis, revision }: Defaults,
  picks: Picks,
  operation_id: string,
  csrfToken: string,
) =>
  sendJson(receipt, path(connection_id), {
    method: 'PUT',
    csrfToken,
    body: { revision, asset_revision, basis, operation_id, ...picks },
  })
