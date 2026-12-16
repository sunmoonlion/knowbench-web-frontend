'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import {
  acceptedSchema,
  type RunControl,
  reviewSchema,
  runSchema,
  runStepDetailSchema,
} from '@/contracts/workbench-v2'
import { useWorkbench } from '@/lib/workbench/context'
import { getJson, seg, sendJson } from '@/lib/workbench/http'
import { useInteractionAnswer } from '@/lib/workbench/interaction-answer'
import { workbenchKeys } from '@/lib/workbench/queries'

const runKey = workbenchKeys.run

// 一件委托：委托单、现在在干什么、每一步的状态。`beat` 变了就重取（页面拿事件的条数当它）
export function useRun(task: string, beat: number) {
  return useQuery({
    queryKey: [...runKey(task), beat],
    queryFn: () => getJson(runSchema, `/api/workbench/tasks/${seg(task)}/steps`),
    placeholderData: (previous) => previous,
    // 数据服务可能只更新采单，没有新模型事件；同步等待原因，避免一直显示采集中。
    refetchInterval: (query) => {
      const receipt = query.state.data?.control?.cancellation
      if (
        receipt &&
        query.state.dataUpdateCount < 12 &&
        (receipt.fees_pending ||
          !['none', 'ended'].includes(receipt.turn) ||
          receipt.calls.some((c) => ['dispatching', 'unknown'].includes(c.status)))
      )
        return 5000
      return query.state.data?.task.state === 'WAITING' &&
        query.state.data.task.waiting_reason === 'DATA'
        ? 10_000
        : false
    },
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
    refetchInterval: (query) => {
      const item = query.state.data
      if (item?.status === 'pending') return 15000
      const receipt = item?.decision.receipt
      if (
        receipt?.kind === 'business' &&
        (receipt.status === 'pending_dispatch' || receipt.status === 'dispatching')
      )
        return 5000
      if (receipt?.kind === 'codex' && !receipt.outcome && query.state.dataUpdateCount < 12)
        return 5000
      return false
    },
    retry: false,
  })
}

export type StopRequest = Pick<RunControl, 'revision' | 'snapshot'> & {
  operation_id: string
  action: 'cancel'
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
      client.invalidateQueries({ queryKey: workbenchKeys.projects }),
      client.invalidateQueries({ queryKey: workbenchKeys.pending }),
    ])
  return {
    stop: useMutation({
      retry: false,
      mutationFn: (body: StopRequest) =>
        sendJson(
          acceptedSchema.refine(
            (receipt) =>
              receipt.task_id === task &&
              receipt.state === 'CANCELLED' &&
              receipt.operation_id === body.operation_id &&
              receipt.control_revision === body.revision + 1,
          ),
          `/api/workbench/tasks/${seg(task)}/cancel`,
          { csrfToken, body },
        ),
      onSettled: changed,
    }),
    answer: useInteractionAnswer(task),
  }
}
