import { personalOffer, turnReceipt } from '@/lib/program-editor/bounded-turn'
import {
  formalMethodSelectionsSchema,
  formalMethodReferenceSchema,
} from './formal-method-reference'
import { entryKey, programEntries, launchKey } from '@/lib/program-editor/launch'
import { registeredProgram } from '@/lib/program-editor/sources'
import { capture } from '@/lib/program-editor/trials'
import { programFile } from '@/lib/program-editor/originals'
import { programPin, reviewedPrograms, chosenPrograms } from './conversation-programs'
import { changeReceipt, affectedSessions } from './connection-changes'
import { withHandoff } from './resource-handoffs'
import { z } from 'zod'
import { getJson, sendJson } from '@/lib/workbench/http'
import { resourceAssignment, resourceUnits } from './method-skill-center'

export const methodRequirementsSchema = z
  .object({
    tools: z.array(
      z.object({ url: z.string(), name: z.string(), requirement_id: z.string() }).strict(),
    ),
    skills: z.array(
      z
        .object({
          name: z.string(),
          version: z.string(),
          digest: z.string(),
          required_tools: z
            .array(z.object({ url: z.string(), name: z.string() }).strict())
            .optional(),
        })
        .strict(),
    ),
  })
  .strict()

export const accessRequirementSchema = z
  .object({
    requirement_id: z.string(),
    capability_ref: z.string(),
    version: z.string(),
    operations: z.array(z.string()),
    resources: z.array(
      z
        .object({
          resource_kind: z.literal('connector'),
          resource_role: z.string(),
          values: z.array(z.string()),
        })
        .strict(),
    ),
    data_transfer: z
      .object({
        destination: z.string(),
        argument_fields: z.array(z.string()),
        purpose: z.string(),
      })
      .strict(),
    required_when: z.enum(['always', 'when_selected']),
    on_unavailable: z.enum(['pause', 'fail', 'skip_optional']),
    origin_steps: z.array(z.string()).optional(),
  })
  .strict()

const tool = z
  .object({
    key: z.string().optional(),
    name: z.string(),
    description: z.string(),
    inputSchema: z.record(z.string(), z.unknown()),
    outputSchema: z.record(z.string(), z.unknown()).nullish(),
  })
  .strict()
const operationOrigin = z.enum(['declared', 'confirmed', 'unverified'])
const operationDigest = z.string().regex(/^[a-f0-9]{64}$/)
const skillOperation = z.strictObject({
  url: z.string(),
  name: z.string(),
  purpose: z.string().optional(),
  descriptor_digest: operationDigest.optional(),
})
const editionOperation = skillOperation.extend({
  origin: operationOrigin,
  suggestion: z
    .strictObject({
      operation_id: z.uuid(),
      proof: operationDigest,
      index: z.int().nonnegative(),
      resource: z.string(),
      line: z.int().positive(),
      quote: z.string(),
    })
    .optional(),
})
export type ToolRequirement = z.infer<typeof skillOperation>

const programNeed = programPin.extend({
  entry: z.string().min(1).max(200),
  trigger: z.string().min(1).max(300).nullable(),
  purpose: z.string().min(1).max(300),
})
const programOption = programPin.extend({
  name: z.string(),
  entry: z.string(),
  purpose: z.string(),
})
const programMatch = programPin.extend({
  name: z.string().nullable(),
  entry: z.string().nullable(),
  status: z.enum(['matched', 'different', 'unavailable', 'review']),
})
const editionProgram = programNeed.extend({
  entry: programNeed.shape.entry.nullable(),
  origin: z.enum(['confirmed', 'declared']),
  suggestion: editionOperation.shape.suggestion,
})
export type ProgramNeed = z.infer<typeof programNeed>
export type ProgramMatch = z.infer<typeof programMatch>
export type ProgramOption = z.infer<typeof programOption>
export type EditionProgram = z.infer<typeof editionProgram>
export const skillDependencySchema = z
  .object({
    service_url: z.string(),
    tool_name: z.string(),
    origin: operationOrigin,
    purpose: z.string().nullable(),
    descriptor_digest: operationDigest.nullable(),
    status: z.enum([
      'available',
      'selected',
      'selection_required',
      'outside_step',
      'connection_required',
      'connection_inactive',
    ]),
    candidates: z.array(
      z
        .object({
          key: z.string(),
          connection_id: z.uuid(),
          connection_name: z.string(),
          account_label: z.string(),
          status: z.string(),
        })
        .strict(),
    ),
  })
  .strict()
export type SkillDependency = z.infer<typeof skillDependencySchema>
const platformPin = z.strictObject({
  slug: z.string(),
  release: z.int().positive(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
})
const executionLocation = z.enum(['cloud_browser', 'local_browser', 'local_desktop'])
export type ExecutionLocation = z.infer<typeof executionLocation>
const pairedTarget = z.strictObject({
  location: executionLocation.exclude(['cloud_browser']),
  environment_id: z.uuid(),
  device_id: z.uuidv4(),
})
export type PairedTarget = z.infer<typeof pairedTarget>
const platformOffer = platformPin.extend({
  name: z.string(),
  description: z.string(),
  version: z.string(),
  locations: z.array(executionLocation),
})
export type PlatformOffer = z.infer<typeof platformOffer>
const skillFile = z.strictObject({
  path: z.string(),
  size: z.int().nonnegative(),
  sha256: z.string(),
  media_type: z.string(),
})
const detail = z
  .object({
    service_id: z.uuid().nullish(),
    service_revision: z.number().int().positive().nullish(),
    service_unavailable: z.boolean().optional(),
    paired: pairedTarget.nullish(),
    bearer_verified: z.boolean().optional(),
    url: z.string().optional(),
    account_label: z.string().optional(),
    auth: z.string().optional(),
    oauth: z
      .object({
        provider_id: z.string(),
        protocol: z.enum(['mcp', 'a2a']),
        issuer: z.string(),
        account_id: z.string(),
        scopes: z.array(z.string()),
      })
      .strict()
      .nullish(),
    reauth_reason: z.string().nullish(),
    tools: z.array(tool).optional(),
    checked_at: z.string().optional(),
    revocation: z.string().optional(),
    description: z.string().optional(),
    version: z.string().optional(),
    digest: z.string().optional(),
    platform: platformPin.nullish(),
    imported_from: z.enum(['repository', 'written', 'markdown', 'zip', 'platform']).nullish(),
    display_name: z.string().nullish(),
    tool_requirements: z
      .array(editionOperation.extend({ connection_id: z.uuid().nullish() }))
      .optional(),
    dependency_status: z.array(skillDependencySchema).optional(),
    program_requirements: z.array(editionProgram).optional(),
    program_status: z.array(programMatch).optional(),
    format: z.string().optional(),
    source: z
      .object({ repository: z.string(), commit: z.string(), path: z.string() })
      .strict()
      .nullable()
      .optional(),
    files: z.array(skillFile).optional(),
  })
  .strict()
export const assetSchema = z
  .object({
    id: z.uuid(),
    kind: z.enum(['connection', 'skill']),
    name: z.string(),
    revision: z.number().int(),
    status: z.string(),
    detail,
    created_at: z.string(),
    updated_at: z.string(),
  })
  .strict()
export type Asset = z.infer<typeof assetSchema>
const hash = z.string().regex(/^[a-f0-9]{64}$/)
const listingStatus = z.enum(['fetching', 'incomplete', 'complete', 'unknown', 'stale'])
export const refreshReceipt = z.strictObject({
  connection_id: z.uuid(),
  discovery_id: z.uuid(),
  revision: z.number().int().positive(),
  publication_revision: z.number().int().positive().nullable(),
  status: listingStatus,
  last_checked_at: z.iso.datetime({ offset: true }).nullable(),
  finished_at: z.iso.datetime({ offset: true }).nullable(),
  held: z.array(z.string()),
  unread: z.boolean(),
  changes: z.array(
    z.strictObject({
      name: z.string(),
      kind: z.enum(['added', 'removed', 'changed']),
      fields: z.array(z.enum(['description', 'inputSchema', 'outputSchema', 'policy'])),
      previous: hash.nullable(),
      current: hash.nullable(),
    }),
  ),
})
export type RefreshReceipt = z.infer<typeof refreshReceipt>
const authorizationTerms = z.strictObject({
  provider_id: z.string(),
  scopes: z.array(z.string()).min(1),
  required: z.array(z.string()),
  basis_digest: z.string().regex(/^[a-f0-9]{64}$/),
})
export type AuthorizationTerms = z.infer<typeof authorizationTerms>

const publicListing = z.discriminatedUnion('status', [
  z.strictObject({
    status: z.literal('complete'),
    checked_at: z.iso.datetime({ offset: true }),
    count: z.int().nonnegative(),
    digest: z.string().regex(/^[a-f0-9]{64}$/),
  }),
  z.strictObject({
    status: z.literal('login'),
    checked_at: z.iso.datetime({ offset: true }),
    count: z.null(),
    digest: z.null(),
  }),
])
const manifestLabel = z
  .string()
  .min(1)
  .max(120)
  .refine((s) => s === s.trim())
const manifestLabels = z.strictObject({
  kind: z.literal('file_manifest'),
  version_label: manifestLabel,
  bytes_label: manifestLabel,
  sha256_label: manifestLabel,
})
const scalarFormat = z.enum(['date', 'decimal'])

export const browserScope = z.strictObject({
  location: z.literal('cloud_browser'),
  site: z.string().startsWith('https://'),
  result_path: z.string().startsWith('/'),
  input_label: z.string().min(1),
  result_label: z.string().min(1),
  sends: z.string().min(1),
  returns: z.string().min(1),
  format: z.union([
    scalarFormat,
    manifestLabels.extend({
      path: z
        .string()
        .max(512)
        .regex(/^\/[a-zA-Z0-9_/-]*$/)
        .refine((p) => !p.includes('//')),
    }),
  ]),
  driver: z.literal('@playwright/mcp'),
  version: z.string(),
  browser: z.string(),
})
export type BrowserScope = z.infer<typeof browserScope>
export const localScope = browserScope
  .pick({
    input_label: true,
    result_label: true,
    sends: true,
    returns: true,
    version: true,
  })
  .extend({
    format: z.union([scalarFormat, manifestLabels]),
    location: pairedTarget.shape.location,
    source: z.string().min(1),
    application_version: z.string().nullable(),
    heading: z.string(),
    submit_label: z.string(),
    driver: z.literal('cua-driver'),
  })
export type LocalScope = z.infer<typeof localScope>
const localProgress = z.strictObject({
  generation: z.int().positive(),
  expires: z.int().positive(),
  revision: z.int().nonnegative(),
  status: z.enum(['submitted', 'active', 'waiting', 'paused', 'stopped', 'unknown', 'completed']),
  reason: z.enum([
    'none',
    'cancelled',
    'disconnected',
    'expired',
    'refused',
    'changed',
    'takeover',
    'unavailable',
    'revoked',
  ]),
  events: z
    .array(
      z.strictObject({
        stage: z.enum([
          'claimed',
          'launch_sent',
          'launched',
          'approved',
          'fill_sent',
          'filled',
          'query_sent',
          'verified',
        ]),
        proof: z.string().regex(/^[a-f0-9]{64}$/),
      }),
    )
    .max(8),
  control: z.enum(['run', 'pause', 'stop']),
  control_revision: z.int().nonnegative(),
  recorded_at: z.string(),
})
const browserStep = z.strictObject({
  generation: z.int().positive(),
  step: z.int().min(0).max(4),
  event: z.enum([
    'claimed',
    'navigate',
    'request',
    'response',
    'type',
    'submit',
    'verify',
    'verified',
  ]),
  proof: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .nullable(),
  recorded_at: z.iso.datetime({ offset: true }),
})
const displayText = z.strictObject({
  title: z.string().min(1).max(100),
  purpose: z.string().max(280),
  category: z.string().max(80),
})
export const operationLabel = z.strictObject({
  audience: z.enum(['public', 'personal']),
  revision: z.int().nonnegative(),
  source: z.enum(['native', 'owner', 'reviewer', 'model']),
  wording: displayText.nullable(),
})
export type OperationLabel = z.infer<typeof operationLabel>
export type OperationText = z.infer<typeof displayText>

export type WordingTarget = { name: string; revision: number; descriptor_digest: string }
const wordingOffer = personalOffer.extend({ description: z.string() })
const wordingReceipt = turnReceipt.extend({
  state: z.enum(['queued', 'processing', 'unconfirmed', 'saved', 'unchanged', 'failed']),
})
function wordingPath(id: string) {
  return base + '/method-skill-center/connections/' + encodeURIComponent(id) + '/operations/wording'
}
function wordingRecord(target: WordingTarget, operation?: string | null) {
  return wordingReceipt.refine(
    (receipt) =>
      receipt.revision === target.revision && (!operation || receipt.operation_id === operation),
  )
}
export const reviewWording = (id: string, target: WordingTarget, operation?: string | null) =>
  getJson(
    z.union([wordingOffer, wordingRecord(target, operation)]),
    wordingPath(id) + '?' + new URLSearchParams({ ...target, revision: String(target.revision) }),
  )

export const approveWording = (
  id: string,
  body: WordingTarget & { basis: string; operation_id: string },
  csrfToken: string,
) => sendJson(wordingRecord(body, body.operation_id), wordingPath(id), { csrfToken, body })

export function correctPrivateLabel(
  id: string,
  body: WordingTarget & {
    operation_id: string
    label_revision: number
    wording: OperationText
  },
  csrfToken: string,
) {
  return sendJson(
    operationLabel,
    base + '/method-skill-center/connections/' + encodeURIComponent(id) + '/operations/labels',
    { csrfToken, body },
  )
}
export const publicOperationsSchema = z.strictObject({
  service_id: z.uuid(),
  revision: z.int().positive(),
  listing: publicListing,
  approved_count: z.int().nonnegative(),
  agent_count: z.int().nonnegative(),
  direct_count: z.int().nonnegative(),
  total: z.int().nonnegative(),
  offset: z.int().nonnegative(),
  items: z
    .array(
      tool.omit({ key: true }).extend({
        label: operationLabel.nullish(),
        descriptor_digest: z.string().regex(/^[a-f0-9]{64}$/),
        reviewed: z
          .strictObject({
            browser: browserScope.nullish(),
            local: localScope.nullish(),
            agent_approved: z.boolean(),
            direct_approved: z.boolean(),
            operation: z.string(),
            version: z.string(),
            effect: z.enum(['read', 'write', 'send']),
          })
          .nullable(),
      }),
    )
    .max(10),
})

export const skillPin = z.strictObject({
  installation_id: z.uuid(),
  revision: z.int().positive(),
  asset_id: z.uuid(),
})
const edition = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  description: z.string(),
  version: z.string(),
  digest: z.string(),
  source: z
    .strictObject({ repository: z.string(), commit: z.string(), path: z.string() })
    .nullable(),
  platform: platformPin.nullish(),
  imported_from: z.enum(['repository', 'written', 'zip', 'markdown', 'platform']).nullable(),
  files: z.array(skillFile),
  tools: z.array(editionOperation),
  program_requirements: z.array(editionProgram).optional(),
})
const skillHistory = z.strictObject({
  observation: z
    .strictObject({
      tracking: z.boolean(),
      checked_at: z.iso.datetime({ offset: true }).nullable(),
      last_success: z.iso.datetime({ offset: true }).nullable(),
      issue: z.enum(['missing', 'invalid', 'unavailable']).nullable(),
      commit: z.string().nullable(),
      digest: z.string().nullable(),
    })
    .nullable(),
  pin: skillPin,
  source_url: z.string().nullable(),
  editions: z.array(edition.extend({ scripts: z.array(z.string()) })),
})
export type SkillHistory = z.infer<typeof skillHistory>
export type Edition = z.infer<typeof edition>
const switchSchema = z.strictObject({ pin: skillPin, difference: z.string() })
const operationTerms = z.strictObject({
  descriptor_digest: operationDigest,
  resource_fields: z.array(z.strictObject({ role: z.string(), path: z.array(z.string()) })),
  attachment_field: z.string().nullable(),
  browser: browserScope.nullish(),
  local: localScope.nullish(),
})
const operationReview = operationTerms.extend({
  label: operationLabel.nullish(),
  operation_version: z.string().min(1).nullable(),
  agent_approved: z.boolean(),
  direct_approved: z.boolean(),
  verified_zero_cost: z.boolean(),
  effect: z.enum(['read', 'write', 'send']).nullable(),
  eligibility: z.enum(['active', 'inactive', 'unverified', 'held']),
})
export type OperationReview = z.infer<typeof operationReview>
export const installationSchema = z
  .object({
    asset: assetSchema.nullable(),
    authorization: authorizationTerms.nullable(),
    refresh: refreshReceipt.nullish(),
    connection_change: changeReceipt.nullish(),
    history: skillHistory.nullish(),
    platform_offers: z.array(platformOffer).optional(),
    affected_sessions: affectedSessions.default([]),
    published_count: z.int().nonnegative().nullish(),
    units: resourceUnits,
    operation_evidence: z.record(
      z.string(),
      operationReview.extend({ has_wording_turn: z.boolean().optional() }),
    ),
    requirements: z.array(
      operationTerms.extend({
        url: z.string(),
        name: z.string(),
        service: z.string(),
        effect: z.enum(['read', 'write', 'send']),
        argument_fields: z.array(z.string()),
        open_arguments: z.boolean(),
      }),
    ),
    next_service: z.uuid().nullish(),
    services: z.array(
      z.strictObject({
        service_id: z.uuid(),
        revision: z.number().int().positive(),
        name: z.string(),
        provider: z.string(),
        purpose: z.string(),
        locations: z.array(executionLocation).optional(),
        authentication: z.array(z.enum(['bearer', 'none', 'oauth'])).min(1),
        public_listing: publicListing.nullable(),
        verifies_bearer: z.boolean(),
        authorization: authorizationTerms.nullable(),
        protocol: z.literal('mcp'),
        accounts: z.array(
          z.strictObject({ id: z.uuid(), name: z.string(), account_label: z.string() }),
        ),
      }),
    ),
    runtime_enabled: z.boolean(),
    script_execution_enabled: z.boolean(),
  })
  .strict()
export const resourceAuthorityRefSchema = z
  .object({
    record_id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/),
    revision: z.number().int().min(1),
    digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  })
  .strict()
const delegationIdentity = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/)
export const delegationOptionSchema = z
  .object({
    tool_key: z.string().min(1).max(256),
    authority: resourceAuthorityRefSchema,
    issuer: z.string().min(1).max(200),
    expires_at: z.iso.datetime({ offset: true }),
    binding: z
      .object({
        kind: z.literal('accepted_plan').default('accepted_plan'),
        parent_method_id: delegationIdentity,
        parent_snapshot_digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
        child_method_id: delegationIdentity,
        child_method_version: delegationIdentity,
      })
      .strict(),
  })
  .strict()
export type ResourceAuthorityRef = z.infer<typeof resourceAuthorityRefSchema>
export type DelegationOption = z.infer<typeof delegationOptionSchema>
const delegations = z.record(z.string(), resourceAuthorityRefSchema).default({})
export const selectionPutSchema = z
  .object({
    programs: chosenPrograms,
    revision: z.number().int().min(0),
    tool_proofs: z.record(z.string(), operationDigest).default({}),
    skill_revisions: z.record(z.uuid(), z.int().positive()).default({}),
    formal_methods: formalMethodSelectionsSchema.default([]),
    purpose: z.string().max(1000).default(''),
  })
  .strict()
  .refine(
    (v) => Object.keys(v.tool_proofs).length <= 50 && Object.keys(v.skill_revisions).length <= 100,
  )
export const selectionSchema = z
  .object({
    programs: reviewedPrograms,
    session_id: z.uuid(),
    formal_methods: formalMethodSelectionsSchema.default([]),
    delegations,
    method: z
      .object({
        task_id: z.uuid(),
        profile_id: z.string(),
        step_id: z.string().nullable(),
        declared_tools: z.array(z.string()),
        managed_bindings_supported: z.boolean(),
        context: z.string().nullable().optional(),
        requirements: methodRequirementsSchema.nullable().optional(),
        access_requirements: z.array(accessRequirementSchema),
        permission_status: z.enum(['not_required', 'unconfirmed', 'active', 'revoked', 'expired']),
        delegation_options: z.array(delegationOptionSchema).default([]),
      })
      .strict()
      .nullable(),
    revision: z.number().int(),
    tools: z.array(z.string()),
    skills: z.array(z.string()),
    skill_mode: z.enum(['auto', 'explicit']),
    skill_revisions: z.record(z.uuid(), z.int().positive()),
    purpose: z.string(),
    editable: z.boolean(),
    prepared_revision: z.int().nonnegative().nullable(),
    preparation: z.string(),
    turn: z
      .strictObject({
        turn_id: z.string().min(1),
        load: z
          .strictObject({
            candidates: z.int().nonnegative(),
            declarations: z.int().nonnegative(),
            declaration_bytes: z.int().nonnegative(),
            search_only: z.boolean(),
            searches: z.int().nonnegative(),
          })
          .nullable(),
        operations: z.array(
          z.strictObject({
            connection_id: z.uuid(),
            revision: z.int().positive(),
            name: z.string().min(1),
            state: z.enum(['available', 'closed', 'blocked', 'missing', 'unverified']),
            records: z.int().nonnegative().nullable(),
            latest: z.uuid().nullable(),
          }),
        ),
      })
      .nullable(),
    issues: z.array(z.object({ ref: z.string(), code: z.string() }).strict()),
    tool_limit: z.int().positive(),
    script_skills: z.array(z.uuid()),
    operation_accounts: z.array(
      z.strictObject({
        connection_id: z.uuid(),
        revision: z.int().positive(),
        connection_name: z.string(),
        account_label: z.string(),
        url: z.string(),
        paired: pairedTarget.nullable(),
        listing: listingStatus.nullable(),
        tools: z.array(
          tool.extend({
            key: z.string(),
            selection_proof: operationDigest.nullable(),
            ...operationReview.shape,
          }),
        ),
      }),
    ),
    available_skills: z.array(assetSchema),
  })
  .strict()
export type Selection = z.infer<typeof selectionSchema>
export const approvalResources = z.array(
  z
    .object({
      resource_kind: z.string(),
      resource_role: z.string(),
      values: z.array(z.string()),
    })
    .strict(),
)
export const connectorApproval = z
  .object({
    browser: browserScope.nullish(),
    local: localScope.nullish(),
    effect: z.enum(['read', 'write', 'send']),
    paired: pairedTarget.nullish(),
    verified_zero_cost: z.boolean(),
    operation: z.string(),
    destination: z.string(),
    resources: approvalResources,
    arguments_digest: z.string(),
    attachments: z.array(
      z.object({ name: z.string(), size: z.number().int(), sha256: z.string() }).strict(),
    ),
    read_until: z.string().nullable(),
    origin: z.uuid().nullable(),
    granted: z.boolean(),
    revoked: z.boolean(),
  })
  .strict()
const callDetail = z.object({
  approval: connectorApproval.nullish(),
  source_asset_id: z.uuid().nullable().optional(),
  connection_id: z.uuid().nullable(),
  revision: z.number(),
  connection_name: z.string(),
  account_label: z.string(),
  purpose: z.string(),
  tool,
  arguments: z.record(z.string(), z.unknown()),
  approval_token: z.string(),
  result: z.unknown().optional(),
})
const viewOrigin = z
  .strictObject({
    entry_changed: z.boolean(),
    call_id: z.uuid(),
    result_label: z.string().min(1).max(120),
    verified_at: z.iso.datetime({ offset: true }),
    valid_until: z.iso.datetime({ offset: true }),
  })
  .refine((v) => Date.parse(v.verified_at) < Date.parse(v.valid_until))
const modelCallDetail = callDetail
  .extend({
    view_origin: viewOrigin.optional(),
    selection_revision: z.number(),
    runtime: z.string(),
    method: z.record(z.string(), z.string()).nullable().optional(),
    execution_kind: z.literal('skill_script').nullable().optional(),
  })
  .strict()
const hostCallDetail = callDetail
  .extend({
    execution_kind: z.enum(['formal_mcp', 'formal_a2a']),
    source_asset_id: z.uuid(),
    connection_id: z.uuid(),
  })
  .strict()
const formalFunctionCallDetail = callDetail
  .extend({
    execution_kind: z.literal('formal_function'),
    material_sha256: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
    source_asset_id: z.null(),
    connection_id: z.null(),
    registered_source: z
      .object({
        kind: z.literal('service_function'),
        source: z.string(),
        version: z.string(),
        entry: z.string(),
        digest: z.string(),
        asset_id: z.null().optional(),
        asset_revision: z.null().optional(),
        delivery_terms: z.null().optional(),
        license_basis: z.string(),
      })
      .strict(),
  })
  .strict()
const formalScriptCallDetail = callDetail
  .extend({
    execution_kind: z.literal('formal_script'),
    source_asset_id: z.uuid(),
    connection_id: z.null(),
    script_quote: z
      .object({
        environment: z.string(),
        revision: z.number().int().positive(),
        currency: z.literal('CNY'),
        payment: z.enum(['budget', 'simulation', 'recorded']),
        per_container_second: z.string(),
        maximum: z.string(),
        maximum_seconds: z.number().int().positive(),
        tariff_digest: z.string(),
        evidence_reference: z.string(),
        evidence_digest: z.string(),
      })
      .strict(),
  })
  .strict()
const directSource = formalFunctionCallDetail.shape.registered_source.extend({
  kind: z.enum(['registered_script', 'registered_instruction']),
})
const directScriptCallDetail = formalScriptCallDetail.extend({
  program_files: z.array(programFile).min(1).max(7).optional(),
  source_asset_id: z.null(),
  registered_source: directSource.extend({ kind: z.literal('registered_script') }),
})
const instructionCallDetail = callDetail
  .extend({
    execution_kind: z.literal('formal_instruction'),
    source_asset_id: z.uuid(),
    connection_id: z.null(),
    instruction_quote: z
      .object({
        provider: z.string(),
        model: z.string(),
        destination: z.string(),
        maximum: z.string(),
        currency: z.string(),
      })
      .strict(),
  })
  .strict()
const directInstructionCallDetail = instructionCallDetail.extend({
  source_asset_id: z.null(),
  registered_source: directSource.extend({ kind: z.literal('registered_instruction') }),
})
const registryScriptCallDetail = z
  .strictObject({
    entry_key: entryKey.optional(),
    review: z
      .strictObject({
        destination: z.string().min(1),
        turn_id: z.string().min(1),
        skill: z
          .strictObject({
            skill_id: z.uuid(),
            read_id: z.uuid(),
            use: operationDigest,
            digest: operationDigest,
            name: z.string(),
            version: z.string(),
            entry: z.string(),
            purpose: programNeed.shape.purpose,
            trigger: programNeed.shape.trigger,
          })
          .optional(),
        arguments: z.record(z.string(), z.unknown()),
        approval_token: z.string(),
      })
      .optional(),
    result: z.unknown().optional(),
    connection_id: z.null(),
    script_quote: formalScriptCallDetail.shape.script_quote,
    execution_kind: z.literal('registry_script'),
    source_asset_id: z.null(),
    source: registeredProgram,
    approval_digest: z.string(),
  })
  .refine(({ source, entry_key }) => {
    const contract = source.program_contract
    return contract?.alternatives
      ? programEntries(contract).some((row) => launchKey(row) === entry_key)
      : entry_key === undefined
  })
const modelProbeCallDetail = callDetail
  .extend({
    execution_kind: z.literal('formal_probe'),
    source_asset_id: z.uuid(),
    connection_id: z.uuid(),
    selection_revision: z.number().int(),
    runtime: z.string(),
  })
  .strict()
const registeredFunctionProbeDetail = formalFunctionCallDetail.extend({
  execution_kind: z.literal('formal_probe'),
  selection_revision: z.number().int(),
  runtime: z.string(),
})
const formalModelCallDetail = callDetail
  .extend({
    execution_kind: z.literal('formal_method_model'),
    source_asset_id: z.uuid(),
    connection_id: z.uuid(),
    selection_revision: z.number().int(),
    runtime: z.string(),
    reference: formalMethodReferenceSchema,
    method_title: z.string(),
  })
  .strict()
export const capabilityCallStatusSchema = z.enum([
  'awaiting_approval',
  'pending_dispatch',
  'not_dispatched',
  'dispatching',
  'succeeded',
  'failed',
  'declined',
  'unknown',
  'expired',
])
const businessChoice = z.enum(['accept', 'accept_read_scope', 'decline'])
const businessDecision = z
  .object({
    method_basis: z
      .object({
        path: z.array(z.string()),
        method_scope: z.enum(['envelope', 'per_action']),
        revision: z.number().int().positive(),
        version: z.number().int().positive(),
        approved: z.boolean().nullable(),
        decline_impact: z.literal('end_execution'),
      })
      .strict()
      .nullish(),
    reason: z
      .enum([
        'per_action',
        'deferred',
        'platform',
        'unresolved',
        'out_of_scope',
        'revoked',
        'unverified',
      ])
      .nullish(),
    status: z.enum(['pending', 'consumed', 'expired', 'cancelled']),
    answer_id: z.uuid().nullable(),
    target_state_version: z.number().int().nonnegative().nullable(),
    expires_at: z.iso.datetime({ offset: true }).nullable(),
    options: z.array(businessChoice),
    choice: businessChoice.nullable(),
    decided_at: z.iso.datetime({ offset: true }).nullable(),
  })
  .strict()

export const callSchema = z
  .object({
    browser_steps: z.array(browserStep).nullish(),
    local_progress: localProgress.nullish(),
    id: z.uuid(),
    owner_actor_id: z.uuid(),
    session_id: z.uuid(),
    source_asset_id: z.uuid().nullable().optional(),
    connection_id: z.uuid().nullable(),
    interaction_id: z.uuid().nullable(),
    digest: z.string(),
    status: capabilityCallStatusSchema,
    business_decision: businessDecision.nullish(),
    script_funding: z
      .enum([
        'pending',
        'held',
        'uncertain',
        'unknown',
        'not_started',
        'settle',
        'spent',
        'released',
        'check_original',
        'sim_funds_short',
        'sim_daily_limit',
        'sim_monthly_limit',
        'sim_price',
        'sim_funds_discrepancy',
        'sim_missing_usage',
      ])
      .nullish(),
    created_at: z.string(),
    updated_at: z.string(),
    receipt_retry_at: z.iso.datetime({ offset: true }).nullish(),
    receipt_problem: z.string().nullish(),
    queue_control: z.enum(['cancel_wait', 'task']).nullish(),
    detail: z.union([
      modelCallDetail,
      hostCallDetail,
      formalScriptCallDetail,
      directScriptCallDetail,
      instructionCallDetail,
      directInstructionCallDetail,
      formalFunctionCallDetail,
      registryScriptCallDetail,
      modelProbeCallDetail,
      registeredFunctionProbeDetail,
      formalModelCallDetail,
    ]),
  })
  .strict()
export type CapabilityCall = z.infer<typeof callSchema>
export type LinkCommand = 'pause' | 'resume' | 'stop' | 'inspect'
export const controlLocal = (call: CapabilityCall, command: LinkCommand, csrfToken: string) => {
  if (!call.local_progress) throw new Error('Missing Link action')
  const { generation, control_revision } = call.local_progress
  return sendJson(callSchema, '/api/workbench/capability-calls/' + call.id + '/link', {
    csrfToken,
    body: { command, generation, control_revision },
  })
}
export const stopAction = (callId: string, csrfToken: string) =>
  sendJson(callSchema, `/api/workbench/capability-calls/${callId}/cancel`, { csrfToken, body: {} })
export const scriptResultSchema = z.object({
  exit_code: z.number().nullable(),
  stdout: z.string(),
  stderr: z.string(),
  timed_out: z.boolean(),
  capture: capture.optional(),
  artifacts: z.array(z.object({ path: z.string(), sha256: z.string(), download_url: z.string() })),
  artifact_error: z.string().nullable().optional(),
})
const base = '/api/workbench'
export type DependencyOption = z.infer<typeof installationSchema>['requirements'][number]
export type InstallationPin = { id: string; revision: number }
export async function openInstallation(
  kind: 'connection' | 'skill',
  pin?: InstallationPin,
  search?: Record<string, string>,
) {
  const params = pin
    ? '?' + new URLSearchParams({ asset_id: pin.id, revision: String(pin.revision) })
    : search
      ? '?' + new URLSearchParams(search)
      : ''
  const view = await getJson(
    installationSchema,
    `${base}/method-skill-center/installations/${kind}${params}`,
  )
  if (
    pin
      ? view.asset?.id !== pin.id ||
        view.asset.revision !== pin.revision ||
        view.asset.kind !== kind ||
        Object.values(view.units).some(
          (u) =>
            u.revision !== pin.revision ||
            (kind === 'skill'
              ? u.entry !== 'skill'
              : !view.asset?.detail.tools?.some((t) => t.name === u.entry)),
        ) ||
        view.asset.detail.oauth?.protocol === 'a2a'
      : view.asset !== null || Object.keys(view.units).length > 0
  )
    throw new Error('Unexpected installation')
  return view
}
export const installedInstructions = (id: string) =>
  getJson(z.string(), `${base}/method-skill-center/skills/${encodeURIComponent(id)}/instructions`)
export async function getPublicOperations(service: ConnectionService, q: string, offset: number) {
  const listing = service.public_listing
  if (listing?.status !== 'complete') throw new Error('Public listing unavailable')
  const params = new URLSearchParams({
    revision: String(service.revision),
    basis: listing.digest,
    q,
    offset: String(offset),
  })
  const page = await getJson(
    publicOperationsSchema,
    base + '/method-skill-center/services/' + service.service_id + '/operations?' + params,
  )
  if (
    page.service_id !== service.service_id ||
    page.revision !== service.revision ||
    page.listing.digest !== listing.digest ||
    page.listing.count !== listing.count ||
    page.offset !== offset ||
    page.total > listing.count
  )
    throw new Error('Public listing changed')
  return page
}
export type ConnectionService = z.infer<typeof installationSchema>['services'][number]
export async function authorizeConnection(
  operation_id: string,
  basis_digest: string,
  service: { service_id: string; service_revision: number },
  name: string,
  locale: string,
  csrfToken: string,
  handoff: string | null,
  asset?: Asset,
) {
  const response = await sendJson(
    z.object({ authorization_url: z.url({ protocol: /^https$/ }) }).strict(),
    `${base}/method-skill-center/authorizations`,
    {
      csrfToken,
      body: {
        ...service,
        operation_id,
        basis_digest,
        name,
        locale,
        ...(handoff && { handoff_id: handoff }),
        ...(asset && { connection_id: asset.id, revision: asset.revision }),
      },
    },
  )
  window.location.assign(response.authorization_url)
}

export const createConnection = (
  body: {
    operation_id: string
    name: string
    service_id: string
    service_revision: number
    target?: PairedTarget | { location: 'cloud_browser' }
    account_label?: string
    auth: 'bearer' | 'none'
    token?: string
  },
  csrfToken: string,
  handoff?: string | null,
) =>
  sendJson(assetSchema, withHandoff(`${base}/method-skill-center/connections`, handoff), {
    csrfToken,
    body,
  })
const refreshRecords = (id: string) =>
  base + '/method-skill-center/connections/' + encodeURIComponent(id) + '/refreshes'
export async function refreshHistory(id: string, before?: string) {
  const page = await getJson(
    z.strictObject({ items: z.array(refreshReceipt), before: z.uuid().nullable() }),
    refreshRecords(id) + (before ? '?before=' + encodeURIComponent(before) : ''),
  )
  if (page.items.some((r) => r.connection_id !== id))
    throw new Error('Unexpected connection history')
  return page
}
export function receiveRefresh(receipt: RefreshReceipt, csrfToken: string) {
  return sendJson(
    z.strictObject({}),
    refreshRecords(receipt.connection_id) + '/' + receipt.discovery_id + '/seen',
    { csrfToken },
  )
}

export async function checkOperations(
  id: string,
  operation: string,
  request?: { revision: number; csrfToken: string },
) {
  const path = base + '/method-skill-center/connections/' + encodeURIComponent(id) + '/refresh'
  const receipt = await (request
    ? sendJson(refreshReceipt, path, {
        csrfToken: request.csrfToken,
        body: { operation_id: operation, revision: request.revision },
      })
    : getJson(refreshReceipt, path + '/' + encodeURIComponent(operation)))
  if (receipt.connection_id !== id || (request && receipt.revision !== request.revision))
    throw new Error('Unexpected refresh receipt')
  return receipt
}

export async function readSkillUpload(file: File): Promise<SkillSource> {
  const zip = file.name.toLowerCase().endsWith('.zip')
  if (
    (!zip && !file.name.toLowerCase().endsWith('.md')) ||
    file.size > (zip ? 2 * 1024 * 1024 : 65536)
  )
    throw new Error('invalid_skill_file')
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (!zip)
    return {
      kind: 'markdown',
      content: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes),
    }
  let binary = ''
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return { kind: 'zip', archive_base64: btoa(binary) }
}
export const selection = (id: string) =>
  getJson(selectionSchema, `${base}/sessions/${encodeURIComponent(id)}/capabilities`)
export const saveSelection = (
  id: string,
  body: z.input<typeof selectionPutSchema>,
  csrfToken: string,
) =>
  sendJson(selectionSchema, `${base}/sessions/${encodeURIComponent(id)}/capabilities`, {
    csrfToken,
    method: 'PUT',
    body: selectionPutSchema.parse(body),
  })
export const calls = (id: string, callId?: string) =>
  getJson(
    z.object({ calls: z.array(callSchema) }).strict(),
    `${base}/sessions/${encodeURIComponent(id)}/capability-calls${callId ? `?call_id=${encodeURIComponent(callId)}` : ''}`,
  )
export const decide = (
  call: CapabilityCall,
  decision: 'accept' | 'decline',
  csrfToken: string,
  rememberRead = false,
) => {
  const token =
    call.detail.execution_kind === 'registry_script'
      ? call.detail.review?.approval_token
      : call.detail.approval_token
  if (!token) throw new Error('Check the original decision')
  return sendJson(callSchema, `${base}/capability-calls/${call.id}/decision`, {
    csrfToken,
    body: {
      decision,
      token,
      subject_digest: call.digest,
      answer_id: crypto.randomUUID(),
      interaction_id: call.interaction_id,
      target_state_version: call.business_decision?.target_state_version ?? undefined,
      ...(rememberRead && { remember_read: true }),
    },
  })
}

const materialRead = z.object({
  task_id: z.uuid(),
  purpose: z.string().min(1),
  material_id: z.uuid(),
  version_no: z.number().int().positive(),
  path: z
    .array(
      z.object({
        call_id: z.uuid(),
        method_id: z.uuid(),
        version: z.number().int().positive().nullable(),
        definition_digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
      }),
    )
    .min(1)
    .max(16),
})
const materialDigest = z.string().regex(/^[a-f0-9]{64}$/)
const materialReceipt = z.object({
  grant_id: z.uuid(),
  revision: z.number().int().positive(),
  method_call_id: z.uuid(),
  sha256: materialDigest,
  read: materialRead,
  state: z.enum(['active', 'expired', 'revoked']),
  expires_at: z.iso.datetime({ offset: true }),
  revoked_at: z.iso.datetime({ offset: true }).nullable(),
  withdrawal_id: z.uuid().nullable(),
  preview_id: z.uuid(),
  released: z.number().int().nonnegative(),
  in_flight: z.number().int().nonnegative(),
})
const materialPreview = z.object({
  expires_at: z.iso.datetime({ offset: true }),
  subject_digest: z.string(),
  material_sha256: materialDigest,
  read: materialRead,
  receipt: materialReceipt.nullable(),
})
type MaterialPreview = z.infer<typeof materialPreview>
type MaterialReceipt = z.infer<typeof materialReceipt>

const materialPath = (call: CapabilityCall) =>
  `${base}/capability-calls/${encodeURIComponent(call.id)}/knowbase-read`

function checkReceipt(pending: MaterialPreview, receipt: MaterialReceipt) {
  if (
    receipt.sha256 !== pending.material_sha256 ||
    receipt.method_call_id !== pending.read.path.at(-1)?.call_id ||
    JSON.stringify(receipt.read) !== JSON.stringify(pending.read) ||
    Date.parse(receipt.expires_at) > Date.parse(pending.expires_at) ||
    (receipt.state === 'revoked') !== (receipt.revoked_at !== null)
  )
    throw new Error('Material receipt changed')
  return receipt
}

export async function previewMaterialRead(call: CapabilityCall) {
  const pending = await getJson(materialPreview, materialPath(call))
  const { detail } = call
  if (
    detail.execution_kind !== 'formal_function' ||
    pending.subject_digest !== call.digest ||
    pending.material_sha256 !== detail.material_sha256 ||
    pending.read.material_id !== detail.arguments.material_id ||
    pending.read.version_no !== detail.arguments.version_no ||
    pending.read.purpose !== detail.purpose
  )
    throw new Error('Material approval changed')
  if (pending.receipt) checkReceipt(pending, pending.receipt)
  return pending
}

export async function consentMaterialRead(
  call: CapabilityCall,
  pending: MaterialPreview,
  csrfToken: string,
) {
  const result = await sendJson(materialReceipt, materialPath(call), {
    csrfToken,
    body: {
      expires_at: pending.expires_at,
      subject_digest: pending.subject_digest,
      sha256: pending.material_sha256,
    },
  })
  return checkReceipt(pending, result)
}

export async function withdrawMaterialRead(
  receipt: MaterialReceipt,
  operation_id: string,
  csrfToken: string,
) {
  const result = await sendJson(
    materialReceipt,
    `${base}/knowbase-method-reads/${receipt.grant_id}/${receipt.method_call_id}/withdraw`,
    {
      csrfToken,
      body: { operation_id, preview_id: receipt.preview_id, revision: receipt.revision },
    },
  )
  if (
    result.withdrawal_id !== operation_id ||
    result.preview_id !== receipt.preview_id ||
    result.state !== 'revoked' ||
    result.grant_id !== receipt.grant_id ||
    result.method_call_id !== receipt.method_call_id
  )
    throw new Error('Withdrawal receipt changed')
  return result
}

export const renewConnection = (
  operation_id: string,
  id: string,
  revision: number,
  token: string,
  csrfToken: string,
  handoff?: string | null,
) =>
  sendJson(
    assetSchema,
    withHandoff(
      `${base}/method-skill-center/connections/${encodeURIComponent(id)}/credential`,
      handoff,
    ),
    {
      csrfToken,
      body: { operation_id, revision, token },
    },
  )

const previewSchema = z.strictObject({
  preview_id: z.uuidv4(),
  kind: z.enum(['repository', 'written', 'markdown', 'zip', 'platform']),
  repository: z.string().nullable(),
  commit: z.string().nullable(),
  expires_at: z.iso.datetime({ offset: true }),
  count: z.int().nonnegative(),
  total: z.int().nonnegative(),
  program_options: z.array(programOption).optional(),
  candidates: z.array(
    z.strictObject({
      path: z.string(),
      name: z.string().nullable(),
      version: z.string().nullable(),
      description: z.string().nullable(),
      instructions: z.string(),
      digest: z.string().regex(/^[0-9a-f]{64}$/),
      files: z.array(skillFile),
      scripts: z.array(z.string()),
      nested: z.array(z.string()),
      comparison: z.strictObject({ current: edition, switch: switchSchema }).nullish(),
      requirements: z.array(skillOperation),
      program_requirements: z.array(programNeed).optional(),
      program_status: z.array(programMatch).optional(),
    }),
  ),
})

export type SkillPage = z.infer<typeof previewSchema>
export type SkillSource =
  | ({ kind: 'platform' } & z.infer<typeof platformPin>)
  | { kind: 'repository'; url: string }
  | { kind: 'markdown' | 'written'; content: string }
  | { kind: 'zip'; archive_base64: string }
export const skillImportResult = assetSchema
  .extend({
    kind: z.literal('skill'),
    operation_id: z.uuid(),
    classification: resourceAssignment.nullable(),
  })
  .refine(
    (r) =>
      !r.classification ||
      (r.classification.operation === r.operation_id && r.classification.revision === 1),
  )
export type SkillImportResult = z.infer<typeof skillImportResult>
export type SkillConfirmation = {
  classification?: {
    classification_revision: number
    service_industries: string[]
    specialties: string[]
  }
  switch?: z.infer<typeof switchSchema>
  kind: SkillPage['kind']
  path: string
  digest: string
  name?: string
  description?: string
  version?: string
  tool_requirements: ToolRequirement[]
  program_requirements?: ProgramNeed[]
  adoptions?: ({ operation_id: string; proof: string; index: number } & (
    | { requirement: number }
    | { program: number }
  ))[]
}
export const skillImports = base + '/method-skill-center/skill-imports'
export const importPath = (id: string) => skillImports + '/' + encodeURIComponent(id)
export const previewSkill = (
  preview_id: string,
  source: SkillSource,
  csrfToken: string,
  update?: SkillHistory['pin'],
) =>
  sendJson(
    previewSchema.refine((p) => p.preview_id === preview_id && p.kind === source.kind),
    skillImports,
    { csrfToken, body: { preview_id, source, update } },
  )
export const skillPage = (id: string, search: string, offset: number) =>
  getJson(
    previewSchema.refine((p) => p.preview_id === id),
    importPath(id) + '?' + new URLSearchParams({ search, offset: String(offset) }),
  )
export const cancelPreview = (id: string, csrfToken: string) =>
  sendJson(z.strictObject({}), importPath(id), { csrfToken, method: 'DELETE' })
export const confirmSkill = (
  id: string,
  operation_id: string,
  body: SkillConfirmation,
  csrfToken: string,
  handoff: string | null,
) =>
  sendJson(
    skillImportResult.refine(
      (r) =>
        r.operation_id === operation_id &&
        r.classification?.classification_revision === body.classification?.classification_revision,
    ),
    withHandoff(importPath(id) + '/confirm', handoff),
    {
      csrfToken,
      body: { ...body, operation_id },
    },
  )
export const skillImportReceipt = (operation: string) =>
  getJson(
    skillImportResult.refine((r) => r.operation_id === operation),
    skillImports + '/results/' + z.uuid().parse(operation),
  )
