import { z } from 'zod'
import { sendJson } from './http'
import { detail, type ProgramFields, type Detail } from './program-drafts'

const port = z.strictObject({
  name: z.string().min(1).max(120),
  required: z.boolean(),
  kind: z.enum(['integer', 'string', 'date', 'array', 'object', 'number', 'boolean', 'unknown']),
  unit: z.string().max(40).nullable(),
})
const inspection = z.strictObject({
  candidate_id: z.uuid(),
  revision: z.int().nonnegative(),
  digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  status: z.enum(['parsed', 'invalid', 'limit', 'unsupported']),
  line: z.int().nullable(),
  name: z.string().max(200).nullable(),
  purpose: z.string().max(1000).nullable(),
  description_from: z.enum(['docstring', 'comment']).nullable(),
  entrypoint: z.string().max(200).nullable(),
  python_version: z.string().max(64).nullable(),
  version_from: z.enum(['platform', 'declaration']).nullable(),
  dependencies: z.array(z.string()).max(64),
  missing: z.array(z.string()).max(64),
  inputs: z.array(port).max(100),
  outputs: z.array(port).max(100),
  cli: z.array(z.string()).max(64),
  function: z.string().nullable(),
  notices: z.array(
    z.enum([
      'network',
      'transfer',
      'environment',
      'files',
      'process',
      'dynamic',
      'mapping',
      'dependency',
      'runtime',
      'entry',
      'result',
      'unknown_type',
    ]),
  ),
})
export type Inspection = z.infer<typeof inspection>
export async function inspectProgram(
  content: string,
  filename: string | null,
  revision: number,
  csrfToken: string,
  signal: AbortSignal,
) {
  const candidate_id = crypto.randomUUID()
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(content))
  const digest =
    'sha256:' + Array.from(new Uint8Array(bytes), (x) => x.toString(16).padStart(2, '0')).join('')
  return sendJson(
    inspection.refine(
      (r) => r.candidate_id === candidate_id && r.revision === revision && r.digest === digest,
    ),
    '/api/workbench/method-skill-center/program-inspections',
    { csrfToken, signal, body: { candidate_id, revision, content, filename } },
  )
}

export function schema(ports: Inspection['inputs']) {
  const properties = Object.fromEntries(
    ports.map(({ name, kind, unit }) => [
      name,
      {
        ...(kind === 'date'
          ? { type: 'string', format: 'date' }
          : kind === 'unknown'
            ? {}
            : { type: kind }),
        ...(unit ? { 'x-unit': unit } : {}),
      },
    ]),
  )
  const required = ports.filter((p) => p.required).map((p) => p.name)
  return JSON.stringify(
    {
      type: 'object',
      properties,
      ...(required.length ? { required } : {}),
      additionalProperties: false,
    },
    null,
    2,
  )
}

export function suggestions(row: Inspection): Record<Detail, string> {
  return {
    name: row.name ?? '',
    purpose: row.purpose ?? '',
    entrypoint_path: row.entrypoint ?? '',
    python_version: row.python_version ?? '',
    dependencies: row.dependencies.join('\n'),
    input_schema: schema(row.inputs),
    output_schema: schema(row.outputs),
  }
}

export function fillDetails(current: ProgramFields, row: Inspection) {
  if (row.status !== 'parsed') return current
  const proposed = suggestions(row)
  const next = { ...current }
  for (const key of detail.options) {
    if (!current.manual.includes(key)) next[key] = proposed[key]
  }
  return next
}
