import { z } from 'zod'
import { getJson, sendJson } from './http'
import { programState, type DirectSource } from './method-skill-center'

const base = '/api/workbench/method-skill-center'
const decision = base + '/program-controls'
const action = z.enum(['disable', 'resume', 'withdraw', 'delete'])
export type ProgramAction = z.infer<typeof action>
const count = z.number().int().nonnegative()
const target = z.strictObject({
  source_id: z.uuid(),
  version: z.number().int().positive(),
  digest: z.string().regex(/^sha256:[0-9a-f]{64}$/),
  revision: count,
  state: programState,
})
const receipt = target
  .extend({
    operation_id: z.uuid(),
    action: z.union([
      action,
      z.enum(['suspend', 'reopen', 'suspend_environment', 'reopen_environment']),
    ]),
    changed_at: z.iso.datetime({ offset: true }),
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
  impact: z.strictObject({
    frozen: count,
    guaranteed: count,
    tasks: count,
    calls: count,
    unsettled: count,
    requests: count,
    unverified: z.boolean(),
  }),
})
export type ProgramControl = z.infer<typeof control>

type Pin = Pick<DirectSource, 'source_id' | 'version' | 'digest'>
const same = (s: Pin, row: Pin) =>
  s.source_id === row.source_id && s.version === row.version && s.digest === row.digest
const issued = (s: Pin, id: string) =>
  receipt.refine((row) => same(s, row) && row.operation_id === id)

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
