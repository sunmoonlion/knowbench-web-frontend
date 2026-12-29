import { z } from 'zod'
import { programTarget, type ProgramTarget } from '@/lib/program-editor/sources'
import { getJson } from './http'

const positive = z.number().int().positive()
const item = z.strictObject({
  kind: z.enum(['session', 'tool', 'expert', 'skill']),
  id: z.uuid(),
  title: z.string(),
  version: z.string().nullable(),
  via: z.string().nullable(),
  via_kind: z.enum(['tool', 'expert', 'skill']).nullable(),
  via_version: z.string().nullable(),
  via_id: z.uuid().nullable(),
  defaults: z.array(z.enum(['chat', 'work'])).max(2),
  session_kind: z.enum(['chat', 'work']).nullable(),
  skill_uses: z
    .array(
      z.strictObject({
        entry: z.string().nullable(),
        purpose: z.string(),
        trigger: z.string().nullable(),
      }),
    )
    .max(30),
  program_scope: z.enum(['turn', 'session']).nullable(),
  project_id: z.uuid().nullable(),
})
export type ProgramReference = z.infer<typeof item>
const same = (s: ProgramTarget, p: ProgramTarget) =>
  s.source_id === p.source_id && s.version === p.version && s.digest === p.digest
const path = (s: ProgramTarget) =>
  `/api/workbench/method-skill-center/sources/${encodeURIComponent(s.source_id)}/${s.version}`

export function programReferences(s: ProgramTarget, page: number, revision?: string) {
  const params = new URLSearchParams({ digest: s.digest, page: String(page) })
  if (revision) params.set('revision', revision)
  return getJson(
    programTarget
      .extend({
        total: z.number().int().nonnegative(),
        revision: z.string().regex(/^[a-f0-9]{64}$/),
        page: positive,
        items: z.array(item).max(12),
        presets: z.array(z.enum(['chat', 'work'])),
      })
      .refine(
        (r) =>
          same(r, s) &&
          r.page === page &&
          (!revision || revision === r.revision) &&
          r.items.length === Math.min(12, r.total - (page - 1) * 12),
      ),
    path(s) + '/references?' + params,
  )
}

export function draftReferences(s: ProgramTarget, after: string | null) {
  const params = new URLSearchParams({ digest: s.digest })
  if (after) params.set('after', after)
  return getJson(
    programTarget
      .extend({
        items: z
          .array(
            z.strictObject({
              method_id: z.uuid(),
              title: z.string().max(160),
              revision: z.number().int().nonnegative(),
            }),
          )
          .max(12),
        after: z.uuid().nullable(),
      })
      .refine(
        (r) =>
          same(r, s) &&
          (!r.after || (r.items.length === 12 && r.items.at(-1)?.method_id === r.after)) &&
          r.items.every((d, i) => d.method_id > (r.items[i - 1]?.method_id ?? after ?? '')),
      ),
    path(s) + '/draft-references?' + params,
  )
}
