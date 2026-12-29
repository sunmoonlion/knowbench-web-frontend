'use client'

import { useTranslations } from 'next-intl'
import { z } from 'zod'
import type { ConversationEvent } from '@/contracts/workbench-v2'

const branchOutcome = z
  .strictObject({
    step: z.int().min(1).max(1000),
    source: z.int().min(1).max(1000),
    version: z.int().positive().nullable(),
    state: z.enum(['met', 'unmet', 'pending', 'invalid']),
    reason: z.enum([
      'compared',
      'provided',
      'confirmed_omission',
      'predecessor_missing',
      'source_excluded',
      'invalid_predecessor',
      'missing_output',
      'undeclared_output',
      'invalid_output',
      'invalid_pointer',
      'invalid_fact',
      'invalid_rule',
      'null_fact',
      'incompatible_type',
    ]),
  })
  .refine((row) => row.source < row.step)

export function ConditionHistory({
  events,
  session,
  task,
}: {
  events: readonly ConversationEvent[]
  session: string
  task: string
}) {
  const t = useTranslations('work.condition')
  return events.map((event) => {
    if (event.type !== 'formal/condition' || event.session_id !== session || event.task_id !== task)
      return null
    const checked = branchOutcome.safeParse(event.payload)
    if (!checked.success) return null
    const { step, source, version, state, reason } = checked.data
    return (
      <p key={event.id} className="mx-3 my-2 text-sm [overflow-wrap:anywhere]">
        {t('source', { step, source })}
        {version !== null && <> · {t('version', { version })}</>}
        {' · '}
        {t(state)} {t(reason)}
      </p>
    )
  })
}
