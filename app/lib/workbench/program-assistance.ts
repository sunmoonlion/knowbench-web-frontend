import { z } from 'zod'
import { getJson, sendJson } from './http'
import {
  offer,
  permissionReply,
  type PermissionCommand,
  receipt,
  type AssistanceReceipt,
  type AssistanceRequest,
} from '@/lib/program-editor/assistance'
import type { ProgramDraft } from '@/lib/program-editor/drafts'
const forDraft = (id: string) =>
  '/api/workbench/method-skill-center/program-drafts/' + encodeURIComponent(id) + '/assistance'
const original = (id: string, operation?: string) =>
  receipt.refine((r) => r.draft_id === id && (!operation || r.operation_id === operation))

export function explanationPermission(id: string, body: PermissionCommand, csrfToken: string) {
  return sendJson(permissionReply(id, body), forDraft(id) + '/explanation', { body, csrfToken })
}

export function reviewAssistance(id: string, body: AssistanceRequest, csrfToken: string) {
  return sendJson(
    z.union([
      offer.refine((r) => r.material.action === body.action),
      original(id).refine((r) => r.revision === body.revision && r.action === body.action),
    ]),
    forDraft(id) + '/review',
    { body, csrfToken },
  )
}
export function authorizeAssistance(
  id: string,
  body: AssistanceRequest,
  basis: string,
  operation_id: string,
  csrfToken: string,
) {
  return sendJson(
    original(id, operation_id).refine(
      (r) => r.revision === body.revision && r.action === body.action,
    ),
    forDraft(id),
    { body: { ...body, basis, operation_id }, csrfToken },
  )
}
export function readAssistance(
  id: string,
  position: { operation: string } | { before: string } | null,
) {
  const url = forDraft(id)
  if (position && 'operation' in position)
    return getJson(original(id, position.operation), url + '?' + new URLSearchParams(position))
  return getJson(
    original(id).nullable(),
    url + (position ? '?' + new URLSearchParams(position) : ''),
  )
}
export function decideAssistance(
  draft: ProgramDraft,
  row: AssistanceReceipt,
  action: 'adopt' | 'dismiss',
  decision_id: string,
  csrfToken: string,
) {
  const { draft_id, stamp, revision } = draft
  return sendJson(
    original(draft_id, row.operation_id).refine(
      (r) =>
        r.decision_id === decision_id && r.state === (action === 'adopt' ? 'adopted' : 'dismissed'),
    ),
    forDraft(draft_id) + '/' + row.operation_id + '/decisions',
    {
      body: { stamp, revision, action, decision_id, proposal_digest: row.proposal_digest },
      csrfToken,
    },
  )
}
