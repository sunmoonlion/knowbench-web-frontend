import { z } from 'zod'
import type { Selection } from './capabilities'

const mode = z.enum(['session', 'only', 'none'])
export const messageResources = z.strictObject({
  mode,
  revision: z.int().nonnegative().optional(),
  refs: z.array(z.string()).max(290).optional(),
})
export type MessageResources = z.infer<typeof messageResources>
export type ResourceMode = MessageResources['mode']
export function recordedMode(value: unknown) {
  return z.object({ mode }).safeParse(value).data?.mode
}

export type ResourceItem = { ref: string; label: string; scriptFor?: string; account?: string }
export function messageItems(value: Selection): ResourceItem[] {
  const items: ResourceItem[] = []
  const tools = new Set(value.tools)
  for (const account of value.operation_accounts) {
    for (const op of account.tools) {
      if (tools.has(op.key))
        items.push({
          ref: op.key,
          label: [account.connection_name, account.account_label, op.name].join(' · '),
          account: account.connection_id,
        })
    }
  }
  for (const guide of value.available_skills) {
    if (!value.skills.includes(guide.id)) continue
    const ref = 'skill:' + guide.id
    const label = [guide.name, guide.detail.version].filter(Boolean).join(' · ')
    items.push({ ref, label })
    if (value.script_skills.includes(guide.id))
      items.push({ ref: 'script:' + guide.id, label, scriptFor: ref })
  }
  for (const program of value.programs) {
    if (program.status === 'active')
      items.push({
        ref: 'program:' + program.pin.source_id,
        label: [program.name, program.pin.version, program.pin.entry_key]
          .filter(Boolean)
          .join(' · '),
      })
  }
  for (const method of value.formal_methods) {
    items.push({
      ref: 'method:' + method.method_id,
      label: method.method_id.slice(0, 8) + ' · ' + method.version,
    })
  }
  return items
}
