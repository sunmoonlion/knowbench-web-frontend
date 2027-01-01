import { z } from 'zod'
import { methodAssignmentSchema } from '@/contracts/specialty'

export const resourceAssignment = methodAssignmentSchema.extend({ operation: z.uuid() })
const affiliation = z.strictObject({
  classification_revision: z.int().positive(),
  service_industries: z.array(z.string().min(1)),
  specialties: z.array(z.string().min(1)),
})
export type ResourceChoice = z.infer<typeof affiliation>
const draftChoice = { classification: affiliation.optional() }

const file = z.strictObject({ kind: z.literal('script_file') })
const binding = z.strictObject({ field: z.string().max(128), target: z.string().max(100) })
const bindings = z.array(binding).max(100)
const cli = z.strictObject({
  kind: z.literal('cli'),
  input_mode: z.enum(['options', 'file', 'stdin']),
  file_option: z.string().max(80).nullable(),
  bindings,
  result: z.enum(['json_stdout', 'result_file']),
})
const fn = z.strictObject({
  kind: z.literal('function'),
  name: z.string().max(100),
  bindings,
  result_field: z.string().max(128).nullable(),
})

export const launch = z.discriminatedUnion('kind', [
  file.extend(draftChoice),
  cli.extend(draftChoice),
  fn.extend(draftChoice),
])
export type Launch = z.infer<typeof launch>
const path = z.string().min(1).max(200)
const mapping = z.record(z.string(), z.string())
export const entrypoint = z.discriminatedUnion('kind', [
  file.extend({ path }),
  cli.extend({ path, bindings: mapping }),
  fn.extend({ path, bindings: mapping }),
])
export type Entrypoint = z.infer<typeof entrypoint>

export function versionLaunch(entry?: Entrypoint): Launch {
  if (!entry || entry.kind === 'script_file') return { kind: 'script_file' }
  const bindings = Object.entries(entry.bindings).map(([field, target]) => ({ field, target }))
  return entry.kind === 'cli'
    ? {
        kind: entry.kind,
        input_mode: entry.input_mode,
        file_option: entry.file_option,
        bindings,
        result: entry.result,
      }
    : { kind: entry.kind, name: entry.name, bindings, result_field: entry.result_field }
}

export const entryKey = z
  .string()
  .regex(/^(?:script_file|cli|function:[A-Za-z][A-Za-z0-9_]{0,99})$/)
export function launchKey(item: Launch | Entrypoint) {
  return item.kind === 'function' ? 'function:' + item.name : item.kind
}

type Launches = { launch: Launch; alternatives?: Launch[] }

export function draftLaunches(fields: Launches) {
  return [fields.launch, ...(fields.alternatives ?? [])]
}

export function replaceLaunches<T extends Launches>(fields: T, next: Launch[]): T {
  return { ...fields, launch: next[0], alternatives: next.length > 1 ? next.slice(1) : undefined }
}

export function programEntries(contract: { entrypoint: Entrypoint; alternatives?: Entrypoint[] }) {
  return [contract.entrypoint, ...(contract.alternatives ?? [])]
}

// Compare every mapping after parsing so JSON property order is immaterial.
export function sameLaunches(a: Launches, b: Launches) {
  const values = (fields: Launches) => draftLaunches(fields).map((row) => launch.parse(row))
  return a === b || JSON.stringify(values(a)) === JSON.stringify(values(b))
}

export function validLaunches(fields: Launches & { input_schema: string; output_schema: string }) {
  const rows = draftLaunches(fields)
  return (
    new Set(rows.map(launchKey)).size === rows.length &&
    rows.every((row) => validLaunch(row, fields.input_schema, fields.output_schema))
  )
}

export function fieldsOf(schema: string): string[] {
  try {
    const properties = JSON.parse(schema)?.properties
    return properties && typeof properties === 'object' ? Object.keys(properties) : []
  } catch {
    return []
  }
}

export function mappedFields(input: string, kind: 'function' | 'cli') {
  return fieldsOf(input)
    .slice(0, 100)
    .filter((name) => name.length <= 128)
    .map((field) => ({
      field,
      target:
        kind === 'function'
          ? field.slice(0, 100)
          : ('--' + field.replaceAll('_', '-')).slice(0, 80),
    }))
}

const flag = /^--[A-Za-z][A-Za-z0-9_-]{0,78}$/
const identifier = /^[A-Za-z][A-Za-z0-9_]{0,99}$/
export function validLaunch(value: Launch, input: string, output: string) {
  if (value.kind === 'script_file') return true
  if (value.kind === 'function') {
    if (!identifier.test(value.name)) return false
    if (value.result_field !== null) {
      const results = fieldsOf(output)
      if (results.length !== 1 || results[0] !== value.result_field) return false
    }
  } else {
    if (value.input_mode !== 'options')
      return (
        value.bindings.length === 0 &&
        (value.input_mode === 'file'
          ? flag.test(value.file_option ?? '')
          : value.file_option === null)
      )
    if (value.file_option !== null || value.bindings.length > 64) return false
  }
  const inputs = new Set(fieldsOf(input))
  const targets = new Set<string>()
  const pattern = value.kind === 'cli' ? flag : identifier
  for (const { field, target } of value.bindings) {
    if (!inputs.delete(field) || !pattern.test(target) || targets.has(target)) return false
    targets.add(target)
  }
  return inputs.size === 0
}
