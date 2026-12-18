import { z } from 'zod'

const name = z.string().min(1).max(128)
const route = { model: name, provider: name }
const personal = z.strictObject({
  ...route,
  credential_id: z.uuid(),
  connection_id: z.uuid(),
  connection_name: z.string().min(1),
  revision: z.number().int().positive(),
  destination: z.url({ protocol: /^https$/ }).nullable(),
})
const platform = z.strictObject({
  ...route,
  credential_id: z.null(),
  connection_id: z.null(),
  connection_name: z.null(),
  revision: z.null(),
  destination: z.null(),
})
const turnScene = z.enum(['chat', 'work', 'expert'])
export const turnLimit = z.string().regex(/^(?:0|[1-9]\d{0,11})(?:\.\d{1,6})?$/)
export const turnBudget = z.strictObject({
  currency: z.literal('CNY'),
  scene: turnScene,
  limit: turnLimit.optional(),
})
export const turnModelsSchema = z
  .strictObject({
    basis: z.string().regex(/^[0-9a-f]{64}$/),
    role: z.literal('interactor'),
    budget_scene: turnScene,
    role_version: name,
    options: z.array(personal),
    inherited: z.union([platform, personal]).nullable(),
    source: z.enum(['personal', 'default']),
  })
  .refine(({ options, inherited, source }) => {
    const unique = new Set(options.map((row) => [row.credential_id, row.model].join(' ')))
    if (unique.size !== options.length) return false
    if (!inherited) return true
    if (!inherited.credential_id) return source === 'default' && options.length === 0
    return options.some((o) => JSON.stringify(o) === JSON.stringify(inherited))
  })
export type TurnModels = z.infer<typeof turnModelsSchema>
export type TurnChoice = {
  platform_budget: z.infer<typeof turnBudget>
  basis: string
  selected: { credential_id: string; model: string } | null
}
