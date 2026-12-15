'use client'

import { useInfiniteQuery } from '@tanstack/react-query'
import { commissionMenuSchema } from '@/contracts/workbench-v2'
import { useWorkbench } from '@/lib/workbench/context'
import { getJson, seg, WorkbenchError } from '@/lib/workbench/http'

export function useCommissionMenu(project: string, session: string, selected: string | null) {
  const actor = useWorkbench().user?.actorId
  const query = useInfiniteQuery({
    queryKey: ['workbench', 'commissions', actor, project, session, selected],
    enabled: Boolean(actor),
    initialPageParam: null as string | null,
    retry: false,
    gcTime: 0,
    queryFn: async ({ signal, pageParam }) => {
      const params = new URLSearchParams({ limit: '20' })
      if (selected !== null) params.set('selected', selected)
      if (pageParam) params.set('cursor', pageParam)
      const page = await getJson(
        commissionMenuSchema,
        `/api/workbench/projects/${seg(project)}/sessions/${seg(session)}/commissions?${params}`,
        (url, init) => fetch(url, { ...init, signal }),
      )
      const current = page.selected
      if (
        page.actor_id !== actor ||
        page.filters.project_id !== project ||
        page.filters.session_id !== session ||
        page.cursor !== pageParam ||
        (pageParam && page.next_cursor === pageParam) ||
        page.commissions.some((c) => c.project_id !== project) ||
        (selected !== null && current?.id !== selected) ||
        (!current && page.commissions.length) ||
        (current &&
          (current.project_id !== project ||
            !current.history.some((h) => h.session_id === session) ||
            !current.history.some(
              (h) => h.task_id === current.task_id && h.session_id === current.session_id,
            )))
      ) {
        throw new WorkbenchError('list_mismatch')
      }
      return page
    },
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  })
  const error = query.error
  const denied =
    error instanceof WorkbenchError &&
    (['contract_invalid', 'list_mismatch'].includes(error.code) ||
      [401, 403, 404, 422].includes(error.status ?? 0))
  const pages = denied ? undefined : query.data?.pages
  const current = pages?.[0]?.selected
  const choices = new Map(pages?.flatMap((p) => p.commissions).map((c) => [c.id, c]))
  if (current && !choices.has(current.id)) choices.set(current.id, current)
  return { ...query, denied, current, choices: [...choices.values()] }
}
