import { z } from 'zod'
import { getJson, sendJson, seg } from './http'

export const category = z.enum(['progress', 'decision', 'receipt'])
const piece = z.enum(['status', 'receipt'])
const item = z
  .object({ issue_id: z.uuid(), category, claimed: z.boolean(), received_at: z.string() })
  .strict()
const approvalTime = z.string().datetime({ offset: true })
const approvalStatus = z.strictObject({
  kind: z.enum(['business', 'codex', 'unverified']),
  requested_at: approvalTime,
  decision: z.enum(['pending', 'approved', 'declined', 'expired', 'cancelled', 'unverified']),
  decided_at: approvalTime.nullable(),
  started_at: approvalTime.nullable(),
  sent_at: approvalTime.nullable(),
  result: z.enum([
    'unverified',
    'waiting',
    'unsent',
    'in_flight',
    'completed',
    'failed',
    'declined',
    'unknown',
  ]),
  received_at: approvalTime.nullable(),
  access: z.enum(['unverified', 'recorded', 'expired', 'changed', 'withdrawn', 'ended', 'paused']),
  withdrawn_at: approvalTime.nullable(),
})
export type ApprovalStatus = z.infer<typeof approvalStatus>

const executionSummary = z.strictObject({
  approvals: z.array(approvalStatus).min(1).optional(),
  file: z
    .strictObject({
      target: z.enum(['sandbox', 'attempt']),
      outcome: z.enum(['completed', 'failed', 'declined']),
      versions: z.enum(['created', 'deleted', 'changed', 'unverified']),
    })
    .optional(),
  selected: z
    .strictObject({
      number: z.number().int().positive(),
      opened_at: z.string().datetime({ offset: true }),
      member: z.enum(['original', 'separate']).nullable(),
      isolation: z.enum(['verified', 'unverified']).nullable(),
      comparison: z.enum(['different', 'same', 'unverified', 'model_changed']).nullable(),
      operation: z
        .enum([
          'awaiting_approval',
          'pending_dispatch',
          'not_dispatched',
          'dispatching',
          'succeeded',
          'failed',
          'declined',
          'cancelled',
          'expired',
          'unknown',
        ])
        .nullable(),
    })
    .nullish(),
  duty: z.enum([
    'program',
    'interactor',
    'planner',
    'executor',
    'reviewer',
    'synthesizer',
    'coordinator',
  ]),
  phase: z.enum(['blind', 'comparison', 'review', 'revision']).nullable(),
  definition_version: z
    .string()
    .max(24)
    .regex(/^[0-9]+(?:[.][0-9]+)*$/)
    .nullable(),
  role_version: z
    .string()
    .max(24)
    .regex(/^[0-9]+(?:[.][0-9]+)*$/)
    .nullable(),
  model: z.enum(['matched', 'different', 'conflict', 'unknown', 'not_required']),
  family: z.enum(['verified', 'unknown', 'not_required']),
  operations: z.enum(['reported', 'unknown']),
  debit: z.enum(['reported', 'unknown']),
})
export type ExecutionSummary = z.infer<typeof executionSummary>
const preview = z
  .object({
    execution: executionSummary.nullish(),
    snapshot: z.string().regex(/^[a-f0-9]{64}$/),
    status: z.string(),
    observed_at: z.string().nullable(),
    items: z.array(item),
  })
  .strict()
const list = z.object({ items: z.array(item), after: z.uuid().nullable() }).strict()
const fragment = z.record(z.string(), z.string())
const feedback = z
  .object({
    revision: z.number().int(),
    action: z.enum(['ask', 'answer', 'withdraw', 'finding', 'close', 'decline', 'cancel']),
    at: z.string(),
    evidence_id: z.uuid().nullable(),
    message: z.string().nullable(),
    next_step: z.string().nullable(),
    piece: piece.nullable(),
    fragment: fragment.nullable(),
    unavailable: z.boolean(),
    restricted: z.boolean(),
  })
  .strict()
const progress = z
  .object({
    issue_id: z.uuid(),
    revision: z.number().int(),
    closed: z.boolean(),
    available: z.boolean(),
    pending: z.uuid().nullable(),
    feedback: z.array(feedback),
    preview: fragment.nullable(),
    origin: z
      .object({
        session_id: z.uuid(),
        project_id: z.uuid().nullable(),
        kind: z.enum(['work', 'chat', 'expert']),
        request_id: z.uuid().nullable(),
        task_id: z.uuid().nullable(),
        task_revision: z.number().int().nullable(),
        commission_id: z.uuid().nullable(),
        step: z
          .strictObject({
            number: z.number().int().positive(),
            total: z.number().int().positive(),
            slot: z.string().min(1),
            attempt_id: z.uuid(),
            opened_at: z.string().datetime({ offset: true }),
          })
          .refine((step) => step.number <= step.total)
          .nullable(),
      })
      .nullable(),
  })
  .strict()
export type Status = z.infer<typeof progress>
export type ReportItem = z.infer<typeof item>
export type Category = z.infer<typeof category>
export type Source = {
  task?: string
  request?: string
  event?: string
  file?: { event: string; index: number }
}
const root = '/api/workbench/issues'
export const pathFor = ({ task, request, event, file }: Source) =>
  root +
  (task
    ? '?task_id=' + seg(task) + (event ? '&event_id=' + seg(event) : '')
    : '?request_id=' + seg(request ?? '')) +
  (file ? '&file_event_id=' + seg(file.event) + '&file_index=' + String(file.index) : '')
export const readPreview = (source: Source) => getJson(preview, pathFor(source))
export const myReports = (after: string | null) =>
  getJson(list, root + '/mine' + (after ? '?after=' + seg(after) : ''))
export const readIssue = (id: string) =>
  getJson(
    progress.refine((row) => row.issue_id === id),
    root + '/' + seg(id),
  )
export const recoverIssue = (op: string) => getJson(item, root + '/submissions/' + seg(op))
export const submitReport = (
  csrfToken: string,
  source: Source,
  body: {
    operation_id: string
    include_execution?: boolean
    snapshot: string
    category: Category
    explanation: string | null
  },
) => sendJson(item, pathFor(source), { csrfToken, body, signal: AbortSignal.timeout(12000) })
export function submitAnswer(
  csrfToken: string,
  row: Status,
  body: {
    operation_id: string
    message: string
    unavailable: boolean
    piece: 'status' | 'receipt' | null
  },
) {
  return sendJson(
    z
      .object({ operation_id: z.literal(body.operation_id), revision: z.literal(row.revision + 1) })
      .strict(),
    root + '/' + seg(row.issue_id) + '/answers',
    {
      csrfToken,
      body: { ...body, evidence_id: row.pending, revision: row.revision },
      signal: AbortSignal.timeout(12000),
    },
  )
}
