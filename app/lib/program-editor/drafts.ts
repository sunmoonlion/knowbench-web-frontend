import { z } from 'zod'
import { launch, launchKey, programEntries, resourceAssignment, sameLaunches } from './launch'
import { callerLimit, programTarget, registeredProgram, type ProgramTarget } from './sources'

export const detail = z.enum([
  'name',
  'purpose',
  'entrypoint_path',
  'python_version',
  'input_schema',
  'output_schema',
  'dependencies',
])
export type Detail = z.infer<typeof detail>
export const filename = z
  .string()
  .min(1)
  .max(200)
  .refine(
    (name) =>
      !/[:/\\]/.test(name) &&
      Array.from(name).every((char) => char.charCodeAt(0) >= 32 && char.charCodeAt(0) !== 127),
  )
const fields = z.strictObject({
  launch,
  alternatives: z.array(launch).min(1).max(15).optional(),
  caller_limit: callerLimit.optional(),
  filename: filename.nullable(),
  manual: z
    .array(detail)
    .max(7)
    .refine((keys) => new Set(keys).size === keys.length),
  name: z.string().max(200),
  content: z.string(),
  purpose: z.string().max(1000),
  input_schema: z.string(),
  output_schema: z.string(),
  entrypoint_path: z.string().max(200),
  python_version: z.string(),
  dependencies: z.string(),
})
const header = z.strictObject({
  draft_id: z.uuid(),
  revision: z.int().positive(),
  updated_at: z.iso.datetime({ offset: true }),
})
export const summary = header.extend({
  name: fields.shape.name,
  origin_version: z.int().positive().nullable(),
})
const head = programTarget.extend({ removed: z.boolean() })
export type DraftHead = z.infer<typeof head>
export const snapshot = header
  .extend({
    origin: programTarget.nullable(),
    latest: head.nullable(),
    compared: head.nullable(),
    stamp: z.string().regex(/^[a-f0-9]{64}$/),
    fields: fields.nullable(),
    operation_id: z.uuid().nullable(),
    saved: registeredProgram.nullable(),
    classifications: z.record(z.string().min(1), resourceAssignment).optional(),
  })
  .refine((row) => {
    if (
      row.compared &&
      (!row.origin ||
        row.compared.source_id !== row.origin.source_id ||
        row.compared.version <= row.origin.version)
    )
      return false
    if (row.classifications) {
      const contract = row.saved?.program_contract
      if (!contract || !row.operation_id) return false
      const entries = programEntries(contract)
      const keys = new Set(
        entries.map((entry) => (entries.length === 1 ? entry.path : launchKey(entry))),
      )
      const choices = Object.entries(row.classifications)
      if (
        !choices.length ||
        new Set(choices.map(([, a]) => a.operation)).size !== choices.length ||
        choices.some(([key, a]) => !keys.has(key) || a.revision !== 1)
      )
        return false
    }
    const reviewed = row.compared ?? row.origin
    return row.operation_id
      ? row.fields === null &&
          row.latest === null &&
          (!row.saved ||
            (row.saved.version === (reviewed?.version ?? 0) + 1 &&
              (!row.origin || row.origin.source_id === row.saved.source_id)))
      : !!row.fields &&
          !row.saved &&
          (reviewed
            ? row.latest?.source_id === reviewed.source_id &&
              (row.latest.version > reviewed.version || sameTarget(row.latest, reviewed))
            : row.latest === null)
  })
export type ProgramFields = z.infer<typeof fields>
export type ProgramDraft = z.infer<typeof snapshot>
export type DraftSummary = z.infer<typeof summary>
export type DraftAction = 'register' | 'discard'
export function sameTarget(a: ProgramTarget | null, b: ProgramTarget | null) {
  return a?.source_id === b?.source_id && a?.version === b?.version && a?.digest === b?.digest
}
export function sameReview(a: DraftHead | null, b: DraftHead | null) {
  return sameTarget(a, b) && a?.removed === b?.removed
}
export function reviewed(row: ProgramDraft, compared = row.compared) {
  return sameReview(compared ?? (row.origin && { ...row.origin, removed: false }), row.latest)
}
export function sameFields(a: ProgramFields | null, b: ProgramFields | null) {
  return (
    a === b ||
    (!!a &&
      !!b &&
      a.content === b.content &&
      a.filename === b.filename &&
      a.caller_limit === b.caller_limit &&
      sameLaunches(a, b) &&
      a.manual.join() === b.manual.join() &&
      detail.options.every((key) => a[key] === b[key]))
  )
}
