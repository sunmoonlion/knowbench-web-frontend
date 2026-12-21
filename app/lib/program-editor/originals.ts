import { z } from 'zod'

export const fileListing = z.strictObject({
  name: z
    .string()
    .regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/)
    .refine(
      (name) =>
        !name.endsWith('.') && !name.includes('..') && name.toLowerCase() !== 'arguments.json',
    ),
  version: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/),
  bytes: z.int().positive().max(524288),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
})

const destination = z.strictObject({
  call_id: z.uuid(),
  session_id: z.uuid(),
  key: z.string().min(1),
  file: fileListing,
  purpose: z.literal('personal_program_trial'),
  workspace: z.uuid(),
  workspace_revision: z.uuid(),
  retention_minutes: z.literal(30),
})

export const originalTarget = z.union([
  destination.extend({ site: z.string().startsWith('https://'), path: z.string().startsWith('/') }),
  destination
    .extend({
      device_id: z.uuidv4(),
      account: z.string().min(1),
      location: z.enum(['local_desktop', 'local_browser']),
      source: z.string().min(1),
      application_version: z.string().min(1).nullable(),
    })
    .refine((t) =>
      t.location === 'local_browser'
        ? t.source.startsWith('https://') && t.application_version === null
        : t.source.endsWith('.exe') && !!t.application_version,
    ),
])

export const originalPin = z.strictObject({
  target: originalTarget,
  basis: z.string().regex(/^[a-f0-9]{64}$/),
  expires_at: z.iso.datetime({ offset: true }),
})
const instant = z.iso.datetime({ offset: true }).nullable()
export const programFile = fileListing.extend({
  call_id: z.uuid(),
  workspace: z.uuid(),
  workspace_revision: z.uuid(),
  expires_at: z.iso.datetime({ offset: true }),
})
export const programFileReceipt = programFile
  .extend({
    program_received_at: instant,
    cleared_at: instant,
  })
  .refine((row) => !row.program_received_at || !!row.cleared_at)
export const programFileOffer = programFile.extend({ basis: originalPin.shape.basis })
export const originalRef = programFileOffer.pick({ call_id: true, basis: true })
export type ProgramFile = z.infer<typeof programFile>
export type ProgramFileReceipt = z.infer<typeof programFileReceipt>
export type FileOffer = z.infer<typeof programFileOffer>
export const trialOriginal = originalPin
  .extend({ program_received_at: instant, cleared_at: instant })
  .refine((row) => !row.program_received_at || !!row.cleared_at)
export type OriginalPin = z.infer<typeof originalPin>
export type OriginalRef = z.infer<typeof originalRef>
export type OriginalPage = { items: OriginalPin[]; after: string | null }
export type TrialOriginal = z.infer<typeof trialOriginal>

export function sameOriginals(refs: OriginalRef[] = [], pins: OriginalPin[] = []) {
  return (
    refs.length === pins.length &&
    new Set(pins.map((p) => p.target.call_id)).size === pins.length &&
    pins.every((p) => refs.some((r) => r.basis === p.basis && r.call_id === p.target.call_id))
  )
}
