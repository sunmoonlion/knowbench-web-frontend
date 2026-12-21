import { z } from 'zod'
import fields from '@/contracts/provider-locks/program-environment.json'
import { entrypoint } from './launch'

export const programEnvironment = z.strictObject({
  runtime: z.literal('python'),
  version: z.string().regex(new RegExp(fields.version.pattern)),
  dependencies: z
    .array(z.string().regex(new RegExp(fields.dependencies.items.pattern)))
    .max(fields.dependencies.maxItems)
    .refine((pins) => {
      const names = pins.map((pin) =>
        pin
          .split('==')[0]
          .toLowerCase()
          .replace(/[-_.]+/g, '-'),
      )
      return new Set(names).size === names.length
    }),
})

export const callerLimit = z.enum(['codex', 'runtime'])
export const programContract = z.strictObject({
  caller_limit: callerLimit.optional(),
  purpose: z.string().min(1).max(1000),
  input_schema: z.record(z.string(), z.unknown()),
  output_schema: z.record(z.string(), z.unknown()),
  entrypoint,
  environment: programEnvironment,
})
export const registeredProgram = z.strictObject({
  source_id: z.uuid(),
  version: z.number().int().positive(),
  kind: z.literal('script'),
  name: z.string(),
  digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  program_contract: programContract.nullable(),
})
export type DirectSource = z.infer<typeof registeredProgram>
export const programState = z.enum(['active', 'disabled', 'withdrawn', 'deleting', 'deleted'])
export const programListing = registeredProgram.extend({
  access: z.union([
    z.literal('owner'),
    z.strictObject({
      reference: z.boolean(),
      trial: z.boolean(),
      expires_at: z.iso.datetime({ offset: true }),
    }),
  ]),
  state: programState,
  unread: z.boolean(),
  recommended: z.boolean(),
  recommendation_basis: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .nullable(),
})
export type ProgramListing = z.infer<typeof programListing>
export const programTarget = registeredProgram.pick({
  source_id: true,
  version: true,
  digest: true,
})
export type ProgramTarget = z.infer<typeof programTarget>
