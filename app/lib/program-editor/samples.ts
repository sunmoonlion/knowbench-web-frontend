import { z } from 'zod'
import { programTarget, type ProgramTarget } from './sources'
import { receipt } from './trials'

export type SampleCursor = { older_baseline?: string; older_candidate?: string }
const query = programTarget.extend({
  baseline_version: programTarget.shape.version,
  baseline_digest: programTarget.shape.digest,
  older_baseline: z.uuid().nullable(),
  older_candidate: z.uuid().nullable(),
})

const evidence = z.strictObject({
  entry_key: receipt.shape.entry_key,
  trial_id: receipt.shape.trial_id,
  created_at: receipt.shape.created_at,
  state: receipt.shape.state,
  comparison: receipt.shape.comparison,
  has_older: receipt.shape.has_older,
})
const comparison = z.strictObject({
  query,
  baseline: evidence.nullable(),
  candidate: evidence.nullable(),
  same_inputs: z.boolean().nullable(),
  same_environment: z.boolean().nullable(),
  same_expectations: z.boolean().nullable(),
  same_outputs: z.boolean().nullable(),
})
export type SampleComparison = z.infer<typeof comparison>
export type SampleRequest = z.infer<typeof query>
export type LoadSamples = (request: SampleRequest) => Promise<SampleComparison>

export function sampleRequest(
  from: ProgramTarget,
  to: ProgramTarget,
  cursor: SampleCursor,
): SampleRequest {
  if (from.source_id !== to.source_id || from.version === to.version)
    throw Error('Choose two versions of one program')
  return query.parse({
    source_id: to.source_id,
    version: to.version,
    digest: to.digest,
    baseline_version: from.version,
    baseline_digest: from.digest,
    older_baseline: cursor.older_baseline ?? null,
    older_candidate: cursor.older_candidate ?? null,
  })
}

export function sampleParams(request: SampleRequest) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(request))
    if (value !== null) params.set(key, String(value))
  return params
}

export function scopedSamples(request: SampleRequest) {
  return comparison.refine((page) => {
    const { baseline: a, candidate: b, same_inputs: inputs } = page
    return (
      sampleParams(page.query).toString() === sampleParams(request).toString() &&
      !(a && b && a.trial_id === b.trial_id) &&
      a?.trial_id !== request.older_baseline &&
      b?.trial_id !== request.older_candidate &&
      (inputs === null || (a?.state === 'succeeded' && b?.state === 'succeeded')) &&
      (inputs === null) === (page.same_environment === null) &&
      (inputs === true) === (page.same_outputs !== null) &&
      (page.same_expectations === null ||
        (inputs === true &&
          [a, b].every((r) => r?.comparison === 'matched' || r?.comparison === 'different')))
    )
  })
}
