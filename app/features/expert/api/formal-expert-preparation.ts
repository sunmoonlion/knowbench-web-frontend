import { z } from 'zod'
import { getJson, seg, sendJson } from '@/lib/workbench/http'

const material = z.object({
  material_id: z.uuid(),
  version_no: z.number().int(),
  sha256: z.string(),
})
const account = z.object({
  asset_id: z.uuid(),
  revision: z.number().int(),
  policies_digest: z.string(),
})
const digest = z.string().regex(/^sha256:[0-9a-f]{64}$/)
const accountChoices = z.object({
  account_options: z.record(
    digest,
    z.array(z.object({ pin: account, name: z.string(), account_label: z.string() })),
  ),
  account_issue: z
    .enum([
      'invalid_object_list',
      'candidate_unmatched',
      'collaboration',
      'unsupported_graph',
      'dependency_unavailable',
    ])
    .nullable(),
  account_rows: z.array(
    z.object({
      key: digest,
      path: z.array(z.string()),
      objects: z.record(z.string(), z.string()),
      mode: z.enum(['account', 'material', 'runtime']),
      title: z.string(),
      requirement: z.string(),
      purpose: z.string(),
      destination: z.string(),
      fields: z.array(z.string()),
      operations: z.array(z.string()),
    }),
  ),
})
const view = accountChoices.extend({
  account_inputs: z.boolean(),
  input_types: z.record(z.string(), z.string()),
  material_slots: z.array(z.string()),
  revision: z.number().int(),
  bindings: z.object({
    values: z.record(z.string(), z.json()),
    materials: z.record(z.string(), material),
    accounts: z.record(digest, account),
    budget: z.object({ currency: z.literal('CNY'), limit: z.string().nullable() }).nullable(),
  }),
  materials: z.array(material.extend({ name: z.string() })),
  material_names: z.record(z.string(), z.string()),
  invalid_materials: z.array(z.string()),
  invalid_accounts: z.array(z.string()),
})
export type Preparation = z.infer<typeof view>
const url = (task: string) => `/api/workbench/find-expert/${seg(task)}/preparation`
export const readPreparation = (task: string, library = false) =>
  getJson(view, url(task) + (library ? '?library=true' : ''))
export const checkAccounts = (
  task: string,
  csrfToken: string,
  body: {
    review_digest: string
    expected_revision: number
    values: Preparation['bindings']['values']
  },
) => sendJson(accountChoices, url(task) + '/accounts', { csrfToken, body })
export const savePreparation = (
  task: string,
  csrfToken: string,
  body: {
    review_digest: string
    expected_revision: number
    values: Preparation['bindings']['values']
    materials: Preparation['bindings']['materials']
    accounts: Preparation['bindings']['accounts']
    budget_limit: string | null
  },
) => sendJson(view, url(task), { method: 'PUT', csrfToken, body })

const methodRef = z.object({ method_id: z.uuid(), version: z.number().int(), digest: z.string() })
export type ExecutionScope = { scope_id: string; minutes?: number; until?: string }

const preview = z.object({
  resource_hours: z.int().positive(),
  business_approval_hours: z.number().int().positive().optional(),
  scope_hours: z.number().int().positive().optional(),
  review_budget: z
    .object({ max_reworks: z.number().int(), maximum_with_reworks: z.string().nullable() })
    .optional(),
  object_batch: z
    .object({
      maximum: z.number().int(),
      on_missing: z.enum(['stop', 'request_partial']),
      members: z.array(z.object({ step: z.string(), object_id: z.string() })),
    })
    .optional(),
  choices: z
    .array(
      z.object({ step: z.string(), input: z.string(), value: z.string(), reference: methodRef }),
    )
    .optional(),
  subexperts: z
    .array(
      z.object({
        path: z.array(z.string()),
        reference: methodRef,
        title: z.string(),
        outputs: z.array(z.string()),
      }),
    )
    .optional(),
  revision: z.number().int(),
  task_id: z.uuid(),
  preview_digest: z.string(),
  currency: z.literal('CNY'),
  dispatch_gap: z.string().nullable(),
  estimated_maximum: z.string().nullable(),
  issues: z.array(
    z.object({ code: z.string(), path: z.array(z.string()), slot: z.string().nullable() }),
  ),
  steps: z.array(
    z.object({
      resource_id: z.string().regex(/^sha256:[a-f0-9]{64}$/),
      path: z.array(z.string()),
      kind: z.string(),
      title: z.string(),
      account: z.string().nullable(),
      business_approval: z
        .object({
          action_id: z.string().regex(/^sha256:[0-9a-f]{64}$/),
          scope_id: z.string().regex(/^sha256:[0-9a-f]{64}$/),
          reason: z.enum(['eligible', 'unresolved', 'per_action', 'platform']),
          operation: z.string(),
          effect: z.string(),
        })
        .optional(),
      approval_arguments: z.record(z.string(), z.unknown()).optional(),
      permissions: z.array(
        z.object({
          operations: z.array(z.string()),
          destination: z.string(),
          fields: z.array(z.string()),
          purpose: z.string(),
        }),
      ),
      reference: methodRef,
      material: material.optional(),
      independent_review_of: z.string().optional(),
      human_role: z.literal('not_required'),
      ai_role: z.enum(['executor', 'reviewer', 'not_required']),
      review_phase: z.enum(['blind', 'comparison', 'revision']).optional(),
      from_outputs: z.record(
        z.string(),
        z.object({ step: z.array(z.string()), output: z.string() }),
      ),
      quote: z
        .object({
          maximum: z.string(),
          currency: z.literal('CNY'),
          per_container_second: z.string().optional(),
          maximum_seconds: z.number().int().positive().optional(),
          provider: z.string().optional(),
          model: z.string().optional(),
          family: z.string().optional(),
          credential_id: z.uuid().optional(),
          destination: z.string().optional(),
          fields: z.array(z.string()).optional(),
        })
        .nullable(),
    }),
  ),
})
export type ExecutionStep = z.infer<typeof preview>['steps'][number]
export const readExecutionPreview = (task: string, revision: number) =>
  getJson(preview, `/api/workbench/find-expert/${seg(task)}/execution-preview?revision=${revision}`)

export const submitExecution = (
  task: string,
  revision: number,
  preview_digest: string,
  csrfToken: string,
  approved_actions: string[],
  resources: ExecutionScope[],
) =>
  sendJson(z.object({ task_id: z.uuid() }), `/api/workbench/find-expert/${seg(task)}/execution`, {
    method: 'PUT',
    csrfToken,
    body: {
      revision,
      preview_digest,
      resources,
      ...(approved_actions.length ? { approved_actions } : {}),
    },
  })
