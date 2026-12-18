import { z } from 'zod'
import { getJson, sendJson } from './http'

const root = '/api/workbench/method-skill-center/requests'
const receipt = z.strictObject({
  operation_id: z.uuid(),
  request_id: z.uuid(),
  revision: z.number().int().positive(),
  action: z.literal('submit'),
})
const cursor = z.strictObject({
  submitted_at: z.iso.datetime({ offset: true }),
  request_id: z.uuid(),
})
const submission = cursor.extend({
  revision: z.number().int().positive(),
  name: z.string(),
  documentation: z.string(),
  state: z.enum(['submitted', 'reviewing', 'accepted', 'declined']),
  public_reason: z.string().nullable(),
  availability: z.enum(['pending', 'connectable', 'stopped', 'unknown']).nullable(),
  service_id: z.uuid().nullable(),
})
export type MyRequest = z.infer<typeof submission>
export type NextPage = z.infer<typeof cursor>
export const loadRequests = (filters: Record<string, string>) =>
  getJson(
    z.strictObject({ items: z.array(submission), cursor: cursor.nullable() }),
    root + '?' + new URLSearchParams(filters),
  )
export async function submitRequest(
  input: { operation_id: string; name: string; documentation: string },
  csrfToken: string,
) {
  const result = await sendJson(receipt, root, { csrfToken, body: input })
  if (result.operation_id !== input.operation_id)
    throw new Error('Receipt does not match submission')
  return result
}
export async function checkReceipt(operation: string) {
  const result = await getJson(receipt, root + '/receipts/' + z.uuid().parse(operation))
  if (result.operation_id !== operation) throw new Error('Receipt does not match submission')
  return result
}
export const markSeen = (item: MyRequest, csrfToken: string) =>
  sendJson(z.strictObject({}), root + '/' + item.request_id + '/seen/' + item.revision, {
    csrfToken,
  })
