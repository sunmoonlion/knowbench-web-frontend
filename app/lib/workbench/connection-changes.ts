import { z } from 'zod'
import { getJson, sendJson } from './http'

const action = z.enum(['pause', 'resume', 'disconnect'])
export type ChangeAction = z.infer<typeof action>
const count = z.number().int().nonnegative()
const impact = z.strictObject({
  chat: count,
  work: count,
  sessions: count,
  tasks: count,
  approvals: count,
  in_flight: count,
  unknown: count,
  read_grants: count,
  listing: z.boolean(),
})
export const affectedSessions = z.array(
  z.strictObject({
    id: z.uuid(),
    project_id: z.uuid().nullable(),
    title: z.string().nullable(),
    kind: z.enum(['chat', 'work', 'expert']),
    task_id: z.uuid().nullable(),
    operations: z.array(z.string()),
  }),
)
const common = { connection_id: z.uuid(), revision: z.number().int().positive(), action, impact }
const preview = z.strictObject({
  ...common,
  affected: affectedSessions,
  basis: z.string().regex(/^[0-9a-f]{64}$/),
})
export const changeReceipt = z.strictObject({
  ...common,
  operation_id: z.uuid(),
  publication_revision: z.number().int().positive().nullable(),
  status: z.enum([
    'checking',
    'active',
    'disabled',
    'disconnected',
    'reauth_required',
    'stale',
    'incomplete',
    'unknown',
  ]),
  external: z.enum(['none', 'self', 'unconfirmed', 'revoked']),
  discovery_id: z.uuid().nullable(),
  started_at: z.iso.datetime({ offset: true }),
  finished_at: z.iso.datetime({ offset: true }).nullable(),
})
export type ChangeReceipt = z.infer<typeof changeReceipt>
export type ChangePreview = z.infer<typeof preview>
const root = (id: string) =>
  '/api/workbench/method-skill-center/connections/' + encodeURIComponent(id)
export async function viewImpact(id: string, revision: number, choice: ChangeAction) {
  const result = await getJson(preview, root(id) + '/impact?action=' + choice)
  if (result.connection_id !== id || result.revision !== revision || result.action !== choice)
    throw new Error('Unexpected impact')
  return result
}
export async function connectionChange(
  id: string,
  operation: string,
  submit?: { preview: ChangePreview; csrfToken: string },
) {
  const path = root(id) + '/changes'
  const receipt = await (submit
    ? sendJson(changeReceipt, path, {
        csrfToken: submit.csrfToken,
        body: {
          action: submit.preview.action,
          revision: submit.preview.revision,
          basis: submit.preview.basis,
          operation_id: operation,
        },
      })
    : getJson(changeReceipt, path + '/' + encodeURIComponent(operation)))
  if (
    receipt.connection_id !== id ||
    receipt.operation_id !== operation ||
    (submit &&
      (receipt.action !== submit.preview.action || receipt.revision !== submit.preview.revision))
  )
    throw new Error('Unexpected connection receipt')
  return receipt
}
