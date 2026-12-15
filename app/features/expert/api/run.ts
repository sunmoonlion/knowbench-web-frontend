'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import {
  acceptedSchema,
  reviewSchema,
  runSchema,
  runStepDetailSchema,
} from '@/contracts/workbench-v2'
import { useWorkbench } from '@/lib/workbench/context'
import { getJson, seg, sendJson } from '@/lib/workbench/http'
import { workbenchKeys } from '@/lib/workbench/queries'

const runKey = (task: string) => ['workbench', 'run', task] as const

// 一件委托：委托单、现在在干什么、每一步的状态。`beat` 变了就重取（页面拿事件的条数当它）
export function useRun(task: string, beat: number) {
  return useQuery({
    queryKey: [...runKey(task), beat],
    queryFn: () => getJson(runSchema, `/api/workbench/tasks/${seg(task)}/steps`),
    placeholderData: (previous) => previous,
    // 数据服务可能只更新采单，没有新模型事件；同步等待原因，避免一直显示采集中。
    refetchInterval: (query) =>
      query.state.data?.task.state === 'WAITING' && query.state.data.task.waiting_reason === 'DATA'
        ? 10_000
        : false,
  })
}

// 一步的细节：每一次交回了什么、验收的每一条、过程
export function useRunStep(task: string, step: number | null, beat: number) {
  return useQuery({
    queryKey: [...runKey(task), 'step', step, beat],
    queryFn: async () =>
      (await getJson(runStepDetailSchema, `/api/workbench/tasks/${seg(task)}/steps/${step}`)).step,
    enabled: step !== null,
    placeholderData: (previous) => previous,
  })
}

// 专家停下来问我的那件事：为什么停、哪几条没过、每个选项选了会怎样
export function useReview(pending: string | null) {
  return useQuery({
    queryKey: ['workbench', 'review', pending],
    queryFn: async () =>
      (await getJson(reviewSchema, `/api/workbench/interactions/${seg(pending!)}`)).interaction,
    enabled: pending !== null,
    gcTime: 0,
    refetchInterval: (query) => (query.state.data?.status === 'pending' ? 15000 : false),
    retry: false,
  })
}

export function useRunActions(task: string) {
  const { csrfToken } = useWorkbench()
  const client = useQueryClient()
  const changed = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: runKey(task) }),
      client.invalidateQueries({ queryKey: ['workbench', 'conversation'] }),
      client.invalidateQueries({ queryKey: ['workbench', 'project'] }),
      client.invalidateQueries({ queryKey: workbenchKeys.conversations }),
      client.invalidateQueries({ queryKey: workbenchKeys.pending }),
    ])
  return {
    // 停下专家：正在做的那一步立刻停，不等它做完
    stop: useMutation({
      mutationFn: () =>
        sendJson(acceptedSchema, `/api/workbench/tasks/${seg(task)}/cancel`, { csrfToken }),
      onSuccess: changed,
    }),
    answer: useInteractionAnswer(task),
  }
}

export function useInteractionAnswer(task: string | null) {
  const { csrfToken } = useWorkbench()
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: {
      pending: string
      token: string
      subject_digest?: string
      decision: string
      amount?: string
      answer?: Record<string, unknown>
    }) =>
      sendJson(acceptedSchema, `/api/workbench/interactions/${seg(input.pending)}/respond`, {
        csrfToken,
        body: {
          token: input.token,
          ...(input.subject_digest ? { subject_digest: input.subject_digest } : {}),
          decision: input.decision,
          ...(input.amount === undefined ? {} : { amount: input.amount }),
          ...(input.answer ? { answer: input.answer } : {}),
        },
      }),
    onSettled: async (_data, _error, input) => {
      await Promise.all([
        ...(task ? [client.invalidateQueries({ queryKey: runKey(task) })] : []),
        client.invalidateQueries({ queryKey: ['workbench', 'review', input.pending] }),
        client.invalidateQueries({ queryKey: ['workbench', 'conversation'] }),
        client.invalidateQueries({ queryKey: ['workbench', 'project'] }),
        client.invalidateQueries({ queryKey: ['workbench', 'expert', 'overview'] }),
        client.invalidateQueries({ queryKey: workbenchKeys.conversations }),
        client.invalidateQueries({ queryKey: workbenchKeys.pending }),
      ])
    },
    retry: false,
  })
}
