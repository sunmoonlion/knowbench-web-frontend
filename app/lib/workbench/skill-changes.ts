import { z } from 'zod'
import { skillPin, type DependencyOption, type ToolRequirement } from './capabilities'
import { getJson, sendJson } from './http'

export const operationIdentity = (item: ToolRequirement) => JSON.stringify([item.url, item.name])

export function reviewedOption(item: ToolRequirement, options: DependencyOption[]) {
  return options.find(
    (o) =>
      operationIdentity(o) === operationIdentity(item) &&
      (!item.descriptor_digest || o.descriptor_digest === item.descriptor_digest),
  )
}

const base = '/api/workbench/method-skill-center/skills/'
const action = z.enum(['enable', 'disable', 'switch', 'remove', 'follow', 'unfollow'])
const reference = z.strictObject({ asset_id: z.uuid(), version: z.string() })
const use = reference.extend({
  task_id: z.uuid().nullable(),
  session_id: z.uuid(),
  call_id: z.uuid().nullable(),
  step: z.string().nullable(),
  status: z.string(),
})
const impact = z.strictObject({
  pin: skillPin,
  action,
  target: z.uuid(),
  basis: z.string(),
  sessions: z.array(
    reference.extend({
      session_id: z.uuid(),
      title: z.string().nullable(),
      mode: z.enum(['auto', 'explicit']),
    }),
  ),
  methods: z.array(
    reference.extend({
      method_id: z.uuid(),
      method_version: z.int(),
      title: z.string().nullable(),
    }),
  ),
  uses: z.array(use),
})
const receipt = z.strictObject({
  operation_id: z.uuid(),
  action,
  installation_id: z.uuid(),
  revision: z.int(),
  previous_id: z.uuid(),
  asset_id: z.uuid(),
  changed_at: z.iso.datetime({ offset: true }),
  uses: z.array(use),
  current_uses: z.array(use),
})
export type Decision = z.infer<typeof action>
export type Review = z.infer<typeof impact>
export type DecisionReceipt = z.infer<typeof receipt>
export function review(id: string, action: Decision, target: string) {
  return getJson(
    impact,
    base + encodeURIComponent(id) + '/impact?' + new URLSearchParams({ action, target }),
  )
}
export function decide(
  id: string,
  operation_id: string,
  { action, target, pin, basis }: Review,
  csrfToken: string,
) {
  return sendJson(receipt, base + encodeURIComponent(id) + '/decisions', {
    csrfToken,
    body: { action, target, pin, basis, operation_id },
  })
}
export const check = (operation: string) =>
  getJson(receipt, base + 'decisions/' + encodeURIComponent(operation))
