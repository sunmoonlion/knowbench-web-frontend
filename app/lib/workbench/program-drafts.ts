import { z } from 'zod'
import { getJson, sendJson } from './http'
import { launch, sameLaunch } from './program-launch'
import { programTarget, registeredProgram, type ProgramTarget } from './method-skill-center'

const root = '/api/workbench/method-skill-center/program-drafts'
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
const summary = header.extend({
  name: fields.shape.name,
  origin_version: z.int().positive().nullable(),
})
const snapshot = header
  .extend({
    origin: programTarget.nullable(),
    latest: programTarget.nullable(),
    stamp: z.string().regex(/^[a-f0-9]{64}$/),
    fields: fields.nullable(),
    operation_id: z.uuid().nullable(),
    saved: registeredProgram.nullable(),
  })
  .refine((row) =>
    row.operation_id
      ? row.fields === null &&
        row.latest === null &&
        (!row.saved ||
          (row.saved.version === (row.origin?.version ?? 0) + 1 &&
            (!row.origin || row.origin.source_id === row.saved.source_id)))
      : !!row.fields &&
        !row.saved &&
        (row.origin
          ? row.latest?.source_id === row.origin.source_id &&
            row.latest.version >= row.origin.version
          : row.latest === null),
  )
export type ProgramFields = z.infer<typeof fields>
export type ProgramDraft = z.infer<typeof snapshot>
export type DraftSummary = z.infer<typeof summary>
export type DraftAction = 'register' | 'discard'
export function sameTarget(a: ProgramTarget | null, b: ProgramTarget | null) {
  return a?.source_id === b?.source_id && a?.version === b?.version && a?.digest === b?.digest
}
export function sameFields(a: ProgramFields | null, b: ProgramFields | null) {
  return (
    a === b ||
    (!!a &&
      !!b &&
      a.content === b.content &&
      a.filename === b.filename &&
      sameLaunch(a.launch, b.launch) &&
      a.manual.join() === b.manual.join() &&
      detail.options.every((key) => a[key] === b[key]))
  )
}
export function listDrafts(after?: DraftSummary) {
  const query = after
    ? '?' + new URLSearchParams({ before: after.updated_at, after: after.draft_id })
    : ''
  return getJson(
    z.strictObject({ items: z.array(summary).max(10), more: z.boolean() }),
    root + query,
  )
}
export function readDraft(id: string) {
  return getJson(
    snapshot.refine((row) => row.draft_id === id),
    root + '/' + id,
  )
}
export function writeDraft(
  id: string,
  revision: number,
  origin: ProgramTarget | null,
  fields: ProgramFields,
  csrfToken: string,
) {
  return sendJson(
    snapshot.refine(
      (row) =>
        row.draft_id === id &&
        row.revision === revision + 1 &&
        sameTarget(row.origin, origin) &&
        sameFields(row.fields, fields),
    ),
    root + '/' + id,
    { csrfToken, method: 'PUT', body: { revision, origin, fields } },
  )
}
export function decideDraft(
  draft: ProgramDraft,
  action: DraftAction,
  operation_id: string,
  csrfToken: string,
) {
  const { draft_id, revision, stamp } = draft
  return sendJson(
    snapshot.refine(
      (row) =>
        row.draft_id === draft_id &&
        row.revision === revision &&
        row.stamp === stamp &&
        row.operation_id === operation_id &&
        sameTarget(row.origin, draft.origin) &&
        (action === 'register') === !!row.saved,
    ),
    root + '/' + draft_id + '/decisions',
    { csrfToken, body: { action, operation_id, revision, stamp } },
  )
}
