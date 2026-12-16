'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'

import { acceptedSchema } from '@/contracts/workbench-v2'
import { useWorkbench } from './context'
import { seg, sendJson } from './http'
import { workbenchKeys } from './queries'

export function useInteractionAnswer(task: string | null) {
  const { csrfToken } = useWorkbench()
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: {
      pending: string
      token: string
      target_state_version?: number | null
      subject_digest?: string
      decision: string
      task_permission_digest?: string
      amount?: string
      answer?: Record<string, unknown>
    }) =>
      sendJson(acceptedSchema, `/api/workbench/interactions/${seg(input.pending)}/respond`, {
        csrfToken,
        body: {
          token: input.token,
          target_state_version: input.target_state_version ?? undefined,
          ...(input.subject_digest ? { subject_digest: input.subject_digest } : {}),
          decision: input.decision,
          ...(input.subject_digest &&
          ['accept', 'decline', 'cancel', 'accept_read_scope'].includes(input.decision)
            ? { answer_id: crypto.randomUUID() }
            : {}),
          ...(input.task_permission_digest
            ? { task_permission_digest: input.task_permission_digest }
            : {}),
          ...(input.amount === undefined ? {} : { amount: input.amount }),
          ...(input.answer ? { answer: input.answer } : {}),
        },
      }),
    onSettled: async (_data, _error, input) => {
      await Promise.all([
        ...(task ? [client.invalidateQueries({ queryKey: workbenchKeys.run(task) })] : []),
        client.invalidateQueries({ queryKey: ['workbench', 'review', input.pending] }),
        client.invalidateQueries({ queryKey: ['workbench', 'conversation'] }),
        client.invalidateQueries({ queryKey: ['workbench', 'project'] }),
        client.invalidateQueries({ queryKey: ['workbench', 'expert', 'overview'] }),
        client.invalidateQueries({ queryKey: workbenchKeys.conversations }),
        client.invalidateQueries({ queryKey: workbenchKeys.projects }),
        client.invalidateQueries({ queryKey: workbenchKeys.pending }),
      ])
    },
    retry: false,
  })
}
