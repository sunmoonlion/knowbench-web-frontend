import { z } from 'zod'
import { originalTarget, originalPin } from '@/lib/program-editor/originals'
import { getJson, sendJson } from './http'

const instant = z.iso.datetime({ offset: true }).nullable()
const basis = z.string().regex(/^[a-f0-9]{64}$/)
const originalDecision = z.strictObject({ action: z.enum(['download', 'discard']), basis })
const originalReceipt = z
  .strictObject({
    target: originalTarget,
    basis,
    status: z.enum([
      'available',
      'needs_directory',
      'requesting',
      'staged',
      'failed',
      'unknown',
      'expired',
      'revoked',
      'discarded',
    ]),
    approved_at: instant,
    expires_at: instant,
    received_at: instant,
    cleared_at: instant,
    trial_task_id: z.uuid().nullable(),
    program_received_at: instant,
  })
  .refine((r) => {
    if (r.program_received_at && (!r.trial_task_id || !r.cleared_at)) return false
    if (r.trial_task_id && !r.received_at) return false
    if (r.status === 'needs_directory' && (!('device_id' in r.target) || r.trial_task_id))
      return false
    if (r.status === 'available' || r.status === 'needs_directory')
      return !r.approved_at && !r.expires_at && !r.received_at && !r.cleared_at
    if (!r.approved_at || !r.expires_at) return false
    if (r.status === 'revoked' || r.status === 'expired') return true
    if (r.status === 'discarded') return !!r.cleared_at
    return !r.cleared_at && (r.status === 'staged') === !!r.received_at
  })

type SourceFields<T> = T extends unknown
  ? Omit<T, 'workspace' | 'workspace_revision' | 'purpose' | 'retention_minutes'>
  : never
export type OriginalSource = SourceFields<z.infer<typeof originalTarget>>

function sameOrigin(target: OriginalSource, source: OriginalSource) {
  if ('site' in target)
    return 'site' in source && target.site === source.site && target.path === source.path
  return (
    'device_id' in source &&
    target.device_id === source.device_id &&
    target.account === source.account &&
    target.location === source.location &&
    target.source === source.source &&
    target.application_version === source.application_version
  )
}
export type OriginalChoice = z.infer<typeof originalDecision>
export type OriginalReceipt = z.infer<typeof originalReceipt>

export function listOriginals(after: string | null) {
  return getJson(
    z.strictObject({ items: z.array(originalPin).max(12), after: z.uuid().nullable() }),
    '/api/workbench/method-skill-center/program-trials/originals' +
      (after ? '?after=' + encodeURIComponent(after) : ''),
  )
}

export function checkOriginal(
  source: OriginalSource,
  csrfToken: string,
  decision?: OriginalChoice,
) {
  const url = `/api/workbench/sessions/${source.session_id}/capability-calls/${source.call_id}/original`
  const schema = originalReceipt.refine(
    ({ target, basis, status }) =>
      target.call_id === source.call_id &&
      target.session_id === source.session_id &&
      sameOrigin(target, source) &&
      target.key === source.key &&
      target.file.name === source.file.name &&
      target.file.version === source.file.version &&
      target.file.bytes === source.file.bytes &&
      target.file.sha256 === source.file.sha256 &&
      (!decision ||
        (basis === decision.basis &&
          status !== 'available' &&
          (status !== 'needs_directory' || decision.action === 'download') &&
          (decision.action !== 'discard' || !['staged', 'requesting'].includes(status)))),
  )
  if (!decision) return getJson(schema, url)
  return sendJson(schema, url, { csrfToken, body: originalDecision.parse(decision) })
}
