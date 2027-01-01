import { z } from 'zod'
import { resourceAssignment } from '@/lib/program-editor/launch'
import {
  specialtyVocabulary,
  methodAssignmentSchema,
  classificationCriteria,
  type Assignment,
  type SearchGroup,
} from '@/contracts/specialty'
import {
  programEnvironment,
  programContract,
  programListing,
  registeredProgram,
  type ProgramTarget,
  type DirectSource,
} from '@/lib/program-editor/sources'
import { getJson, sendJson } from './http'
export const methodSkillCenterKey = ['workbench-method-skill-center'] as const
export const resourcePages = (owner: string | undefined, locale: string) =>
  [...methodSkillCenterKey, owner, 'page', locale] as const
const resourceKind = z.enum(['mcp', 'skill', 'program'])
const unitKey = z.strictObject({
  entry: z.string().min(1),
  revision: z.int().positive(),
  definition: z.string().regex(/^[a-f0-9]{64}$/),
})
const unit = unitKey.extend({
  purpose: z.string(),
  classification: resourceAssignment.nullable(),
  public_classification: methodAssignmentSchema.nullable(),
  suggestion: methodAssignmentSchema
    .omit({ revision: true })
    .extend({
      source: z.enum(['name', 'purpose', 'input', 'output', 'agent_name', 'agent_purpose']),
    })
    .nullable(),
})
export type ResourceUnit = z.infer<typeof unit>
export const resourceUnits = z
  .record(z.string(), unit)
  .refine((rows) => Object.entries(rows).every(([key, value]) => key === value.entry))
const receipt = z.strictObject({
  target: unitKey.extend({ kind: resourceKind, asset_id: z.uuid() }),
  classification: resourceAssignment,
})
export type SpecialtyReceipt = z.infer<typeof receipt>
const resource = z.strictObject({
  unit: unit.optional(),
  suggested: z.boolean().optional(),
  kind: resourceKind,
  id: z.union([z.uuid(), z.enum(['materials', 'data'])]),
  name: z.string(),
  purpose: z.string(),
  origin: z.string().nullish(),
  account: z.string().nullable(),
  version: z.string().nullable(),
  version_count: z.number().int().positive().optional(),
  program_callers: z.enum(['runtime', 'codex', 'both', 'varies']).optional(),
  recommended_version: z.number().int().positive().optional(),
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
  source_count: z.int().nonnegative(),
  unit_count: z.int().nonnegative(),
  skill_count: z.int().nonnegative(),
  total: z.number().int().nonnegative(),
  revision: z.string().regex(/^[a-f0-9]{64}$/),
  checked_at: z.iso.datetime({ offset: true }),
  items: z.array(resource),
})
export type Resource = z.infer<typeof resource>
export type ResourceKind = Resource['kind']
export type Entry = Pick<Resource, 'id' | 'kind' | 'unit'>
export type CandidateSource = {
  kind: ResourceKind
  asset_id: string
  revision: number
  entry?: string
}
export type ResourceFilters = {
  within?: CandidateSource[]
  view: 'units' | 'sources'
  groups: SearchGroup[] | null
  asset_id?: string
  kind: ResourceKind | null
  term: string
  attention: boolean
  page: number
  revision?: string
}
export function searchResources(filters: ResourceFilters, locale: string, csrfToken: string) {
  const { groups, ...search } = filters
  return sendJson(
    page.refine(
      (p) =>
        p.skill_count <= p.unit_count &&
        p.items.every((x) => Boolean(x.unit) === (search.view === 'units')) &&
        p.total === (search.view === 'units' ? p.unit_count : p.source_count),
    ),
    '/api/workbench/method-skill-center/resources/search',
    {
      method: 'POST',
      body: { ...search, classification: classificationCriteria(groups), locale },
      csrfToken,
    },
  )
}

const specialties = '/api/workbench/method-skill-center/resources/specialties'
export const resourceVocabulary = () => getJson(specialtyVocabulary, specialties)
export const readSpecialty = (operation: string) =>
  getJson(
    receipt.refine((value) => value.classification.operation === operation),
    specialties + '/' + z.uuid().parse(operation),
  )
export function saveSpecialty(
  item: Entry,
  value: Assignment,
  operation: string,
  csrfToken: string,
) {
  if (!item.unit) throw new Error('Select a single entry')
  const { definition, entry, revision, classification } = item.unit
  const target = { asset_id: item.id, kind: item.kind, entry, revision, definition }
  const expected_revision = classification?.revision ?? 0
  const { classification_revision, service_industries, specialties: topics } = value
  return sendJson(
    receipt.refine(
      (r) =>
        r.classification.operation === operation &&
        r.classification.classification_revision === classification_revision &&
        r.classification.revision === expected_revision + 1 &&
        r.target.asset_id === item.id &&
        r.target.kind === item.kind &&
        r.target.definition === definition &&
        r.target.revision === revision &&
        r.target.entry === entry,
    ),
    specialties,
    {
      body: {
        operation,
        target,
        expected_revision,
        classification_revision,
        service_industries,
        specialties: topics,
      },
      csrfToken,
    },
  )
}

const sourcePath = '/api/workbench/method-skill-center/sources'
const listedProgram = programListing.safeExtend({ units: resourceUnits })
export type ListedProgram = z.infer<typeof listedProgram>
export async function programVersions(id: string, revision: number) {
  const versions = await getJson(
    z.array(listedProgram).nonempty(),
    `${sourcePath}/${encodeURIComponent(id)}?revision=${revision}`,
  )
  if (
    versions[0].version !== revision ||
    versions.filter((s) => s.recommended).length > 1 ||
    versions.some(
      (s, i) =>
        s.source_id !== id ||
        Object.values(s.units).some((unit) => unit.revision !== s.version) ||
        (s.access === 'owner') !== (versions[0].access === 'owner') ||
        (s.access !== 'owner' &&
          (s.state !== 'active' ||
            !s.program_contract ||
            s.unread ||
            s.recommended ||
            !!s.recommendation_basis)) ||
        (i > 0 && versions[i - 1].version <= s.version) ||
        (s.recommended && !s.recommendation_basis) ||
        (!!s.recommendation_basis && (s.state !== 'active' || !s.program_contract)),
    )
  )
    throw new Error('Unexpected program revision')
  return versions
}
export const loadSource = (s: ProgramTarget) =>
  getJson(
    registeredProgram
      .extend({ content: z.string() })
      .refine(
        (row) =>
          row.source_id === s.source_id && row.version === s.version && row.digest === s.digest,
      ),
    `${sourcePath}/${s.source_id}/${s.version}?digest=${encodeURIComponent(s.digest)}`,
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
