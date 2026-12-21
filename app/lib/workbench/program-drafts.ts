import { z } from 'zod'
import { getJson, sendJson } from './http'
import { type ProgramTarget } from '@/lib/program-editor/sources'
import {
  summary,
  snapshot,
  sameTarget,
  sameReview,
  sameFields,
  type DraftSummary,
  type ProgramDraft,
  type DraftAction,
  type ProgramFields,
} from '@/lib/program-editor/drafts'

const root = '/api/workbench/method-skill-center/program-drafts'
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
  compared: ProgramDraft['compared'],
) {
  return sendJson(
    snapshot.refine(
      (row) =>
        row.draft_id === id &&
        row.revision === revision + 1 &&
        sameTarget(row.origin, origin) &&
        sameReview(row.compared, compared) &&
        sameFields(row.fields, fields),
    ),
    root + '/' + id,
    { csrfToken, method: 'PUT', body: { revision, origin, fields, compared } },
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
        sameReview(row.compared, draft.compared) &&
        (action === 'register') === !!row.saved,
    ),
    root + '/' + draft_id + '/decisions',
    { csrfToken, body: { action, operation_id, revision, stamp } },
  )
}
