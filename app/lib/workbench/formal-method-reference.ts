import { z } from 'zod'

export const formalMethodReferenceSchema = z
  .object({
    method_id: z.uuid(),
    version: z.number().int().min(1),
    digest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  })
  .strict()

export type MethodReference = z.infer<typeof formalMethodReferenceSchema>

export const formalMethodSelectionsSchema = z
  .array(formalMethodReferenceSchema)
  .max(20)
  .refine((refs) => new Set(refs.map((ref) => ref.method_id)).size === refs.length)

// Keep the public version separate from the question in the local URL fragment.
export function readMethod(value: string | null) {
  if (!value) return undefined
  try {
    return formalMethodReferenceSchema.safeParse(JSON.parse(value)).data
  } catch {
    return undefined
  }
}

export function methodSelectors(params: URLSearchParams): Record<string, string> {
  const values = params.getAll('formal_method')
  if (['methodId', 'methodVersion', 'methodDigest'].some((key) => params.has(key)))
    throw Error('Unexpected version selector')
  if (!values.length) return {}
  const pin = values.length === 1 && readMethod(values[0])
  if (!pin) throw Error('Invalid method version')
  return { methodId: pin.method_id, methodVersion: String(pin.version), methodDigest: pin.digest }
}

export function methodFilters(selectors: Record<string, string>) {
  const { methodId, methodVersion, methodDigest, ...rest } = selectors
  const params = new URLSearchParams(rest)
  if (methodId !== undefined || methodVersion !== undefined || methodDigest !== undefined) {
    const pin = formalMethodReferenceSchema.parse({
      method_id: methodId,
      version: Number(methodVersion),
      digest: methodDigest,
    })
    if (String(pin.version) !== methodVersion) throw Error('Invalid method version')
    params.set('formal_method', JSON.stringify(pin))
  }
  return params.toString()
}
