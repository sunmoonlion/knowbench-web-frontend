import { z } from 'zod'
import { entryKey } from './launch'
import { originalPin, trialOriginal, type OriginalRef } from './originals'
import { programEnvironment, programTarget, registeredProgram } from './sources'

export const draftTarget = z.strictObject({
  draft_id: z.uuid(),
  revision: z.int().positive(),
  stamp: z.string().regex(/^[0-9a-f]{64}$/),
  digest: programTarget.shape.digest,
})
const candidate = draftTarget.extend({
  name: registeredProgram.shape.name,
  kind: registeredProgram.shape.kind,
  program_contract: registeredProgram.shape.program_contract.unwrap(),
  origin: programTarget.nullable(),
})
export const checked = z.strictObject({ source: candidate, baseline: z.boolean() })
export type DraftSource = z.infer<typeof candidate>
const subject = z.union([programTarget, draftTarget])
export type TrialTarget = z.infer<typeof subject>
const fields = z.record(z.string(), z.unknown())
const amount = z.string().min(1)
const charge = {
  payment: z.enum(['budget', 'simulation']),
  currency: z.literal('CNY'),
  maximum: amount,
}
export const offer = z.strictObject({
  entry_key: entryKey.optional(),
  environment: z.string(),
  originals: z.array(originalPin).min(1).max(7).optional(),
  ...charge,
  trial_id: z.uuid(),
  basis: z.string().regex(/^[a-f0-9]{64}$/),
  revision: z.number().int(),
  program_epoch: z.number().int().nonnegative(),
  maximum_seconds: z.number().int().positive(),
  per_container_second: amount,
})
const stream = z.enum(['complete', 'truncated', 'invalid_encoding'])
export const capture = z.strictObject({ stdout: stream, stderr: stream })
export type StreamCapture = z.infer<typeof capture>
export const receipt = z
  .strictObject({
    ...charge,
    trial_id: z.uuid(),
    task_id: z.uuid(),
    attempt_id: z.uuid().nullable(),
    event_id: z.uuid().nullable(),
    created_at: z.iso.datetime({ offset: true }),
    source: subject,
    originals: z.array(trialOriginal).min(1).max(7).optional(),
    state: z.enum(['queued', 'running', 'stopping', 'stopped', 'succeeded', 'failed', 'unknown']),
    waiting_for_capacity: z.literal(true).optional(),
    entry_key: entryKey.optional(),
    entry: z.enum(['function', 'cli', 'script_file']),
    requested_python: programEnvironment.shape.version,
    verified_environment: z
      .strictObject({
        version: programEnvironment.shape.version.refine((v) => v.split('.').length === 3),
        fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
      })
      .nullable(),
    arguments: fields,
    expected: fields.nullable(),
    actual: fields.nullable(),
    comparison: z.enum(['none', 'pending', 'matched', 'different', 'unavailable']),
    amount: amount.nullable(),
    fee_confirmed: z.boolean(),
    seconds: amount.nullable(),
    exit_code: z.number().int().nullable(),
    failure: z
      .enum([
        'authority',
        'execution',
        'delivery',
        'timeout',
        'unconfirmed',
        'entry',
        'environment',
        'exit',
        'missing',
        'encoding',
        'incomplete',
        'format',
        'schema',
      ])
      .nullable(),
    received_inputs: z
      .array(
        z.strictObject({
          name: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/),
          bytes: z
            .int()
            .min(0)
            .max(512 * 1024),
          sha256: z.string().regex(/^[a-f0-9]{64}$/),
        }),
      )
      .min(1)
      .max(8)
      .refine(
        (files) =>
          new Set(files.map((f) => f.name)).size === files.length &&
          files.reduce((n, f) => n + f.bytes, 0) <= 2 * 1024 * 1024,
      )
      .nullable(),
    capture: capture.nullable(),
    can_stop: z.boolean(),
    has_older: z.boolean(),
  })
  .refine((row) => {
    if (row.entry_key && row.entry_key.split(':')[0] !== row.entry) return false
    if (
      row.waiting_for_capacity &&
      (row.state !== 'queued' ||
        !row.attempt_id ||
        row.verified_environment ||
        row.received_inputs ||
        row.actual ||
        row.seconds !== null ||
        row.amount !== null ||
        row.failure ||
        row.exit_code !== null ||
        row.capture ||
        !['none', 'pending'].includes(row.comparison))
    )
      return false
    const observed = row.verified_environment?.version
    if (row.fee_confirmed && (row.amount === null || row.seconds === null)) return false
    if (observed) {
      if (row.failure === 'environment' || row.failure === 'delivery') return false
      if (observed !== row.requested_python && !observed.startsWith(row.requested_python + '.'))
        return false
    } else if (row.state === 'succeeded') return false
    const pins = row.originals ?? []
    if (!pins.length)
      return (
        !row.received_inputs ||
        (row.received_inputs.length === 1 && row.received_inputs[0].name === 'arguments.json')
      )
    if (
      'draft_id' in row.source ||
      new Set(pins.map((p) => p.target.call_id)).size !== pins.length ||
      new Set(pins.map((p) => p.target.file.name.toLowerCase())).size !== pins.length
    )
      return false
    if (row.state !== 'succeeded' && !row.received_inputs) return true
    const files = row.received_inputs ?? []
    return (
      files.length === pins.length + 1 &&
      files.some((f) => f.name === 'arguments.json') &&
      pins.every(
        (pin) =>
          pin.program_received_at &&
          pin.cleared_at &&
          files.some(
            (f) =>
              f.name === pin.target.file.name &&
              f.bytes === pin.target.file.bytes &&
              f.sha256 === pin.target.file.sha256,
          ),
      )
    )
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
export type TrialSample = TrialTarget & {
  entry_key?: string
  originals?: OriginalRef[]
  trial_id: string
  arguments: Record<string, unknown>
  expected: Record<string, unknown> | null
}
export type TrialCursor =
  | { trial_id: string; before?: never }
  | { before: string; trial_id?: never }
export type TrialReview = { sample: TrialSample; offer: z.infer<typeof offer> }

export function trialTarget(source: TrialTarget): TrialTarget {
  if ('draft_id' in source) {
    const { draft_id, revision, stamp, digest } = source
    return { draft_id, revision, stamp, digest }
  }
  const { source_id, version, digest } = source
  return { source_id, version, digest }
}
