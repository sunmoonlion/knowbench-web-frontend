import { z } from 'zod'
import { formalMethodReferenceSchema as pin } from './formal-method-reference'
import { getJson, seg, sendJson } from './http'

export const sourceMaterialSchema = z.object({
  material_id: z.uuid(),
  version_no: z.number().int().positive(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
})
export type SourceMaterial = z.infer<typeof sourceMaterialSchema>
export type ExpertSource = {
  source_session: string
  source_event: string
  source_materials: SourceMaterial[]
}
export const sourceMaterials = (project: string, session: string, event: string) =>
  getJson(
    z.object({ materials: z.array(sourceMaterialSchema.extend({ name: z.string() })) }),
    `/api/workbench/projects/${seg(project)}/expert-source/${seg(session)}/materials?event_id=${seg(event)}`,
  )

export const findRound = (project: string, request: string) =>
  getJson(
    z.object({ task_id: z.uuid(), session_id: z.uuid(), question: z.string() }),
    `/api/workbench/projects/${seg(project)}/find-expert/requests/${seg(request)}`,
  )

const started = z.union([
  z.object({ task_id: z.uuid() }),
  z.object({ empty: z.literal(true), next: z.number().int().positive().nullable() }),
])

export const startRound = (
  project: string,
  csrfToken: string,
  body: {
    idempotency_key: string
    question: string
    match_budget: { currency: 'CNY'; limit: string }
    revises?: string
    reference?: z.infer<typeof pin>
    directory_offset?: number
  } & Partial<ExpertSource>,
) =>
  sendJson(started, `/api/workbench/projects/${seg(project)}/find-expert`, {
    csrfToken,
    body: {
      ...body,
      retain_empty: true,
      match_contract: 'knowbench/expert-match/v5',
    },
  })
