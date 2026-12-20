import { z } from 'zod'
import { personalOffer, turnReceipt } from './bounded-turn'
import type { ProgramDraft } from './drafts'

const action = z.enum(['compose', 'revise', 'explain'])
const line = z.int().positive().nullable()
export const offer = personalOffer.extend({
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
export const receipt = turnReceipt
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
