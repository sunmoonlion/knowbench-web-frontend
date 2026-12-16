import { z } from 'zod'
import { getJson, seg } from '@/lib/workbench/http'

const artifact = z.object({
  id: z.uuid(),
  version: z.number().int().positive(),
  digest: z.string(),
})
const round = z.object({
  request: z.object({
    role: z.array(z.string()),
    attempt_id: z.uuid().nullable(),
    version: z.number().int().positive(),
  }),
  receipts: z.array(
    z.object({
      state: z.string(),
      artifacts: z.array(artifact),
      executor: z.object({ model: z.string().optional(), reported_model: z.string().optional() }),
      cost: z.string().nullable(),
      cost_pending: z.boolean(),
    }),
  ),
  late: z.array(z.object({ status: z.string(), operation_call_id: z.uuid() })),
})
const parent = z.object({
  parent_call_id: z.uuid(),
  missing: z.array(z.array(z.string())),
  children: z.array(
    z.object({
      child_call_id: z.uuid(),
      rounds: z.array(round),
      state: z.string(),
    }),
  ),
})
const view = z.object({ parents: z.array(parent) })
export const readHandoffs = (task: string) =>
  getJson(view, `/api/workbench/tasks/${seg(task)}/handoffs`)
