import { z } from 'zod'
import { personalOffer, turnReceipt } from '@/lib/program-editor/bounded-turn'
import { importPath, skillImports } from './capabilities'
import { getJson, sendJson } from './http'

const digest = z.string().regex(/^[a-f0-9]{64}$/)
const line = z.int().positive()
const scope = z.strictObject({ path: z.string(), digest, first_line: line, last_line: line })
const proposal = z.strictObject({
  line,
  resource: z.string(),
  purpose: z.string(),
  quote: z.string(),
})
const receipt = turnReceipt
  .extend({
    preview_id: z.uuid(),
    target: scope,
    state: z.enum(['queued', 'processing', 'failed', 'unconfirmed', 'ready']),
    current: z.boolean(),
    suggestions: z.array(proposal).max(10),
    proof: digest.nullable(),
  })
  .refine((r) => {
    const ready = r.current && r.state === 'ready'
    return (
      (!ready || r.meter === 'measured') &&
      ready === !!r.proof &&
      (ready || r.suggestions.length === 0) &&
      r.suggestions.every((s) => s.line >= r.target.first_line && s.line <= r.target.last_line)
    )
  })
const offer = personalOffer.extend({ material: z.record(z.string(), z.string()) })
export type SkillScope = z.infer<typeof scope>
export type SkillQuote = z.infer<typeof offer>
export type SkillReceipt = z.infer<typeof receipt>
export type Adoption = Pick<
  NonNullable<import('./capabilities').SkillConfirmation['adoptions']>[number],
  'index' | 'proof' | 'operation_id'
>
const suggestions = (preview: string) => importPath(preview) + '/suggestions'

export function releaseLines(source: string, first: number, last: number) {
  const lines = source.replace(/\r\n?/g, '\n').split('\n')
  if (
    !Number.isSafeInteger(first) ||
    !Number.isSafeInteger(last) ||
    first < 1 ||
    last < first ||
    last - first >= 40 ||
    last > lines.length
  )
    return
  const selected = lines.slice(first - 1, last)
  if (Array.from(selected.join('\n')).length > 4000) return
  const material: Record<string, string> = {}
  selected.forEach((text, i) => {
    if (text.trim()) material[String(i + first)] = text
  })
  return Object.keys(material).length ? material : undefined
}

export function belongs(
  r: SkillReceipt,
  preview: string,
  item: { path: string; digest: string; instructions: string },
) {
  const material = releaseLines(item.instructions, r.target.first_line, r.target.last_line)
  return (
    r.preview_id === preview &&
    item.path === r.target.path &&
    item.digest === r.target.digest &&
    r.suggestions.every((s) => material?.[s.line] === s.quote)
  )
}

export function reviewSkill(
  preview: string,
  body: SkillScope,
  material: Record<string, string>,
  csrfToken: string,
) {
  const same = offer.refine(
    (r) =>
      Object.keys(material).length === Object.keys(r.material).length &&
      Object.entries(material).every(([n, line]) => r.material[n] === line),
  )
  return sendJson(
    z.union([
      same,
      receipt.refine(
        (r) =>
          r.preview_id === preview &&
          Object.entries(body).every(([k, v]) => r.target[k as keyof SkillScope] === v),
      ),
    ]),
    suggestions(preview) + '/review',
    { body, csrfToken },
  )
}

export function approveSkill(
  preview: string,
  body: SkillScope,
  basis: string,
  operation_id: string,
  csrfToken: string,
) {
  return sendJson(
    receipt.refine(
      (r) =>
        r.operation_id === operation_id &&
        r.preview_id === preview &&
        Object.entries(body).every(([k, v]) => r.target[k as keyof SkillScope] === v),
    ),
    suggestions(preview),
    { body: { ...body, basis, operation_id }, csrfToken },
  )
}

export function originalSkillRequest(query: {
  operation?: string
  before?: string
  preview_id?: string
}) {
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries(query)) if (v) params.set(k, v)
  const original = receipt.refine(
    (r) =>
      (!query.operation || query.operation === r.operation_id) &&
      (!query.preview_id || query.preview_id === r.preview_id),
  )
  return getJson(original.nullable(), skillImports + '/suggestions/receipts?' + params)
}
