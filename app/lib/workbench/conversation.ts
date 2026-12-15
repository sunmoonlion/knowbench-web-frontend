'use client'

import { useRef } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import {
  acceptedSchema,
  conversationSchema,
  workReviewSchema,
  type WorkReview,
  conversationViewSchema,
  turnAcceptedSchema,
} from '@/contracts/workbench-v2'
import { useWorkbench } from './context'
import { getJson, seg, sendJson } from './http'
import { useInteractionAnswer } from './interaction-answer'
import { workbenchKeys } from './queries'

const base = (conversation: string) => `/api/workbench/sessions/${seg(conversation)}`
const key = (conversation: string) => ['workbench', 'conversation', conversation] as const

export function useConversation(conversation: string) {
  return useQuery({
    queryKey: key(conversation),
    enabled: Boolean(conversation),
    queryFn: () => getJson(conversationViewSchema, base(conversation)),
    select: (view) => view.session,
  })
}

export function useWorkReview(conversation: string, project: string) {
  return useQuery({
    queryKey: ['workbench', 'work-preview', conversation, project],
    queryFn: () =>
      getJson(
        workReviewSchema.refine(
          (row) => row.session_id === conversation && row.project_id === project,
        ),
        `${base(conversation)}/work-preview?project_id=${seg(project)}`,
      ),
    retry: false,
    gcTime: 0,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })
}

// 这段对话里等着用户答复的事（同一次请求，不另取）
export function useWaiting(conversation: string) {
  return useQuery({
    queryKey: key(conversation),
    queryFn: () => getJson(conversationViewSchema, base(conversation)),
    select: (view) => view.pending_interactions,
  })
}

export function useTurnSender() {
  const { csrfToken } = useWorkbench()
  const pending = useRef<{ conversation: string; text: string; request_id: string } | null>(null)
  return async (conversation: string, text: string) => {
    if (
      !pending.current ||
      pending.current.conversation !== conversation ||
      pending.current.text !== text
    ) {
      pending.current = { conversation, text, request_id: crypto.randomUUID() }
    }
    const submission = pending.current
    const receipt = await sendJson(turnAcceptedSchema, base(conversation) + '/turns', {
      csrfToken,
      body: { text, request_id: submission.request_id },
    })
    if (pending.current === submission) pending.current = null
    return receipt
  }
}

// 这段对话上能做的动作。做完让受影响的清单重取。
export function useConversationActions(conversation: string) {
  const { csrfToken } = useWorkbench()
  const client = useQueryClient()
  const send = useTurnSender()
  const changed = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: key(conversation) }),
      client.invalidateQueries({ queryKey: workbenchKeys.conversations }),
      client.invalidateQueries({ queryKey: workbenchKeys.projects }),
    ])
  }
  return {
    say: useMutation({
      mutationFn: (text: string) => send(conversation, text),
      onSuccess: changed,
    }),
    // 不用说停哪一轮：停的是这段对话正在跑的那一轮
    stop: useMutation({
      mutationFn: () => sendJson(acceptedSchema, `${base(conversation)}/interrupt`, { csrfToken }),
    }),
    cancelQueuedTask: useMutation({
      mutationFn: (task: string) =>
        sendJson(acceptedSchema, `/api/workbench/tasks/${seg(task)}/cancel`, { csrfToken }),
      onSuccess: async () => {
        await changed()
        await client.invalidateQueries({ queryKey: ['workbench', 'project'] })
      },
    }),
    rename: useMutation({
      mutationFn: (title: string) =>
        sendJson(acceptedSchema, base(conversation), {
          csrfToken,
          method: 'PATCH',
          body: { title },
        }),
      onSuccess: changed,
    }),
    putInProject: useMutation({
      mutationFn: (project: string) =>
        sendJson(acceptedSchema, `${base(conversation)}/project`, {
          csrfToken,
          body: { project_id: project },
        }),
      onSuccess: changed,
    }),
    answer: useInteractionAnswer(null),
    turnIntoWork: useMutation({
      retry: false,
      mutationFn: async (review: WorkReview) => {
        const expected = conversationSchema.refine(
          (row) =>
            row.id === conversation && row.kind === 'work' && row.project_id === review.project_id,
        )
        try {
          return await sendJson(expected, `${base(conversation)}/kind`, { csrfToken, body: review })
        } catch (error) {
          // A dropped response may hide an already committed change. Only read the original session.
          const found = await getJson(conversationViewSchema, base(conversation)).catch(() => null)
          if (found && expected.safeParse(found.session).success) return found.session
          throw error
        }
      },
      onSuccess: async () => {
        await Promise.all([
          changed(),
          client.invalidateQueries({ queryKey: ['workbench', 'project'] }),
          client.invalidateQueries({ queryKey: ['capability-selection', conversation] }),
        ])
      },
    }),
  }
}
