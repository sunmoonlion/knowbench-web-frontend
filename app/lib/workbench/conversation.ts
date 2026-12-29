'use client'

import type { TurnChoice } from '@/contracts/turn-models'
import type { MessageResources } from './message-resources'
import type { StopTarget } from './turn-control'
import { useSubmitTurn } from './turn-requests'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import {
  acceptedSchema,
  runSchema,
  stopReceiptSchema,
  conversationSchema,
  workReviewSchema,
  type WorkReview,
  conversationViewSchema,
} from '@/contracts/workbench-v2'
import { controlCommission } from './commission-control'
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

// 这段对话上能做的动作。做完让受影响的清单重取。
export function useConversationActions(conversation: string) {
  const { csrfToken } = useWorkbench()
  const client = useQueryClient()
  const send = useSubmitTurn()
  const changed = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: key(conversation) }),
      client.invalidateQueries({ queryKey: workbenchKeys.conversations }),
      client.invalidateQueries({ queryKey: workbenchKeys.projects }),
    ])
  }
  return {
    say: useMutation({
      retry: false,
      mutationFn: ({
        text,
        modelChoice,
        resources,
      }: {
        text: string
        modelChoice: TurnChoice
        resources: MessageResources
      }) => {
        const current = conversationViewSchema.safeParse(client.getQueryData(key(conversation)))
        return send({
          conversation,
          text,
          modelChoice,
          resources,
          revision: current.success ? current.data.session.state_version : undefined,
        })
      },
      onSuccess: changed,
    }),
    stop: useMutation({
      retry: false,
      mutationFn: (target: StopTarget) =>
        sendJson(
          stopReceiptSchema.refine(
            (row) =>
              row.request_id === target.request_id &&
              (!target.turn_id || row.turn_id === target.turn_id),
          ),
          `${base(conversation)}/interrupt`,
          {
            csrfToken,
            body: { ...target, operation_id: crypto.randomUUID() },
          },
        ),
      onSuccess: changed,
    }),
    cancelQueuedTask: useMutation({
      retry: false,
      mutationFn: async ({
        task,
        behind,
        operation_id,
      }: {
        task: string
        behind: string
        operation_id: string
      }) => {
        const queued = runSchema.refine(
          (row) =>
            row.task.task_id === task &&
            row.task.session_id === conversation &&
            row.task.state === 'RECEIVED' &&
            row.control.queued_behind === behind,
        )
        const {
          control: { snapshot, revision },
        } = await getJson(queued, `/api/workbench/tasks/${seg(task)}/steps`)
        return controlCommission(
          task,
          { action: 'cancel', operation_id, snapshot, revision },
          csrfToken,
        )
      },
      onSettled: async (_, __, { task }) => {
        await Promise.all([
          changed(),
          client.invalidateQueries({ queryKey: workbenchKeys.run(task) }),
          client.invalidateQueries({ queryKey: ['workbench', 'project'] }),
        ])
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
