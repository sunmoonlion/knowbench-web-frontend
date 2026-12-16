import { z } from 'zod'
import { getJson, seg, sendJson } from '@/lib/workbench/http'

const url = (task: string) => `/api/workbench/tasks/${seg(task)}/business-approvals`
const status = z.enum([
  'approved',
  'deferred',
  'revoked',
  'closed',
  'awaiting_approval',
  'pending_dispatch',
  'dispatching',
  'not_dispatched',
  'succeeded',
  'declined',
  'expired',
  'failed',
  'unknown',
])
const item = z.object({
  path: z.array(z.string()),
  title: z.string(),
  operation: z.string(),
  decision_id: z.string().nullable(),
  call_id: z.uuid().nullable(),
  status,
  withdrawn: z.boolean(),
})
const confirmation = z.object({
  request_id: z.uuid(),
  snapshot: z.string(),
  revision: z.number().int().positive(),
  decision_ids: z.array(z.string()),
  preview_digest: z.string(),
})
const count = z.number().int().nonnegative()
const impact = z
  .object({
    items: z.array(item),
    excluded: z.array(item),
    completed: count,
    in_progress: count,
    unknown: count,
    confirmation,
  })
  .refine(
    (view) =>
      view.items.length === view.confirmation.decision_ids.length &&
      view.items.every(
        (i, index) =>
          i.status === 'approved' && i.decision_id === view.confirmation.decision_ids[index],
      ),
  )
const receipt = z.object({
  request_id: z.uuid(),
  preview_digest: z.string(),
  revoked_count: count,
  results: z.array(
    z.object({
      decision_id: z.string(),
      revoked: z.boolean(),
      status: z.union([status, z.enum(['withdrawn', 'replaced'])]),
    }),
  ),
})

export type BusinessItem = z.infer<typeof item>
export const businessApprovals = (task: string) =>
  getJson(z.object({ items: z.array(item) }), url(task))
export const previewWithdrawal = (task: string, csrfToken: string, ids: string[] | null) =>
  sendJson(impact, url(task) + '/withdrawal-preview', {
    csrfToken,
    body: ids ? { scope: 'selected', decision_ids: ids } : { scope: 'remaining' },
  })
export async function withdrawApprovals(
  task: string,
  csrfToken: string,
  body: z.infer<typeof confirmation>,
) {
  const result = await sendJson(receipt, url(task) + '/withdrawal', {
    method: 'PUT',
    csrfToken,
    body,
  })
  if (
    result.request_id !== body.request_id ||
    result.preview_digest !== body.preview_digest ||
    result.revoked_count !== result.results.filter((row) => row.revoked).length ||
    result.results.length !== body.decision_ids.length ||
    result.results.some(
      (row, index) =>
        row.decision_id !== body.decision_ids[index] ||
        row.revoked !== (row.status === 'withdrawn'),
    )
  )
    throw new Error('Unexpected withdrawal receipt')
  return result
}
