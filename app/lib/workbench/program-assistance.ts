import { z } from 'zod'
import { personalOffer, turnReceipt } from './bounded-turn'
import { getJson, sendJson } from './http'
import type { ProgramDraft } from './program-drafts'

const action = z.enum(['compose', 'revise', 'explain'])
const line = z.int().positive().nullable()
const offer = personalOffer.extend({
  material: z.strictObject({
    action,
    requirements: z.string().optional(),
    excerpt: z.string().optional(),
    input_schema: z.string().optional(),
    output_schema: z.string().optional(),
  }),
})
const code = z.strictObject({ code: z.string(), changes: z.string(), questions: z.string() })
const explanation = z.strictObject({
  purpose: z.string(),
  parameters: z.string(),
  limitations: z.string(),
  questions: z.string(),
})
const receipt = turnReceipt
  .extend({
    draft_id: z.uuid(),
    action,
    first_line: line,
    last_line: line,
    state: z.enum([
      'queued',
      'processing',
      'unconfirmed',
      'ready',
      'failed',
      'adopted',
      'dismissed',
    ]),
    current: z.boolean(),
    proposal: z.union([code, explanation]).nullable(),
    proposal_digest: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .nullable(),
    decision_id: z.uuid().nullable(),
    applied_revision: z.int().positive().nullable(),
  })
  .refine(
    (r) =>
      (!r.proposal ||
        (r.state === 'ready' &&
          r.meter === 'measured' &&
          !!r.proposal_digest &&
          'code' in r.proposal === (r.action !== 'explain'))) &&
      !!r.decision_id === (r.state === 'dismissed' || r.state === 'adopted') &&
      !!r.applied_revision === (r.state === 'adopted'),
  )
export type AssistanceQuote = z.infer<typeof offer>
export type AssistanceReceipt = z.infer<typeof receipt>
export type AssistanceAction = z.infer<typeof action>
export type AssistanceRequest = Pick<ProgramDraft, 'revision' | 'stamp'> & {
  action: AssistanceAction
  requirements: string
  first_line: number | null
  last_line: number | null
  include_interface: boolean
}
const forDraft = (id: string) =>
  '/api/workbench/method-skill-center/program-drafts/' + encodeURIComponent(id) + '/assistance'
const original = (id: string, operation?: string) =>
  receipt.refine((r) => r.draft_id === id && (!operation || r.operation_id === operation))

export function reviewAssistance(id: string, body: AssistanceRequest, csrfToken: string) {
  return sendJson(
    z.union([
      offer.refine((r) => r.material.action === body.action),
      original(id).refine((r) => r.revision === body.revision && r.action === body.action),
    ]),
    forDraft(id) + '/review',
    { body, csrfToken },
  )
}
export function authorizeAssistance(
  id: string,
  body: AssistanceRequest,
  basis: string,
  operation_id: string,
  csrfToken: string,
) {
  return sendJson(
    original(id, operation_id).refine(
      (r) => r.revision === body.revision && r.action === body.action,
    ),
    forDraft(id),
    { body: { ...body, basis, operation_id }, csrfToken },
  )
}
export function readAssistance(
  id: string,
  position: { operation: string } | { before: string } | null,
) {
  const url = forDraft(id)
  if (position && 'operation' in position)
    return getJson(original(id, position.operation), url + '?' + new URLSearchParams(position))
  return getJson(
    original(id).nullable(),
    url + (position ? '?' + new URLSearchParams(position) : ''),
  )
}
export function decideAssistance(
  draft: ProgramDraft,
  row: AssistanceReceipt,
  action: 'adopt' | 'dismiss',
  decision_id: string,
  csrfToken: string,
) {
  const { draft_id, stamp, revision } = draft
  return sendJson(
    original(draft_id, row.operation_id).refine(
      (r) =>
        r.decision_id === decision_id && r.state === (action === 'adopt' ? 'adopted' : 'dismissed'),
    ),
    forDraft(draft_id) + '/' + row.operation_id + '/decisions',
    {
      body: { stamp, revision, action, decision_id, proposal_digest: row.proposal_digest },
      csrfToken,
    },
  )
}
