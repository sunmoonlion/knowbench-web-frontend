import { classificationCriteria, type SearchGroup } from '@/contracts/specialty'
import { z } from 'zod'
import { entryKey } from '@/lib/program-editor/launch'
import { programTarget } from '@/lib/program-editor/sources'
import { getJson, sendJson } from './http'

const base = '/api/workbench/method-skill-center'
const defaults = base + '/program-defaults'
export const programPin = programTarget.extend({
  contract_digest: z.string().regex(/^sha256:[0-9a-f]{64}$/),
})
const revision = z.int().nonnegative()
const version = programPin.extend({ control_revision: revision, entry_key: entryKey.optional() })
const scope = z.enum(['turn', 'session'])
const summary = z.strictObject({
  suggested: z.boolean().optional(),
  pin: version,
  entries: z.array(entryKey).min(1).max(16).optional(),
  name: z.string(),
  purpose: z.string(),
  entry: z.enum(['script_file', 'cli', 'function']),
  status: z.enum(['active', 'disabled', 'withdrawn', 'deleted', 'changed', 'unavailable']),
})
const picks = z
  .array(summary)
  .max(20)
  .refine((rows) => new Set(rows.map((r) => r.pin.source_id)).size === rows.length)
export const reviewedPrograms = z.array(summary.extend({ scope })).max(20)
export const chosenPrograms = z
  .array(version.extend({ scope }))
  .max(20)
  .refine((rows) => new Set(rows.map((r) => r.source_id)).size === rows.length)
const stored = z.strictObject({ revision, chat: picks, work: picks })
const choices = z.strictObject({ chat: z.array(version).max(20), work: z.array(version).max(20) })
const receipt = z.strictObject({
  operation_id: z.uuid(),
  revision: z.int().positive(),
  saved_at: z.iso.datetime({ offset: true }),
  choices,
})
export type Summary = z.infer<typeof summary>
export type Picked = z.infer<typeof reviewedPrograms>[number]
export type Defaults = z.infer<typeof stored>
export type DefaultReceipt = z.infer<typeof receipt>

export function searchPrograms(
  term: string,
  page: number,
  groups: SearchGroup[] | null,
  csrfToken: string,
) {
  return sendJson(
    z.strictObject({ items: z.array(summary).max(12), more: z.boolean() }),
    base + '/program-choices',
    {
      method: 'POST',
      body: { term, page, classification: classificationCriteria(groups) },
      csrfToken,
    },
  )
}
export const readDefaults = () => getJson(stored, defaults)
export const originalDefaults = (id: string) =>
  getJson(
    receipt.refine((r) => r.operation_id === id),
    defaults + '/' + z.uuid().parse(id),
  )

export function saveDefaults(value: Defaults, operation: string, csrfToken: string) {
  const requested = choices.parse({
    chat: value.chat.map((item) => item.pin),
    work: value.work.map((item) => item.pin),
  })
  return sendJson(
    receipt.refine(
      (r) =>
        r.operation_id === operation &&
        r.revision === value.revision + 1 &&
        JSON.stringify(r.choices) === JSON.stringify(requested),
    ),
    defaults,
    {
      method: 'PUT',
      csrfToken,
      body: { operation_id: operation, revision: value.revision, ...requested },
    },
  )
}
