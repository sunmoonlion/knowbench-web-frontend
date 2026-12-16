import { z } from 'zod'
import { getJson, sendJson } from './http'
import { approvalResources } from './capabilities'

export const readWithdrawal = z
  .object({ operation_id: z.uuid(), revision: z.string().regex(/^[0-9a-f]{64}$/) })
  .strict()
const receipt = readWithdrawal.extend({
  approval_id: z.uuid(),
  withdrawn_at: z.iso.datetime({ offset: true }),
})
const count = z.number().int().nonnegative()
const impact = z
  .object({
    succeeded: count,
    pending: count,
    in_flight: count,
    failed: count,
    unknown: count,
    independent: count,
  })
  .strict()
const readApproval = z
  .object({
    approval_id: z.uuid(),
    session_id: z.uuid(),
    task_id: z.uuid().nullable(),
    revision: readWithdrawal.shape.revision,
    operation: z.string(),
    resources: approvalResources,
    expires_at: z.iso.datetime({ offset: true }),
    state: z.enum(['approved', 'expired', 'withdrawn', 'unconfirmed']),
    impact: impact.nullable(),
    receipt: receipt.nullable(),
  })
  .strict()
export type ReadReceipt = z.infer<typeof receipt>
const url = (id: string) => '/api/workbench/read-approvals/' + encodeURIComponent(id)
const exact = (id: string, op: string) =>
  receipt.refine((r) => r.approval_id === id && r.operation_id === op)
export const readPreview = (id: string, session: string) =>
  getJson(
    readApproval.refine(
      (r) =>
        r.approval_id === id &&
        r.session_id === session &&
        (r.state === 'withdrawn'
          ? r.receipt?.approval_id === id && r.receipt.revision === r.revision
          : !r.receipt),
    ),
    url(id),
  )
export const withdrawRead = (id: string, body: z.infer<typeof readWithdrawal>, csrfToken: string) =>
  sendJson(
    exact(id, body.operation_id).refine((r) => r.revision === body.revision),
    url(id) + '/withdrawals',
    { body: readWithdrawal.parse(body), csrfToken },
  )
export const readReceipt = (id: string, op: string) =>
  getJson(exact(id, op), url(id) + '/withdrawals/' + encodeURIComponent(op))
