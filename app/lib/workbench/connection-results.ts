import { z } from 'zod'
import { getJson, sendJson } from './http'

export const connectionResult = z.strictObject({
  operation_id: z.uuid(),
  service_id: z.uuid().nullable(),
  service_revision: z.number().int().positive().nullable(),
  service_name: z.string(),
  connection_name: z.string(),
  auth: z.enum(['none', 'bearer', 'oauth']),
  provider_id: z.string().nullable(),
  expires_at: z.iso.datetime({ offset: true }).nullable(),
  requested: z.array(z.string()).nullable(),
  granted: z.array(z.string()).nullable(),
  revocation: z.enum(['none', 'manual', 'confirmed']),
  target_id: z.uuid().nullable(),
  target_revision: z.number().int().positive().nullable(),
  handoff_id: z.uuid().nullable(),
  status: z.enum([
    'checking',
    'authorizing',
    'exchanging',
    'granted',
    'expired',
    'denied',
    'cancelled',
    'external_unconfirmed',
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

export async function cancelAuthorization(id: string, csrfToken: string) {
  const item = await sendJson(
    connectionResult,
    '/api/workbench/method-skill-center/authorizations/' + z.uuid().parse(id) + '/cancel',
    { csrfToken },
  )
  if (item.operation_id !== id || item.auth !== 'oauth')
    throw new Error('Incorrect authorization receipt')
  return item
}
