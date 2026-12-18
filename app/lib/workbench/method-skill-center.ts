import { z } from 'zod'
import { getJson, sendJson } from './http'
export const methodSkillCenterKey = ['workbench-method-skill-center'] as const
const resourceKind = z.enum(['mcp', 'skill', 'program'])
const resource = z.strictObject({
  kind: resourceKind,
  id: z.union([z.uuid(), z.enum(['materials', 'data'])]),
  name: z.string(),
  purpose: z.string(),
  origin: z.string().nullish(),
  account: z.string().nullable(),
  version: z.string().nullable(),
  revision: z.number().int().positive().nullable(),
  changed_at: z.iso.datetime({ offset: true }).nullable(),
  attention: z.boolean(),
  has_update: z.boolean().optional(),
  status: z.enum([
    'active',
    'disabled',
    'disconnected',
    'reauth_required',
    'missing_dependency',
    'no_operations',
    'task',
  ]),
})
const page = z.strictObject({
  total: z.number().int().nonnegative(),
  revision: z.string().regex(/^[a-f0-9]{64}$/),
  checked_at: z.iso.datetime({ offset: true }),
  items: z.array(resource),
})
export type Resource = z.infer<typeof resource>
export type ResourceKind = Resource['kind']
export type ResourceFilters = {
  asset_id?: string
  kind: ResourceKind | null
  term: string
  attention: boolean
  page: number
  revision?: string
}
export function searchResources(filters: ResourceFilters, locale: string, csrfToken: string) {
  return sendJson(page, '/api/workbench/method-skill-center/resources/search', {
    method: 'POST',
    body: { ...filters, locale },
    csrfToken,
  })
}

const source = z.object({
  source_id: z.uuid(),
  version: z.number().int().positive(),
  kind: z.literal('script'),
  name: z.string(),
  digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
})
export type DirectSource = z.infer<typeof source>
export type SourceInput = Pick<DirectSource, 'kind' | 'name'> & { content: string }
const sourcePath = '/api/workbench/method-skill-center/sources'
export async function programVersions(id: string, revision: number) {
  const versions = await getJson(
    z.array(source).nonempty(),
    `${sourcePath}/${encodeURIComponent(id)}?revision=${revision}`,
  )
  if (
    versions[0].version !== revision ||
    versions.some((s) => s.source_id !== id || s.version > revision)
  )
    throw new Error('Unexpected program revision')
  return versions
}
export const loadSource = (s: DirectSource) =>
  getJson(
    source.extend({ content: z.string() }),
    `${sourcePath}/${s.source_id}/${s.version}?digest=${encodeURIComponent(s.digest)}`,
  )
export const withdrawSource = (s: DirectSource, csrfToken: string) =>
  sendJson(
    z.object({ withdrawn: z.literal(true) }),
    `${sourcePath}/${s.source_id}/${s.version}?digest=${encodeURIComponent(s.digest)}`,
    { method: 'DELETE', csrfToken },
  )
export const saveSource = (id: string, version: number, body: SourceInput, csrfToken: string) =>
  sendJson(source, `${sourcePath}/${id}/${version}`, { method: 'PUT', body, csrfToken })

const discovery = '/api/workbench/method-skill-center/skill-discovery'
const discoverySettings = z.strictObject({
  chat: z.boolean(),
  work: z.boolean(),
  revision: z.int().nonnegative(),
})
export type DiscoverySettings = z.infer<typeof discoverySettings>
export const getDiscovery = () => getJson(discoverySettings, discovery)
export const saveDiscovery = (
  body: DiscoverySettings & { operation_id: string },
  csrfToken: string,
) => sendJson(discoverySettings, discovery, { method: 'PUT', csrfToken, body })
