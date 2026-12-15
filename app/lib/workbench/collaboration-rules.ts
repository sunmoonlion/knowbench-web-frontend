import { z } from 'zod'
import { getJson, sendJson, seg } from './http'

const base = '/api/workbench/collaboration-rules'
const mode = z.enum(['on_demand', 'single'])
const preferences = z.object({ mode, allow_requests: z.boolean() }).strict()
export const rules = preferences
  .extend({ revision: z.number().int().nonnegative(), limits_version: z.literal(1) })
  .refine((item) => item.mode !== 'single' || !item.allow_requests)
const limits = z
  .object({
    version: z.literal(1),
    modes: z.array(mode),
    named_targets: z.literal(false),
    default_only: z.literal(true),
    external: z.literal('closed'),
    delegation_depth: z.literal(0),
    parallel_agents: z.literal(1),
    automatic_reassignment: z.literal(false),
    sharing: z.literal('step_required'),
    budget: z.literal('original_work'),
    unknown_result: z.literal('lookup'),
  })
  .strict()
const settings = z.object({ current: rules, limits, saved: rules.nullable() }).strict()
const checkResult = settings.extend({
  issues: z.array(
    z.enum([
      'revision_changed',
      'platform_changed',
      'requests_unavailable',
      'separate_member_blocked',
    ]),
  ),
})

export type Rules = z.infer<typeof rules>
export type Preferences = z.infer<typeof preferences>
export type Settings = z.infer<typeof settings>
export type Proposal = {
  expected_revision: number
  limits_version: number
  preferences: Preferences
}
export type Save = Proposal & { operation_id: string }

export const read = () => getJson(settings, base)
export const lookup = (id: string) => getJson(settings, base + '/operations/' + seg(id))
export const check = (body: Proposal, csrfToken: string) =>
  sendJson(checkResult, base + '/check', { body, csrfToken, signal: AbortSignal.timeout(15000) })
export const save = (body: Save, csrfToken: string) =>
  sendJson(settings, base, { body, csrfToken, signal: AbortSignal.timeout(20000) })
