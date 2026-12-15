'use client'

import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'

import { useWorkbench } from '@/lib/workbench/context'
import { getJson, sendJson, seg } from '@/lib/workbench/http'

export const category = z.enum(['progress', 'decision', 'receipt'])
const item = z
  .object({
    issue_id: z.string().uuid(),
    category,
    claimed: z.boolean(),
    received_at: z.string(),
  })
  .strict()
const list = z.object({ task_revision: z.number().int(), items: z.array(item) }).strict()
export type Category = z.infer<typeof category>

export function useRuntimeIssues(task: string) {
  const { csrfToken } = useWorkbench()
  const endpoint = '/api/workbench/tasks/' + seg(task) + '/issues'
  const issues = useQuery({
    queryKey: ['workbench', 'runtime-issues', task],
    queryFn: () => getJson(list, endpoint),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  })

  function submitIssue(body: { operation_id: string; category: Category; task_revision: number }) {
    return sendJson(item, endpoint, { csrfToken, body, signal: AbortSignal.timeout(12000) })
  }
  return { issues, submitIssue }
}
