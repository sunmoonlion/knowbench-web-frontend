import { z } from 'zod'
import { directoryBrowseSchema, toolIntakeModeSchema, type Facet } from '@/lib/directory-facets'
import { sendJson } from './http'
import { formalMethodReferenceSchema } from './formal-method-reference'

const planningPage = z.object({
  items: z.array(
    z.object({
      method_id: z.uuid(),
      latest_version: z.number().int().positive(),
      digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
      method_kind: z.enum(['tool', 'expert']),
      title: z.string(),
      summary: z.string(),
      intake_modes: z.array(toolIntakeModeSchema).optional(),
    }),
  ),
  next: z.number().int().nonnegative().nullable(),
})
export type PlanningQuery =
  | { stage: 'directory' }
  | { stage: 'expert' | 'composition'; question: string }
export const listPlanningMethods = (offset: number, query: PlanningQuery, csrfToken: string) =>
  sendJson(planningPage, `/api/workbench/planning/methods?limit=30&offset=${offset}`, {
    method: 'POST',
    body: query,
    csrfToken,
  })

export const browsePlanningDirectory = (
  facet: Facet,
  offset: number,
  query: PlanningQuery,
  csrfToken: string,
) =>
  sendJson(directoryBrowseSchema, '/api/workbench/planning/methods/browse', {
    method: 'POST',
    csrfToken,
    body: {
      kind: facet.kind,
      category: facet.category || facet.group || null,
      offset,
      question: query.stage === 'directory' ? null : query.question,
    },
  })

export async function planningDeclaration(
  reference: z.infer<typeof formalMethodReferenceSchema>,
  csrfToken: string,
) {
  const result = await sendJson(
    z.object({
      reference: formalMethodReferenceSchema,
      promise_outputs: z.record(z.string(), z.array(z.string())),
      declaration: z.object({
        title: z.string(),
        purpose: z.string(),
        applies_when: z.array(z.string()),
        excludes: z.array(z.string()),
        promises: z.record(z.string(), z.string()),
        conditions: z
          .record(z.string(), z.object({ when: z.string(), input_slots: z.array(z.string()) }))
          .optional(),
      }),
    }),
    '/api/workbench/planning/methods/declaration',
    { method: 'POST', body: reference, csrfToken },
  )
  if (
    result.reference.method_id !== reference.method_id ||
    result.reference.version !== reference.version ||
    result.reference.digest !== reference.digest
  )
    throw new Error('Unexpected method version')
  return { ...result.declaration, outputs: result.promise_outputs }
}
