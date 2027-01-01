import { z } from 'zod'
import { getJson, sendJson, WorkbenchError } from './http'
import { commissionRoute, routes, materialTarget } from './routes'

export const materialRead = z.object({
  task_id: z.uuid(),
  purpose: z.string().min(1),
  material_id: z.uuid(),
  version_no: z.number().int().positive(),
  path: z
    .array(
      z.object({
        call_id: z.uuid(),
        method_id: z.uuid(),
        version: z.number().int().positive().nullable(),
        definition_digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
      }),
    )
    .min(1)
    .max(16),
})
export const materialDigest = z.string().regex(/^[a-f0-9]{64}$/)
const signedUse = z.object({
  grant_id: z.uuid(),
  revision: z.int().positive(),
  state: z.enum(['active', 'expired', 'revoked']),
  expires_at: z.iso.datetime({ offset: true }),
  revoked_at: z.iso.datetime({ offset: true }).nullable(),
  withdrawal_id: z.uuid().nullable(),
  preview_id: z.uuid(),
  released: z.int().nonnegative(),
  in_flight: z.int().nonnegative(),
})
export const materialReceipt = signedUse
  .extend({
    method_call_id: z.uuid(),
    sha256: materialDigest,
    read: materialRead,
  })
  .strict()
const runReceipt = signedUse
  .extend({
    process: z.enum(['delegation', 'session']),
    reference: z.string().min(1),
    scope: z.enum(['format', 'content']),
    material_id: z.uuid(),
    version_no: z.int().positive(),
    other_items: z.int().nonnegative(),
    independent: z.int().nonnegative(),
  })
  .strict()
const receipt = z
  .union([materialReceipt, runReceipt])
  .refine(
    (r) =>
      (r.state === 'revoked') === (r.revoked_at !== null) &&
      (!r.withdrawal_id || r.state === 'revoked'),
  )
export type Receipt = z.infer<typeof receipt>
export type MaterialReceipt = z.infer<typeof materialReceipt>
const location = z
  .object({
    project_id: z.uuid().nullable(),
    session_id: z.uuid(),
    commission_id: z.uuid().nullable(),
    task_id: z.uuid().nullable(),
    kind: z.enum(['expert', 'chat', 'work']),
    closed: z.boolean(),
    receipt,
  })
  .strict()
export type MaterialLocation = z.infer<typeof location>
export type Origin = Pick<MaterialLocation, 'session_id' | 'project_id' | 'commission_id'>

export function keyOf(r: Receipt): string {
  return 'read' in r
    ? [r.grant_id, r.read.material_id, r.read.version_no, r.method_call_id].join('.')
    : [r.grant_id, r.material_id, r.version_no].join('.')
}

export function materialOrigin(locale: string, l: Origin): string {
  if (l.commission_id && l.project_id)
    return commissionRoute(locale, {
      project_id: l.project_id,
      session_id: l.session_id,
      id: l.commission_id,
    })
  return l.project_id
    ? routes.projectConversation(locale, l.project_id, l.session_id)
    : routes.chat(locale, l.session_id)
}

function item(grant: string, id: string, v: number): string {
  return `/api/workbench/material-uses/${grant}/${id}/${v}`
}

export async function lookupMaterial(key: string, origin?: Origin): Promise<MaterialLocation> {
  const found = materialTarget(key)
  if (!found) throw new WorkbenchError('not_found', 404)
  const [grant, id, version, call] = found
  const l = await getJson(
    location,
    item(grant, id, version) + (call ? '?method_call_id=' + call : ''),
  )
  const r = l.receipt
  const task = 'read' in r || r.process === 'delegation'
  if (
    keyOf(r) !== key ||
    (task && (!l.task_id || !l.commission_id || !l.project_id || l.kind !== 'expert')) ||
    (!task && (l.task_id || l.commission_id || l.kind === 'expert')) ||
    ('read' in r && (r.read.path.at(-1)?.call_id !== call || r.read.task_id !== l.task_id)) ||
    (origin &&
      (l.project_id !== origin.project_id ||
        l.session_id !== origin.session_id ||
        l.commission_id !== origin.commission_id))
  )
    throw new WorkbenchError('not_found', 404)
  return l
}

export async function withdrawMaterial(
  r: Receipt,
  operation_id: string,
  csrfToken: string,
): Promise<Receipt> {
  const base =
    'read' in r
      ? `/api/workbench/knowbase-method-reads/${r.grant_id}/${r.method_call_id}`
      : item(r.grant_id, r.material_id, r.version_no)
  const after = await sendJson(receipt, base + '/withdraw', {
    csrfToken,
    body: { operation_id, preview_id: r.preview_id, revision: r.revision },
  })
  if (
    after.withdrawal_id !== operation_id ||
    after.state !== 'revoked' ||
    after.preview_id !== r.preview_id ||
    after.revision !== r.revision ||
    keyOf(after) !== keyOf(r) ||
    ('read' in r
      ? !('read' in after) ||
        after.sha256 !== r.sha256 ||
        JSON.stringify(r.read) !== JSON.stringify(after.read)
      : !('reference' in after) || after.reference !== r.reference || after.process !== r.process)
  )
    throw new WorkbenchError('contract_invalid', 200)
  return after
}
