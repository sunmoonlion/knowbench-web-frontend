'use client'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import {
  billingReceiptSchema,
  conversationKindSchema,
  executionEvidenceSchema,
} from '@/contracts/workbench-v2'
import { draftTarget } from '@/lib/program-editor/trials'
import { programTarget } from '@/lib/program-editor/sources'
import { useWorkbench } from '@/lib/workbench/context'
import { readReceipt, temporaryReadFailure } from '@/lib/workbench/read-receipt'
import { getJson, seg } from '@/lib/workbench/http'

const uuid = z.uuid()
const conversation = z
  .strictObject({
    receipt: billingReceiptSchema,
    session_id: uuid,
    project_id: uuid.nullable(),
    kind: conversationKindSchema,
    archived: z.boolean(),
    task_id: uuid.nullable(),
    attempt_id: uuid.nullable(),
    step: z.string().nullable(),
    execution: executionEvidenceSchema.nullable(),
  })
  .refine(
    ({ receipt, session_id, execution, kind, project_id }) =>
      (kind === 'chat' || project_id !== null) &&
      (!execution ||
        (execution.session_id === session_id &&
          execution.receipts.some(
            (other) =>
              other.reference === receipt.reference &&
              other.kind === receipt.kind &&
              other.currency === receipt.currency &&
              other.occurred === receipt.occurred,
          ))),
  )

const trial = z.strictObject({
  kind: z.literal('program-trial'),
  receipt: billingReceiptSchema.extend({ kind: z.literal('script') }),
  trial_id: uuid,
  target: z.union([draftTarget, programTarget]),
})
const organization = z.strictObject({
  kind: z.literal('library-organize'),
  operation: uuid,
  receipt: billingReceiptSchema.extend({ kind: z.literal('instruction') }),
})
const usageOriginSchema = z.discriminatedUnion('kind', [conversation, trial, organization])

export function useUsageOrigin(reference: string) {
  const { user } = useWorkbench()
  const valid = !!user?.actorId && z.uuid().safeParse(reference).success
  const client = useQueryClient()
  const key = ['workbench', 'usage-origin', user?.actorId, reference]
  const result = useQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      readReceipt(client, key, () =>
        getJson(
          usageOriginSchema.refine((x) => x.receipt.reference === reference),
          '/api/workbench/usage/' + seg(reference),
          (input, init) => fetch(input, { ...init, cache: 'no-store', signal }),
        ),
      ),
    enabled: valid,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: 'always',
  })
  const data =
    valid && result.isSuccess && !result.isFetching && !result.isPlaceholderData
      ? result.data
      : null
  const lastChecked =
    valid &&
    result.isError &&
    temporaryReadFailure(result.error) &&
    !result.isPlaceholderData &&
    result.data?.receipt.reference === reference
      ? result.dataUpdatedAt
      : null
  return { valid, data, result, lastChecked }
}
