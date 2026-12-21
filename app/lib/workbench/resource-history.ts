import { z } from 'zod'
import { billingReceiptSchema } from '@/contracts/workbench-v2'
import { draftTarget } from '@/lib/program-editor/trials'
import { connectorApproval } from './capabilities'
import { getJson, sendJson, seg } from './http'
import { formalMethodReferenceSchema } from './formal-method-reference'

const root = '/api/workbench/method-skill-center/usage'
const time = z.iso.datetime({ offset: true })
const id = z.uuid()
const str = z.string().nullable()
const count = z.number().int().nonnegative()
export const resources = ['mcp', 'skill', 'program'] as const
export const statuses = [
  'pending',
  'running',
  'succeeded',
  'failed',
  'blocked',
  'cancelled',
  'unknown',
  'read',
  'used',
] as const
export const modes = ['direct', 'codex'] as const
export const scenes = ['work', 'chat', 'expert', 'trial'] as const
export const visibility = ['shown', 'hidden', 'all'] as const

export type UsageFilters = {
  term?: string
  resource?: (typeof resources)[number]
  mode?: (typeof modes)[number]
  scene?: (typeof scenes)[number]
  status?: (typeof statuses)[number]
  asset_id?: string
  version?: string
  account?: string
  method_id?: string
  step?: string
  purpose?: string
  task_id?: string
  record_id?: string
  skill_read_id?: string
  approval_id?: string
  decision_id?: string
  since?: string
  until?: string
  visibility?: (typeof visibility)[number]
  group?: 'task' | 'time'
  as_of?: string
  cursor?: string
}

const item = z.strictObject({
  record_id: id,
  session_id: id,
  task_id: id.nullable(),
  attempt_id: id.nullable(),
  at: time,
  scene: z.enum(scenes),
  resource: z.enum(resources),
  mode: z.enum(modes),
  status: z.enum(statuses),
  name: str,
  action: z.string(),
  account: str,
  asset_id: id.nullable(),
  version: str,
  method_id: str,
  step: str,
  amount: str,
  currency: str,
  fee: z.enum(['confirmed', 'task', 'unconfirmed']),
  hidden: z.boolean(),
  revision: count,
  group_size: count,
})
const page = z.strictObject({
  items: z.array(item),
  cursor: str,
  as_of: time,
  total: count,
  groups: count,
  matched: count,
  visible: count,
})
export const detail = item
  .extend({
    trial_id: id.optional(),
    draft: draftTarget.optional(),
    project_id: id.nullable(),
    environment_id: id.nullable(),
    control: str,
    role: str,
    turn_id: str,
    model: str,
    duration_ms: count.nullable(),
    purpose: str,
    effect: str,
    evidence: str,
    reference: formalMethodReferenceSchema.nullable(),
    approval_id: id.nullable(),
    decision_id: id.nullable(),
    approval: connectorApproval.nullable(),
    read_withdrawn: z.boolean(),
    skill_read_id: id.nullable(),
    authorization_id: id.nullable(),
    authorization_revision: count.nullable(),
    authority: z.enum(['read', 'method', 'selection', 'version', 'draft', 'platform', 'unknown']),
    decision: z.enum([
      'early',
      'reused',
      'declined',
      'cancelled',
      'expired',
      'pending',
      'answered',
      'submission',
      'unknown',
      'none',
    ]),
    current: z.enum([
      'reauth_required',
      'withdrawn',
      'changed',
      'ended',
      'expired',
      'recorded',
      'unknown',
    ]),
    native: z.enum(['not_applicable', 'allowed_once', 'unknown']),
    native_permission_id: id.nullable(),
    cost_receipts: z.array(id),
    billing_receipts: z.array(billingReceiptSchema),
    billing_pending: z.boolean(),
    pending_script_currency: z.enum(['CNY', 'USD']).nullable(),
    provider_fee: z.enum(['no_increment', 'unverified']).nullable(),
    input_count: count.nullable(),
    output_count: count.nullable(),
    delivery: z.enum(['stopped', 'queued', 'waiting']).nullable(),
    cancel_pending: z.boolean(),
    reason: str,
  })
  .refine((row) => {
    if (row.provider_fee !== null) {
      if (row.resource !== 'mcp') return false
      if (row.approval && row.approval.verified_zero_cost !== (row.provider_fee === 'no_increment'))
        return false
    }
    const receipts = row.billing_receipts
    if (
      row.pending_script_currency &&
      (row.resource !== 'program' ||
        !row.billing_pending ||
        !row.task_id ||
        !row.attempt_id ||
        !row.cost_receipts.length ||
        !['succeeded', 'failed', 'unknown', 'cancelled'].includes(row.status) ||
        row.fee !== 'unconfirmed' ||
        row.amount !== null ||
        row.currency !== null)
    )
      return false
    if (!receipts.length) return row.billing_pending
    if (new Set(receipts.map((r) => r.reference)).size !== receipts.length) return false
    return receipts.every((r) => {
      if (r.kind === 'script')
        return (
          r.reference === row.record_id && row.fee === 'confirmed' && r.currency === row.currency
        )
      return !!row.turn_id && (r.kind !== 'instruction' || r.reference === row.attempt_id)
    })
  })
const preference = z.strictObject({ operation_id: id, revision: count, hidden: z.boolean() })
const receipt = preference.extend({ record_id: id, decided_at: time })

export type UsageRecord = z.infer<typeof item>
export type UsageDetail = z.infer<typeof detail>
export type UsagePage = z.infer<typeof page>
export const usageKey = (owner: string) => ['workbench', 'resource-history', owner] as const
export const usagePage = (filters: UsageFilters, csrfToken: string) =>
  sendJson(page, root + '/search', { body: filters, csrfToken })
export const usageDetail = (record: string) =>
  getJson(
    detail.refine((d) => d.record_id === record),
    root + '/' + seg(record),
  )
export const changeVisibility = (
  record: string,
  body: z.infer<typeof preference>,
  csrfToken: string,
) =>
  sendJson(
    receipt.refine(
      (d) =>
        d.record_id === record &&
        d.operation_id === body.operation_id &&
        d.hidden === body.hidden &&
        d.revision === body.revision + 1,
    ),
    root + '/' + seg(record) + '/visibility',
    { body: preference.parse(body), csrfToken },
  )
