import { z } from 'zod'
import { getJson } from './http'

export const connectionResult = z.strictObject({
  operation_id: z.uuid(),
  service_id: z.uuid(),
  service_revision: z.number().int().positive(),
  service_name: z.string(),
  connection_name: z.string(),
  auth: z.enum(['none', 'bearer']),
  target_id: z.uuid().nullable(),
  target_revision: z.number().int().positive().nullable(),
  handoff_id: z.uuid().nullable(),
  status: z.enum([
    'checking',
    'discovering',
    'unknown',
    'connected',
    'incomplete',
    'rejected',
    'different_account',
    'changed',
    'unavailable',
  ]),
  connection_id: z.uuid().nullable(),
  revision: z.number().int().positive().nullable(),
  discovery_id: z.uuid().nullable(),
  started_at: z.iso.datetime({ offset: true }),
  finished_at: z.iso.datetime({ offset: true }).nullable(),
})
export type SetupResult = z.infer<typeof connectionResult>
const page = z.strictObject({ items: z.array(connectionResult), before: z.uuid().nullable() })
const root = '/api/workbench/method-skill-center/connection-results'

export async function findResult(id: string) {
  const item = await getJson(connectionResult, root + '/' + encodeURIComponent(id))
  if (item.operation_id !== id) throw new Error('Incorrect connection receipt')
  return item
}
export const listResults = (before?: string) =>
  getJson(page, root + (before ? '?before=' + encodeURIComponent(before) : ''))
