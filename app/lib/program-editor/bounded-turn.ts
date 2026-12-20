import { z } from 'zod'

const price = {
  model: z.string(),
  provider: z.string(),
  maximum: z.string(),
  currency: z.literal('CNY'),
}
export const personalOffer = z.strictObject({
  ...price,
  basis: z.string().regex(/^[a-f0-9]{64}$/),
  role: z.literal('executor'),
  version: z.string(),
  connection: z.string(),
  destination: z.string(),
  price_as_of: z.string(),
  payer: z.literal('personal_external'),
})
export const turnReceipt = z.strictObject({
  ...price,
  revision: z.int().positive(),
  operation_id: z.uuid(),
  task_id: z.uuid(),
  attempt_id: z.uuid().nullable(),
  meter: z.enum(['not_called', 'pending', 'measured']),
  estimated: z.string().nullable(),
  tokens: z.record(z.string(), z.int().nonnegative()).nullable(),
  request_time: z.iso.datetime({ offset: true }),
})
