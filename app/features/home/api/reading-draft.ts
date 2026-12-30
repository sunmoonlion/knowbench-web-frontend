import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import type { TurnChoice } from '@/contracts/turn-models'
import { conversationKindSchema } from '@/contracts/workbench-v2'
import { getJson, sendJson } from '@/lib/workbench/http'

const index = z.number().int().nonnegative()
const receipt = z.object({
  source: z.object({
    reference: z.uuid(),
    purpose: conversationKindSchema,
    version_no: index.positive(),
    kind: z.enum(['lines', 'pages', 'table']),
    rendition: z
      .object({ kind: z.enum(['text', 'pages']), rendition_no: index.positive() })
      .nullable(),
    sheet: index,
    number: index.positive(),
    start: index.nullable(),
    end: index.positive().nullable(),
    expires_at: z.iso.datetime({ offset: true }),
  }),
  prepared: z
    .object({
      question: z.string().min(1),
      session_id: z.uuid().nullable(),
      project_id: z.uuid().nullable(),
      expected_revision: index.nullable(),
    })
    .nullable(),
})

export type Source = z.infer<typeof receipt>['source']

const base = '/api/workbench/reading-references/'
export function useReadingDraft(reference: string | null, actorId?: string) {
  const valid = z.uuid().safeParse(reference).success && !!actorId
  const url = base + reference
  const state = useQuery({
    queryKey: ['workbench', 'reading', actorId, reference],
    enabled: valid,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const result = await getJson(receipt, url)
      if (result.source.reference !== reference) throw new Error('Incorrect reference')
      return result
    },
  })

  return { valid, state }
}
export async function saveReadingDraft(
  reference: string,
  csrfToken: string,
  body: {
    question: string
    model_choice: TurnChoice
    project_id?: string
    session_id?: string
    expected_revision?: number
  },
) {
  const answer = await sendJson(receipt, base + reference, { csrfToken, body })
  if (answer.source.reference !== reference || !answer.prepared) throw new Error('Unconfirmed')
}
