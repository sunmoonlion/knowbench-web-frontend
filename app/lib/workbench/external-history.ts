import { z } from 'zod'
import { getJson, sendJson } from '@/lib/workbench/http'

const base = '/api/workbench/capabilities/external-accounts'
const cursor = z.object({ at: z.iso.datetime({ offset: true }), id: z.uuid() }).strict()
const account = z
  .object({
    id: z.uuid(),
    revision: z.number().int(),
    name: z.string(),
    service: z.string(),
    account: z.string(),
    scopes: z.array(z.string()),
    status: z.enum(['active', 'disabled', 'reauth_required', 'disconnected']),
    activity: z.iso.datetime({ offset: true }),
    bindings: z.number().int(),
    calls: z.number().int(),
  })
  .strict()
const receipt = z
  .object({
    id: z.uuid(),
    session_id: z.uuid(),
    task_id: z.uuid().nullable(),
    project_id: z.uuid().nullable(),
    work_visible: z.boolean(),
    submitted_at: z.iso.datetime({ offset: true }),
    original_status: z.string(),
    remote_id: z.string().nullable(),
    remote_state: z.string().nullable(),
    latest_action: z.enum(['check', 'cancel']).nullable(),
    latest_status: z.enum(['unknown', 'checking', 'confirmed']).nullable(),
    cancel_requested: z.boolean(),
    snapshot: z.string().regex(/^[a-f0-9]{64}$/),
    can_check: z.boolean(),
    can_cancel: z.boolean(),
  })
  .strict()
export type HistoricalAccount = z.infer<typeof account>
export type HistoricalSubmission = z.infer<typeof receipt>
export type HistoryCursor = z.infer<typeof cursor> | null
export type HistoryStatus = HistoricalAccount['status'] | 'all'
function query(page: HistoryCursor, status: HistoryStatus = 'all') {
  const params = new URLSearchParams()
  if (page) {
    params.set('at', page.at)
    params.set('after', page.id)
  }
  if (status !== 'all') params.set('status', status)
  return params.size ? '?' + params.toString() : ''
}
export const accounts = (status: HistoryStatus, page: HistoryCursor) =>
  getJson(
    z.object({ accounts: z.array(account), next: cursor.nullable() }).strict(),
    base + query(page, status),
  )
export const submissions = (id: string, page: HistoryCursor) =>
  getJson(
    z.object({ submissions: z.array(receipt), next: cursor.nullable() }).strict(),
    base + '/' + encodeURIComponent(id) + '/submissions' + query(page),
  )
export const requestReceipt = (
  item: HistoricalAccount,
  submission: HistoricalSubmission,
  action: 'check' | 'cancel',
  csrfToken: string,
) =>
  sendJson(
    receipt,
    base + '/' + encodeURIComponent(item.id) + '/submissions/' + encodeURIComponent(submission.id),
    {
      csrfToken,
      body: {
        session_id: submission.session_id,
        revision: item.revision,
        snapshot: submission.snapshot,
        action,
      },
    },
  )
