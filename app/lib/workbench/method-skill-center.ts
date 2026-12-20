import { z } from 'zod'
import fields from '@/contracts/provider-locks/program-environment.json'
import { getJson, sendJson } from './http'
export const methodSkillCenterKey = ['workbench-method-skill-center'] as const
export const resourcePages = (owner: string | undefined, locale: string) =>
  [...methodSkillCenterKey, owner, locale, 'page'] as const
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
    'withdrawn',
    'deleting',
    'deleted',
    'disconnected',
    'reauth_required',
    'missing_dependency',
    'missing_contract',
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

export const programEnvironment = z.strictObject({
  runtime: z.literal('python'),
  version: z.string().regex(new RegExp(fields.version.pattern)),
  dependencies: z
    .array(z.string().regex(new RegExp(fields.dependencies.items.pattern)))
    .max(fields.dependencies.maxItems)
    .refine((pins) => {
      const names = pins.map((pin) =>
        pin
          .split('==')[0]
          .toLowerCase()
          .replace(/[-_.]+/g, '-'),
      )
      return new Set(names).size === names.length
    }),
})

const programContract = z.strictObject({
  purpose: z.string().min(1).max(1000),
  input_schema: z.record(z.string(), z.unknown()),
  output_schema: z.record(z.string(), z.unknown()),
  entrypoint: z.strictObject({ kind: z.literal('script_file'), path: z.string() }),
  environment: programEnvironment,
})
export const registeredProgram = z.strictObject({
  source_id: z.uuid(),
  version: z.number().int().positive(),
  kind: z.literal('script'),
  name: z.string(),
  digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  program_contract: programContract.nullable(),
})
export type DirectSource = z.infer<typeof registeredProgram>
export const programState = z.enum(['active', 'disabled', 'withdrawn', 'deleting', 'deleted'])
const programListing = registeredProgram.extend({ state: programState, unread: z.boolean() })
export type ProgramListing = z.infer<typeof programListing>
type ProgramContract = z.infer<typeof programContract>
export type SourceInput = Pick<DirectSource, 'kind' | 'name'> & {
  content: string
  program_contract: ProgramContract
}
const sourcePath = '/api/workbench/method-skill-center/sources'
export async function programVersions(id: string, revision: number) {
  const versions = await getJson(
    z.array(programListing).nonempty(),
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
    registeredProgram
      .extend({ content: z.string() })
      .refine(
        (row) =>
          row.source_id === s.source_id && row.version === s.version && row.digest === s.digest,
      ),
    `${sourcePath}/${s.source_id}/${s.version}?digest=${encodeURIComponent(s.digest)}`,
  )
export const saveSource = (id: string, version: number, body: SourceInput, csrfToken: string) =>
  sendJson(
    registeredProgram.refine((row) => row.source_id === id && row.version === version),
    `${sourcePath}/${id}/${version}`,
    { method: 'PUT', body, csrfToken },
  )

const environmentRequest = z.strictObject({
  request_id: z.uuid(),
  source_id: z.uuid(),
  version: z.number().int().positive(),
  digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  environment: programContract.shape.environment,
  state: z.enum([
    'pending',
    'reviewing',
    'preparing',
    'verification',
    'ready',
    'unavailable',
    'disabled',
    'stopped',
  ]),
  public_reason: z.string().max(1000).nullable(),
  revision: z.number().int().positive(),
  submitted_at: z.iso.datetime({ offset: true }),
  updated_at: z.iso.datetime({ offset: true }),
})
export type ProgramEnvironmentRequest = z.infer<typeof environmentRequest>
const environmentChoice = z.strictObject({
  resolved: programEnvironment,
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  latest_version: registeredProgram.shape.version,
  latest_digest: registeredProgram.shape.digest,
  changed: z.array(
    z.enum([
      'name',
      'content',
      'purpose',
      'entrypoint',
      'input_schema',
      'output_schema',
      'environment',
    ]),
  ),
  selected_version: registeredProgram.shape.version.nullable(),
  available: z.boolean(),
  suspended: z.boolean(),
})
export type EnvironmentChoice = z.infer<typeof environmentChoice>
const programEnvironmentStatus = z.strictObject({
  supported: z.boolean(),
  request: environmentRequest.nullable(),
  choice: environmentChoice.nullable(),
})
export type ProgramEnvironmentStatus = z.infer<typeof programEnvironmentStatus>
function matchesRequest(s: DirectSource, request: ProgramEnvironmentRequest) {
  const environment = s.program_contract?.environment
  return (
    !!environment &&
    request.source_id === s.source_id &&
    request.version === s.version &&
    request.digest === s.digest &&
    request.environment.runtime === environment.runtime &&
    request.environment.version === environment.version &&
    request.environment.dependencies.length === environment.dependencies.length &&
    request.environment.dependencies.every((item, i) => item === environment.dependencies[i])
  )
}
export const getProgramEnvironmentRequest = (s: DirectSource) =>
  getJson(
    programEnvironmentStatus.refine(
      ({ request, choice }) =>
        (!request || matchesRequest(s, request)) &&
        (!choice ||
          (choice.latest_version >= s.version &&
            (request
              ? !choice.selected_version || choice.selected_version > s.version
              : choice.selected_version === s.version))),
    ),
    `${sourcePath}/${s.source_id}/${s.version}/environment-request?digest=${encodeURIComponent(s.digest)}`,
  )
export const submitProgramEnvironmentRequest = (
  s: DirectSource,
  operationId: string,
  csrfToken: string,
) =>
  sendJson(
    environmentRequest.refine((request) => matchesRequest(s, request)),
    '/api/workbench/method-skill-center/environment-requests',
    {
      method: 'POST',
      csrfToken,
      body: {
        operation_id: operationId,
        source_id: s.source_id,
        version: s.version,
        digest: s.digest,
      },
    },
  )

export const selectEnvironment = (
  request: ProgramEnvironmentRequest,
  choice: EnvironmentChoice,
  operationId: string,
  csrfToken: string,
) =>
  sendJson(
    registeredProgram.refine(
      (row) =>
        row.source_id === request.source_id &&
        row.version === choice.latest_version + 1 &&
        row.digest === request.digest,
    ),
    '/api/workbench/method-skill-center/environment-selections',
    {
      method: 'POST',
      csrfToken,
      body: {
        operation_id: operationId,
        source_id: request.source_id,
        version: request.version,
        digest: request.digest,
        request_id: request.request_id,
        request_revision: request.revision,
        latest_version: choice.latest_version,
        latest_digest: choice.latest_digest,
        fingerprint: choice.fingerprint,
      },
    },
  )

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
