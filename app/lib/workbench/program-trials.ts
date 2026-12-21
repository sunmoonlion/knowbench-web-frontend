import { getJson, sendJson } from './http'
import { sameOriginals } from '@/lib/program-editor/originals'
import { sameTarget, type ProgramDraft } from '@/lib/program-editor/drafts'
import {
  checked,
  offer,
  receipt,
  trialTarget,
  type TrialCursor,
  type TrialReceipt,
  type TrialReview,
  type TrialSample,
  type TrialTarget,
} from '@/lib/program-editor/trials'
import { sampleParams, scopedSamples, type LoadSamples } from '@/lib/program-editor/samples'

const root = '/api/workbench/method-skill-center/program-trials'

export const readSamples: LoadSamples = (request) =>
  getJson(scopedSamples(request), root + '/comparison?' + sampleParams(request))

export function readCandidate(
  draft: Pick<ProgramDraft, 'draft_id' | 'revision' | 'stamp' | 'origin'>,
) {
  const { draft_id, revision, stamp, origin } = draft
  const params = new URLSearchParams({ revision: String(revision), stamp })
  return getJson(
    checked.refine(
      ({ source: row }) =>
        row.draft_id === draft_id &&
        row.revision === revision &&
        row.stamp === stamp &&
        sameTarget(origin, row.origin),
    ),
    '/api/workbench/method-skill-center/program-drafts/' +
      encodeURIComponent(draft_id) +
      '/candidate?' +
      params,
  )
}
function query(target: TrialTarget, cursor?: TrialCursor) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(trialTarget(target))) params.set(key, String(value))
  if (cursor?.trial_id) params.set('trial_id', cursor.trial_id)
  if (cursor?.before) params.set('before', cursor.before)
  return params.toString()
}
function scoped(target: TrialTarget, trial?: string) {
  return receipt.refine(
    (row) => query(row.source) === query(target) && (!trial || row.trial_id === trial),
  )
}
export async function reviewTrial(sample: TrialSample, csrfToken: string): Promise<TrialReview> {
  const result = await sendJson(
    offer.refine(
      (row) =>
        row.trial_id === sample.trial_id &&
        row.entry_key === sample.entry_key &&
        sameOriginals(sample.originals, row.originals),
    ),
    root + '/review',
    { csrfToken, body: sample },
  )
  return { sample, offer: result }
}
export function approveTrial({ sample, offer }: TrialReview, csrfToken: string) {
  return sendJson(
    scoped(sample, sample.trial_id).refine(
      (row) => row.entry_key === sample.entry_key && sameOriginals(sample.originals, row.originals),
    ),
    root,
    {
      csrfToken,
      body: { ...sample, basis: offer.basis },
    },
  )
}
export function readTrial(target: TrialTarget, cursor?: TrialCursor) {
  const schema = scoped(target, cursor?.trial_id)
  return getJson(cursor?.trial_id ? schema : schema.nullable(), root + '?' + query(target, cursor))
}
export function stopTrial(row: TrialReceipt, csrfToken: string) {
  return sendJson(
    scoped(row.source, row.trial_id).refine((current) => current.entry_key === row.entry_key),
    root + '/' + row.trial_id + '/stop?' + query(row.source),
    { csrfToken, body: { attempt_id: row.attempt_id } },
  )
}
