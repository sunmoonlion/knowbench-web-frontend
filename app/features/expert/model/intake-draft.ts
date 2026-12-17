'use client'

import { useSearchParams } from 'next/navigation'
import { z } from 'zod'

import { useWorkbench } from '@/lib/workbench/context'
import { readMethod } from '@/lib/workbench/formal-method-reference'
import { useTabDraft } from '@/lib/workbench/drafts'
import { sourceMaterialSchema } from '@/lib/workbench/start-formal-match'
import { useVisitDraft } from '@/lib/workbench/visit-draft'

const clarification = z.strictObject({
  task: z.uuid(),
  prompt: z.string(),
  reply: z.string(),
  replaceQuestion: z.boolean(),
})
const intake = z.strictObject({
  typed: z.string().nullable(),
  event: z.string().nullable(),
  browse: z.boolean(),
  items: z.array(sourceMaterialSchema).max(64),
  answer: clarification.nullable(),
})
type Intake = z.infer<typeof intake>
export type Clarification = z.infer<typeof clarification>
export type ClarificationDraft = {
  answer: Clarification | null
  editAnswer: (value: Clarification) => void
}

export function useIntakeDraft(project: string, from: string | null, eventId?: string | null) {
  const actor = useWorkbench().user?.actorId
  const params = useSearchParams()
  const matches = params.getAll('formalMatch')
  const methods = params.getAll('formal_method')
  const pin = methods.length === 1 ? readMethod(methods[0]) : undefined
  const origin = JSON.stringify([project, from, matches, pin ?? methods])
  const key = 'workbench:draft:' + (actor ?? '') + ':intake:' + origin
  const { saved, write, clearIfUnchanged } = useTabDraft(key, intake, !!actor)
  const event = eventId ?? null
  const current: Intake = saved ?? { typed: null, browse: false, items: [], event, answer: null }
  const changed = !!saved && !!from && !!event && saved.event !== event
  useVisitDraft(
    key,
    saved ? JSON.stringify(saved) : null,
    !!actor && matches.length <= 1 && (!methods.length || !!pin) && (!from || !!event),
  )
  function edit(fields: Partial<Intake>) {
    write({ ...current, ...fields })
  }
  return {
    ...current,
    changed,
    edit,
    acceptLatest: () => edit({ event, items: [], answer: null }),
    clarification: {
      answer: current.answer,
      editAnswer: (answer: Clarification) => edit({ answer }),
    },
    clearIfUnchanged,
  }
}
