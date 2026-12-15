'use client'

import { useInfiniteQuery, useQuery } from '@tanstack/react-query'

import { eventsPageSchema, expertPendingPageSchema, overviewSchema } from '@/contracts/workbench-v2'
import { getJson, seg } from '@/lib/workbench/http'
import { text } from '@/lib/workbench/items'

// 专家首页：等我决定的、进行中的、最近交回的
export function useOverview() {
  const query = useInfiniteQuery({
    queryKey: ['workbench', 'expert', 'overview'],
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam }) => {
      if (!pageParam) return getJson(overviewSchema, '/api/workbench/expert/overview')
      const page = await getJson(
        expertPendingPageSchema,
        '/api/workbench/interactions?expert_only=true&after=' + seg(pageParam),
      )
      return {
        waiting: page.interactions,
        waiting_total: page.total,
        waiting_next: page.next,
        running: [],
        returned: [],
      }
    },
    getNextPageParam: (page) => page.waiting_next ?? undefined,
    refetchInterval: 30000,
    retry: false,
  })
  const pages = query.data?.pages
  const first = pages?.[0]
  const rows = pages?.flatMap((page) => page.waiting) ?? []
  const waiting = query.isError
    ? []
    : [...new Map(rows.map((row) => [row.interaction_id, row])).values()]
  return {
    ...query,
    data: first
      ? { ...first, waiting, waiting_total: pages?.at(-1)?.waiting_total ?? waiting.length }
      : undefined,
  }
}

// 有哪些专家。给的是名字、白话、每一步的名字与不过时怎么办；没有方法的原文

// 从一段对话里请专家：带入那段对话里用户最近说的一句
export function useSaid(conversation: string | null) {
  return useQuery({
    queryKey: ['workbench', 'said', conversation],
    enabled: conversation !== null,
    queryFn: async () => {
      const page = await getJson(
        eventsPageSchema,
        `/api/workbench/sessions/${seg(conversation!)}/events?latest_user_prompt=true`,
      )
      const said = page.events
        .filter(
          (event) => event.type === 'turn/requested' && (event.payload.by ?? 'user') === 'user',
        )
        .at(-1)
      return { eventId: said?.id ?? null, last: text(said?.payload.text) }
    },
  })
}
