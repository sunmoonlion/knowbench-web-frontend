import { z } from 'zod'
import { formalMethodReferenceSchema } from './formal-method-reference'
import { accessRequirementSchema, callSchema, capabilityCallStatusSchema } from './capabilities'
import { getJson, seg, WorkbenchError } from './http'

const jsonObject = z.record(z.string(), z.json())
export { formalMethodReferenceSchema } from './formal-method-reference'
const slot = z
  .object({
    description: z.string(),
    schema: jsonObject,
    required: z.boolean(),
    meaning: z.record(z.string(), z.string()),
    on_missing: z.enum(['pause', 'fail', 'omit']),
  })
  .strict()
export const formalMethodCatalogItemSchema = z
  .object({
    reference: formalMethodReferenceSchema,
    title: z.string(),
    purpose: z.string(),
    inputs: z.record(z.string(), slot),
    outputs: z.record(z.string(), slot),
    access_requirements: z.array(accessRequirementSchema),
    connection_preview: z
      .object({
        complete: z.boolean(),
        services: z.array(
          z
            .object({
              url: z.string(),
              capability_ref: z.string(),
              version: z.string(),
              required: z.boolean(),
            })
            .strict(),
        ),
      })
      .strict()
      .nullish(),
    uncovered: z.array(
      z.object({ scenario: z.string(), reason: z.string(), scope: z.string() }).strict(),
    ),
    available: z.boolean(),
    issue: z.string().nullable(),
  })
  .strict()
export const formalMethodInvocationSchema = z
  .object({
    request_id: z.uuid(),
    method_call_id: z.uuid(),
    reference: formalMethodReferenceSchema,
    title: z.string(),
    status: capabilityCallStatusSchema,
    call: callSchema,
    outputs: jsonObject.nullable(),
    detail: z.string(),
  })
  .strict()
  .refine(
    (value) =>
      value.call.detail.execution_kind === 'formal_method_model' &&
      value.method_call_id !== value.call.id &&
      formalReferenceKey(value.call.detail.reference) === formalReferenceKey(value.reference) &&
      value.call.detail.method_title === value.title &&
      (value.status === value.call.status ||
        (value.status === 'failed' && value.call.status === 'succeeded')) &&
      (value.status === 'succeeded'
        ? value.call.status === 'succeeded' && value.outputs !== null
        : value.outputs === null),
  )
export const formalMethodCatalogSchema = z
  .object({ items: z.array(formalMethodCatalogItemSchema) })
  .strict()
export const formalMethodInvocationsSchema = z
  .object({ calls: z.array(formalMethodInvocationSchema).max(50) })
  .strict()
export type FormalMethodCatalogItem = z.infer<typeof formalMethodCatalogItemSchema>
export type FormalMethodInvocation = z.infer<typeof formalMethodInvocationSchema>
const base = (session: string) => `/api/workbench/sessions/${seg(session)}`
const path = (session: string) => `${base(session)}/formal-method-calls`
export const formalReferenceKey = (reference: FormalMethodCatalogItem['reference']) =>
  `${reference.method_id}:${reference.version}:${reference.digest}`
export async function formalMethodCatalog(session: string) {
  const value = await getJson(formalMethodCatalogSchema, `${base(session)}/formal-methods`)
  if (
    new Set(value.items.map((item) => formalReferenceKey(item.reference))).size !==
    value.items.length
  )
    throw new WorkbenchError('contract_invalid')
  return value.items
}
export async function formalMethodInvocations(session: string) {
  const value = await getJson(formalMethodInvocationsSchema, path(session))
  if (new Set(value.calls.map((call) => call.request_id)).size !== value.calls.length)
    throw new WorkbenchError('contract_invalid')
  if (value.calls.some((c) => c.call.session_id !== session))
    throw new WorkbenchError('contract_invalid')
  return value.calls
}
