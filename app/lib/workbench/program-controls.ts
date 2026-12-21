import { z } from 'zod'
import { getJson, sendJson } from './http'
import { programState, programTarget, type DirectSource } from '@/lib/program-editor/sources'

const base = '/api/workbench/method-skill-center'
const decision = base + '/program-controls'
const action = z.enum(['disable', 'resume', 'withdraw', 'delete'])
export type ProgramAction = z.infer<typeof action>
const count = z.number().int().nonnegative()
const target = programTarget.extend({
  revision: count,
  state: programState,
})
const impact = z.strictObject({
  frozen: count,
  guaranteed: count,
  tasks: count,
  calls: count,
  unsettled: count,
  requests: count,
  unverified: z.boolean(),
  uses: z
    .strictObject({
      workshop: count.nullable(),
      drafts: count,
      trials: count,
      retention: count,
      skill_editions: count,
      experts: count.nullable(),
      sessions: count.nullable(),
      discovery: z.array(z.enum(['chat', 'work'])),
      presets: z.array(z.enum(['chat', 'work'])).nullable(),
      registration: z.enum(['active', 'disabled', 'withdrawn', 'unavailable']),
    })
    .nullable(),
})
const receipt = target
  .extend({
    operation_id: z.uuid(),
    action: z.union([
      action,
      z.enum(['suspend', 'reopen', 'suspend_environment', 'reopen_environment']),
    ]),
    changed_at: z.iso.datetime({ offset: true }),
    impact: impact.nullable(),
  })
  .refine(
    (row) => (row.action === 'delete') === (row.state === 'deleting' || row.state === 'deleted'),
  )
export type ProgramReceipt = z.infer<typeof receipt>
const control = target.extend({
  suspended: z.boolean(),
  environment_suspended: z.boolean(),
  allowed: z.array(action),
  deletion_blocks: z.array(
    z.enum([
      'drafts',
      'workshop',
      'program_choices',
      'skill_editions',
      'frozen',
      'trials',
      'tasks',
      'calls',
      'unsettled',
      'requests',
      'retention',
      'unverified',
    ]),
  ),
  latest: receipt.nullable(),
  unread: z.boolean(),
  impact_digest: z.string().regex(/^[a-f0-9]{64}$/),
  impact,
})
export type ProgramControl = z.infer<typeof control>

type Pin = Pick<DirectSource, 'source_id' | 'version' | 'digest'>
const same = (s: Pin, row: Pin) =>
  s.source_id === row.source_id && s.version === row.version && s.digest === row.digest
const issued = (s: Pin, id: string) =>
  receipt.refine((row) => same(s, row) && row.operation_id === id)

const recommendations = base + '/program-recommendations'
const recommendation = programTarget.extend({
  operation_id: z.uuid(),
  basis: z.string().regex(/^[a-f0-9]{64}$/),
  recommend: z.boolean(),
  generation: z.number().int().positive(),
  decided_at: z.iso.datetime({ offset: true }),
})

export function recommendProgram(
  source: Pin,
  basis: string,
  recommend: boolean,
  operation: string,
  csrfToken: string,
) {
  const { source_id, version, digest } = source
  return sendJson(
    recommendation.refine(
      (row) =>
        same(source, row) &&
        row.operation_id === operation &&
        row.basis === basis &&
        row.recommend === recommend,
    ),
    recommendations,
    {
      method: 'POST',
      csrfToken,
      body: { source_id, version, digest, basis, recommend, operation_id: operation },
    },
  )
}

export function readRecommendation(source: string, operation: string) {
  return getJson(
    recommendation.refine((row) => row.source_id === source && row.operation_id === operation),
    recommendations + '/' + z.uuid().parse(operation),
  )
}

export function reviewProgram(source: Pin) {
  return getJson(
    control.refine(
      (row) =>
        same(source, row) &&
        !(row.allowed.includes('delete') && row.deletion_blocks.length) &&
        (!(row.state === 'deleting' || row.state === 'deleted') ||
          (row.allowed.length === 0 && row.latest?.action === 'delete')) &&
        (!(row.suspended || row.environment_suspended) ||
          (row.state !== 'active' && !row.allowed.includes('resume'))) &&
        (!row.latest ||
          (same(source, row.latest) &&
            row.revision === row.latest.revision &&
            row.state === row.latest.state)),
    ),
    `${base}/sources/${source.source_id}/${source.version}/control?digest=${encodeURIComponent(source.digest)}`,
  )
}

export function controlProgram(
  view: ProgramControl,
  act: ProgramAction,
  id: string,
  csrfToken: string,
) {
  const { source_id, version, digest, impact_digest, revision } = view
  return sendJson(
    issued(view, id).refine((row) => row.action === act && row.revision === revision + 1),
    decision,
    {
      method: 'POST',
      csrfToken,
      body: { source_id, version, digest, impact_digest, revision, action: act, operation_id: id },
    },
  )
}

export function readProgramReceipt(s: Pin, id: string) {
  return getJson(issued(s, id), decision + '/' + z.uuid().parse(id))
}

export function seeProgramReceipt(r: ProgramReceipt, csrfToken: string) {
  return sendJson(issued(r, r.operation_id), decision + '/' + r.operation_id + '/seen', {
    method: 'POST',
    csrfToken,
    body: {},
  })
}
