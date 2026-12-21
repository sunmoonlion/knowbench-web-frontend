import { z } from 'zod'
import { fileListing } from './capabilities'
import { getJson, sendJson } from './http'

const instant = z.iso.datetime({ offset: true }).nullable()
const basis = z.string().regex(/^[a-f0-9]{64}$/)
const originalDecision = z.strictObject({ action: z.enum(['download', 'discard']), basis })
const originalTarget = z.strictObject({
  call_id: z.uuid(),
  session_id: z.uuid(),
  site: z.string().startsWith('https://'),
  path: z.string().startsWith('/'),
  key: z.string().min(1),
  file: fileListing,
  purpose: z.literal('personal_program_trial'),
  workspace: z.uuid(),
  workspace_revision: z.uuid(),
  retention_minutes: z.int().positive(),
})
const originalReceipt = z
  .strictObject({
    target: originalTarget,
    basis,
    status: z.enum([
      'available',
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
  })
  .refine((r) => {
    if (r.status === 'available')
      return !r.approved_at && !r.expires_at && !r.received_at && !r.cleared_at
    if (!r.approved_at || !r.expires_at) return false
    if (r.status === 'revoked' || r.status === 'expired') return true
    if (r.status === 'discarded') return !!r.cleared_at
    return !r.cleared_at && (r.status === 'staged') === !!r.received_at
  })

export type OriginalSource = Pick<
  z.infer<typeof originalTarget>,
  'session_id' | 'call_id' | 'site' | 'path' | 'key' | 'file'
>
export type OriginalChoice = z.infer<typeof originalDecision>
export type OriginalReceipt = z.infer<typeof originalReceipt>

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
      target.site === source.site &&
      target.path === source.path &&
      target.key === source.key &&
      target.file.name === source.file.name &&
      target.file.version === source.file.version &&
      target.file.bytes === source.file.bytes &&
      target.file.sha256 === source.file.sha256 &&
      (!decision ||
        (basis === decision.basis &&
          status !== 'available' &&
          (decision.action !== 'discard' || !['staged', 'requesting'].includes(status)))),
  )
  if (!decision) return getJson(schema, url)
  return sendJson(schema, url, { csrfToken, body: originalDecision.parse(decision) })
}
