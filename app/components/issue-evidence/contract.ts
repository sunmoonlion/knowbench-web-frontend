import { z } from 'zod'

export const scriptUsage = z
  .strictObject({
    stop_requested: z.boolean(),
    container: z.enum(['pending', 'ended', 'not_started']),
    seconds: z
      .string()
      .regex(/^(?:0|[1-9][0-9]?)(?:\.[0-9]{1,6})?$/)
      .nullable(),
  })
  .refine((row) =>
    row.container === 'pending'
      ? row.seconds === null
      : row.container === 'not_started'
        ? row.seconds === '0'
        : row.seconds !== null,
  )

export type ScriptUsage = z.infer<typeof scriptUsage>

export const reportedProgram = z
  .strictObject({
    call_id: z.uuid(),
    version: z.number().int().positive().max(2147483647),
    origin: z.enum(['direct', 'method']),
    entry: z.enum(['script_file', 'cli', 'function']),
    usage: scriptUsage.optional(),
    result: z.enum(['not_sent', 'unverified', 'succeeded', 'failed']),
    python: z
      .string()
      .regex(/^3\.(?:1[0-9]|[0-9])\.(?:0|[1-9][0-9]*)$/)
      .nullable(),
  })
  .refine(
    (row) => (row.python !== null) === (row.result === 'succeeded' || row.result === 'failed'),
  )
export type ReportedProgram = z.infer<typeof reportedProgram>

const approvalTime = z.string().datetime({ offset: true })
export const approvalStatus = z.strictObject({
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

export const executionSummary = z.strictObject({
  program: reportedProgram.optional(),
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
