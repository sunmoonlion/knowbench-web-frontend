import { z } from 'zod'
import { sendJson } from './http'

export const views = ['active', 'resources', 'tasks', 'inactive', 'unverified', 'all'] as const
const basis = z.enum(['installation', 'registration', 'platform', 'decision', 'formal', 'read'])
const id = z.uuid()
const str = z.string().nullable()
const time = z.iso.datetime({ offset: true })
const state = z.enum([
  'active',
  'replaced',
  'withdrawn',
  'unavailable',
  'unverified',
  'expired',
  'ended',
  'disabled',
  'reauth_required',
  'disconnected',
  'dependency',
  'required',
  'refused',
])
const path = z.strictObject({
  state,
  asset_id: id.nullable(),
  name: z.string(),
  account: str,
  version: str,
  entry: str,
  effect: z.enum(['read', 'write', 'send', 'script', 'instruction', 'function']).nullable(),
  purpose: str,
  destination: str,
  fields: z.array(z.string()),
  dependencies: z.array(z.string()),
  step: str,
  context: str,
  expires_at: time.nullable(),
  changed_at: time.nullable(),
  delegated: z.boolean(),
  verified_zero: z.boolean(),
})
export const grant = z.strictObject({
  grant_id: id,
  basis,
  revision: z.string(),
  reference: str,
  task_id: id.nullable(),
  session_id: id.nullable(),
  decided_at: time.nullable(),
  expires_at: time.nullable(),
  paths: z.array(path).min(1),
})
const page = z.strictObject({
  checked_at: time,
  matched: z.number().int().nonnegative(),
  unverified: z.number().int().nonnegative(),
  gaps: z.array(
    z.strictObject({
      name: z.string(),
      account: str,
      state,
      task_id: id.nullable(),
      asset_id: id.nullable(),
    }),
  ),
  items: z.array(grant),
  cursor: str,
})

export type Grant = z.infer<typeof grant>
export type GrantFilters = {
  view?: (typeof views)[number]
  grant_id?: string
  basis?: Grant['basis']
  asset_id?: string
  version?: string
  term?: string
  task_id?: string
  since?: string
  until?: string
  cursor?: string
}
export type GrantLink = (filters: GrantFilters) => void
export const grantKey = (owner: string) => ['workbench', 'resource-grants', owner] as const
export const grantPage = (filters: GrantFilters, csrfToken: string) =>
  sendJson(page, '/api/workbench/method-skill-center/grants/search', { body: filters, csrfToken })
