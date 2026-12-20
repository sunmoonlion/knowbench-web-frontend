import { z } from 'zod'
import { getJson, sendJson } from './http'
import { programTarget, type ProgramTarget } from './method-skill-center'

const root = '/api/workbench/method-skill-center/program-trials'
const fields = z.record(z.string(), z.unknown())
const amount = z.string().min(1)
const charge = {
  payment: z.enum(['budget', 'simulation']),
  currency: z.literal('CNY'),
  maximum: amount,
  environment: z.string(),
}
const offer = z.strictObject({
  ...charge,
  trial_id: z.uuid(),
  basis: z.string().regex(/^[a-f0-9]{64}$/),
  revision: z.number().int(),
  program_epoch: z.number().int().nonnegative(),
  maximum_seconds: z.number().int().positive(),
  per_container_second: amount,
})
const receipt = z
  .strictObject({
    ...charge,
    trial_id: z.uuid(),
    task_id: z.uuid(),
    attempt_id: z.uuid().nullable(),
    event_id: z.uuid().nullable(),
    created_at: z.iso.datetime({ offset: true }),
    source: programTarget,
    state: z.enum(['queued', 'running', 'stopping', 'stopped', 'succeeded', 'failed', 'unknown']),
    entry: z.enum(['function', 'cli', 'script_file']),
    arguments: fields,
    expected: fields.nullable(),
    actual: fields.nullable(),
    comparison: z.enum(['none', 'pending', 'matched', 'different', 'unavailable']),
    amount: amount.nullable(),
    seconds: amount.nullable(),
    exit_code: z.number().int().nullable(),
    failure: z.enum(['authority', 'execution', 'delivery', 'timeout', 'unconfirmed']).nullable(),
    can_stop: z.boolean(),
    has_older: z.boolean(),
  })
  .refine((row) =>
    row.state === 'succeeded'
      ? row.actual !== null &&
        row.amount !== null &&
        row.seconds !== null &&
        row.exit_code === 0 &&
        row.failure === null
      : row.actual === null && row.comparison !== 'matched' && row.comparison !== 'different',
  )
export type TrialReceipt = z.infer<typeof receipt>
export type TrialSample = ProgramTarget & {
  trial_id: string
  arguments: Record<string, unknown>
  expected: Record<string, unknown> | null
}
export type TrialCursor =
  | { trial_id: string; before?: never }
  | { before: string; trial_id?: never }
export type TrialReview = { sample: TrialSample; offer: z.infer<typeof offer> }

export function trialTarget({ source_id, version, digest }: ProgramTarget) {
  return { source_id, version, digest }
}
function query({ source_id, version, digest }: ProgramTarget, cursor?: TrialCursor) {
  const params = new URLSearchParams({ source_id, version: String(version), digest })
  if (cursor?.trial_id) params.set('trial_id', cursor.trial_id)
  if (cursor?.before) params.set('before', cursor.before)
  return params.toString()
}
function scoped(target: ProgramTarget, trial?: string) {
  return receipt.refine(
    (row) =>
      row.source.source_id === target.source_id &&
      row.source.version === target.version &&
      row.source.digest === target.digest &&
      (!trial || row.trial_id === trial),
  )
}
export async function reviewTrial(sample: TrialSample, csrfToken: string): Promise<TrialReview> {
  const result = await sendJson(
    offer.refine((row) => row.trial_id === sample.trial_id),
    root + '/review',
    { csrfToken, body: sample },
  )
  return { sample, offer: result }
}
export function approveTrial({ sample, offer }: TrialReview, csrfToken: string) {
  return sendJson(scoped(sample, sample.trial_id), root, {
    csrfToken,
    body: { ...sample, basis: offer.basis },
  })
}
export function readTrial(target: ProgramTarget, cursor?: TrialCursor) {
  const schema = scoped(target, cursor?.trial_id)
  return getJson(cursor?.trial_id ? schema : schema.nullable(), root + '?' + query(target, cursor))
}
export function stopTrial(row: TrialReceipt, csrfToken: string) {
  return sendJson(
    scoped(row.source, row.trial_id),
    root + '/' + row.trial_id + '/stop?' + query(row.source),
    { csrfToken, body: { attempt_id: row.attempt_id } },
  )
}
