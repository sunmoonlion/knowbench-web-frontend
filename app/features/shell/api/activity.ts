'use client'

import { useInfiniteQuery } from '@tanstack/react-query'
import { z } from 'zod'

import { conversationsSchema, projectsSchema } from '@/contracts/workbench-v2'
import { useWorkbench } from '@/lib/workbench/context'
import { getJson, WorkbenchError } from '@/lib/workbench/http'
import { workbenchKeys } from '@/lib/workbench/queries'

const position = {
  actor_id: z.string().uuid(),
  cursor: z.string().nullable(),
  next_cursor: z.string().min(1).nullable(),
}

const projectPage = projectsSchema.extend({
  ...position,
  filters: z.object({ include_archived: z.literal(false) }),
})
const sessionPage = conversationsSchema.extend({
  ...position,
  filters: z.object({ project_id: z.string().uuid().nullable(), without_project: z.boolean() }),
})

type Position = { actor_id: string; cursor: string | null; next_cursor: string | null }

function usePages<T extends { id: string }>(
  key: readonly string[],
  path: string,
  read: (url: string, signal: AbortSignal) => Promise<Position & { items: T[] }>,
) {
  const actor = useWorkbench().user?.actorId
  const query = useInfiniteQuery({
    queryKey: [...key, 'sidebar', actor, path],
    enabled: Boolean(actor),
    initialPageParam: null as string | null,
    retry: false,
    queryFn: async ({ pageParam, signal }) => {
      const url = path + (pageParam ? '&cursor=' + encodeURIComponent(pageParam) : '')
      const page = await read(url, signal)
      if (
        page.actor_id !== actor ||
        page.cursor !== pageParam ||
        (page.next_cursor && page.next_cursor === pageParam)
      ) {
        throw new WorkbenchError('list_mismatch')
      }
      return page
    },
    getNextPageParam: (last) => last.next_cursor ?? undefined,
  })
  const error = query.error
  const hidden =
    error instanceof WorkbenchError &&
    ([401, 403, 404].includes(error.status ?? 0) ||
      ['list_mismatch', 'contract_invalid'].includes(error.code))
  const rows = hidden ? [] : (query.data?.pages.flatMap((page) => page.items) ?? [])
  return {
    items: [...new Map(rows.map((row) => [row.id, row])).values()],
    loading: query.isFetching,
    failed: query.isError,
    more: query.hasNextPage && !hidden,
    load: () =>
      hidden || (query.isError && !query.isFetchNextPageError)
        ? query.refetch()
        : query.fetchNextPage({ cancelRefetch: false }),
  }
}

export function useSidebarProjects() {
  return usePages(
    workbenchKeys.projects,
    '/api/workbench/projects?limit=20',
    async (url, signal) => {
      const page = await getJson(projectPage, url, (path, options) =>
        fetch(path, { ...options, signal }),
      )
      if (page.projects.some((p) => p.archived)) throw new WorkbenchError('list_mismatch')
      return { ...page, items: page.projects }
    },
  )
}

// undefined asks for the one latest accessible conversation, null for loose chats.
export function useSidebarSessions(project?: string | null) {
  const params = new URLSearchParams({ limit: project === undefined ? '1' : '20' })
  if (project === null) params.set('without_project', 'true')
  else if (project) params.set('project_id', project)
  return usePages(
    workbenchKeys.conversations,
    '/api/workbench/sessions?' + params,
    async (url, signal) => {
      const page = await getJson(sessionPage, url, (path, options) =>
        fetch(path, { ...options, signal }),
      )
      if (
        page.filters.project_id !== (project ?? null) ||
        page.filters.without_project !== (project === null) ||
        page.sessions.some(
          (s) =>
            (project !== undefined && s.project_id !== project) ||
            (project === null && s.kind !== 'chat'),
        )
      )
        throw new WorkbenchError('list_mismatch')
      return { ...page, items: page.sessions }
    },
  )
}
