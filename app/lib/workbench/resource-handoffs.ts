import { z } from 'zod'
import { getJson, sendJson } from './http'
import { commissionRoute, routes } from './routes'

const root = '/api/workbench/method-skill-center/handoffs'
const receipt = z
  .object({
    reference: z.uuid(),
    authorization_id: z.uuid().nullable(),
    kind: z.enum(['mcp', 'skill']),
    source: z.enum(['current', 'changed', 'closed', 'expired', 'unavailable']),
    status: z.enum(['open', 'authorizing', 'cancelled', 'unknown', 'completed']),
    expires_at: z.iso.datetime({ offset: true }),
    result_revision: z.int().nonnegative(),
    asset_id: z.uuid().nullable(),
    asset_revision: z.int().positive().nullable(),
    location: z
      .object({
        need_id: z.uuid().nullable(),
        task_id: z.uuid().nullable(),
        session_id: z.uuid(),
        project_id: z.uuid().nullable(),
        commission_id: z.uuid().nullable(),
        request_id: z
          .string()
          .regex(/^[a-f0-9]{64}$/)
          .nullable(),
      })
      .strict()
      .nullable(),
  })
  .strict()
export type Receipt = z.infer<typeof receipt>
export type Origin =
  | { session_id: string; selection_revision: number; need_id?: string }
  | { task_id: string; request_id?: string; request_revision?: string }
export const handoffKey = (actor: string | undefined, reference: string | null) =>
  ['workbench', 'resource-handoff', actor, reference] as const
export const begin = (
  body: Origin & { kind: Receipt['kind']; operation_id: string },
  csrfToken: string,
) => sendJson(receipt, root, { body, csrfToken })
export const progress = (reference: string) =>
  getJson(receipt, root + '/' + z.uuid().parse(reference))
export const cancel = (reference: string, csrfToken: string) =>
  sendJson(receipt, root + '/' + z.uuid().parse(reference) + '/cancel', { csrfToken })
export const choose = (
  reference: string,
  pin: { id: string; revision: number },
  csrfToken: string,
) =>
  sendJson(receipt, root + '/' + z.uuid().parse(reference) + '/choice', {
    csrfToken,
    body: { asset_id: pin.id, revision: pin.revision },
  })
export function original(locale: string, { reference, location: l }: Receipt) {
  if (!l) return null
  const base =
    l.project_id && l.commission_id
      ? commissionRoute(locale, {
          project_id: l.project_id,
          session_id: l.session_id,
          id: l.commission_id,
        })
      : l.project_id
        ? routes.projectConversation(locale, l.project_id, l.session_id)
        : routes.chat(locale, l.session_id)
  return (
    base +
    (base.includes('?') ? '&' : '?') +
    'maintenance=' +
    reference +
    (l.need_id ? '#operation-' + l.need_id : '')
  )
}
export const withHandoff = (path: string, reference?: string | null) =>
  reference ? path + '?handoff=' + z.uuid().parse(reference) : path
