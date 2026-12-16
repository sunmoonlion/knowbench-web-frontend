import { z } from 'zod'
import { getJson, sendJson, seg } from './http'
import { detail } from './resource-history'
import { grant } from './resource-grants'

const root = '/api/workbench/method-skill-center/returns'
const id = z.uuid()
const time = z.iso.datetime({ offset: true })
const target = z.strictObject({
  basis: z.enum(['usage', 'decision', 'formal', 'read']),
  target_id: id,
  task_id: id,
  session_id: id,
  attempt_id: id.nullable(),
})
const route = z.strictObject({
  reference: id,
  project_id: id,
  session_id: id,
  commission_id: id,
  actor_id: id,
})
const location = target.extend({ ...route.shape, expires_at: time })
const resolved = location
  .extend({
    checked_at: time,
    state: z.enum([
      'RECEIVED',
      'VALIDATING',
      'QUEUED',
      'RUNNING',
      'WAITING',
      'SUCCEEDED',
      'REJECTED',
      'FAILED',
      'CANCELLED',
    ]),
    closed: z.boolean(),
    deliveries: z.array(z.string()),
    usage: detail.nullable(),
    grant: grant.nullable(),
  })
  .refine((r) => {
    if (Date.parse(r.checked_at) >= Date.parse(r.expires_at)) return false
    if (r.basis === 'usage') {
      const u = r.usage
      return (
        !r.grant &&
        !!u &&
        u.scene === 'expert' &&
        u.project_id === r.project_id &&
        u.session_id === r.session_id &&
        u.task_id === r.task_id &&
        u.attempt_id === r.attempt_id &&
        u.record_id === r.target_id
      )
    }
    const g = r.grant
    return (
      !r.usage &&
      !r.attempt_id &&
      !!g &&
      g.basis === r.basis &&
      g.grant_id === r.target_id &&
      g.task_id === r.task_id &&
      g.session_id === r.session_id
    )
  })

export type Target = z.infer<typeof target>
export type ReturnRoute = z.infer<typeof route>
export function issueLocation(body: Target, owner: string, csrfToken: string) {
  const valid = target.parse(body)
  return sendJson(
    location.refine(
      (x) =>
        x.actor_id === owner && Object.entries(valid).every(([k, v]) => x[k as keyof Target] === v),
    ),
    root,
    { body: valid, csrfToken },
  )
}
export async function resolveLocation(args: ReturnRoute, signal: AbortSignal) {
  const { reference, actor_id, ...scope } = route.parse(args)
  const start = Date.now()
  const value = await getJson(
    resolved.refine(
      (r) =>
        r.reference === reference &&
        r.actor_id === actor_id &&
        r.commission_id === scope.commission_id &&
        r.session_id === scope.session_id &&
        r.project_id === scope.project_id,
    ),
    root + '/' + seg(reference) + '?' + new URLSearchParams(scope),
    (url, init) => fetch(url, { ...init, signal }),
  )
  return { ...value, until: start + (Date.parse(value.expires_at) - Date.parse(value.checked_at)) }
}
