'use client'

import { useEffect, useRef } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { reviewSchema, runSchema, runStepDetailSchema } from '@/contracts/workbench-v2'
import {
  controlCommission,
  type StopRequest,
  type ScheduleRequest,
} from '@/lib/workbench/commission-control'
import { useWorkbench } from '@/lib/workbench/context'
import { getJson, seg, WorkbenchError } from '@/lib/workbench/http'
import { useInteractionAnswer } from '@/lib/workbench/interaction-answer'
import { workbenchKeys } from '@/lib/workbench/queries'

const runKey = workbenchKeys.run

export function temporaryRunFailure(error: unknown) {
  return (
    error instanceof WorkbenchError &&
    (error.status === undefined
      ? error.code === 'backend_unavailable'
      : error.status === 408 || error.status === 429 || error.status >= 500)
  )
}

// 一件委托：委托单、现在在干什么、每一步的状态。`beat` 变了就重取（页面拿事件的条数当它）
export function useRun(task: string, beat: number) {
  const actor = useWorkbench().user?.actorId
  const client = useQueryClient()
  const key = [...runKey(task), 'sheet', actor]
  const run = useQuery({
    queryKey: key,
    queryFn: async () => {
      try {
        const value = await getJson(runSchema, `/api/workbench/tasks/${seg(task)}/steps`)
        if (value.task.task_id !== task) throw new WorkbenchError('contract_invalid')
        return value
      } catch (error) {
        if (!temporaryRunFailure(error) && client.getQueryData(key)) client.setQueryData(key, null)
        throw error
      }
    },
    gcTime: 0,
    retry: false,
    // 数据服务可能只更新采单，没有新模型事件；同步等待原因，避免一直显示采集中。
    refetchInterval: (query) => {
      if (query.state.data?.control?.paused) return 10000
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
  const last = useRef({ actor, task, beat })
  const { refetch } = run
  useEffect(() => {
    const previous = last.current
    last.current = { actor, task, beat }
    if (previous.actor === actor && previous.task === task && previous.beat !== beat) void refetch()
  }, [actor, task, beat, refetch])
  return run
}

// 一步的细节：每一次交回了什么、验收的每一条、过程
export function useRunStep(task: string, step: number | null, beat: number) {
  const actor = useWorkbench().user?.actorId
  return useQuery({
    queryKey: [...runKey(task), 'step', actor, step, beat],
    queryFn: async () =>
      (await getJson(runStepDetailSchema, `/api/workbench/tasks/${seg(task)}/steps/${step}`)).step,
    enabled: step !== null,
  })
}

// 专家停下来问我的那件事：为什么停、哪几条没过、每个选项选了会怎样
export function useReview(pending: string | null) {
  const actor = useWorkbench().user?.actorId
  const client = useQueryClient()
  const key = ['workbench', 'review', pending, actor]
  return useQuery({
    queryKey: key,
    queryFn: async () => {
      try {
        const item = (await getJson(reviewSchema, `/api/workbench/interactions/${seg(pending!)}`))
          .interaction
        if (item.interaction_id !== pending) throw new WorkbenchError('contract_invalid')
        return item
      } catch (error) {
        if (client.getQueryData(key)) client.setQueryData(key, null)
        throw error
      }
    },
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
      client.invalidateQueries({ queryKey: ['workbench', 'review'] }),
      client.invalidateQueries({ queryKey: ['workbench', 'expert', 'overview'] }),
    ])
  return {
    schedule: useMutation({
      retry: false,
      mutationFn: (body: ScheduleRequest) => controlCommission(task, body, csrfToken),
      onSettled: changed,
    }),
    stop: useMutation({
      retry: false,
      mutationFn: (body: StopRequest) => controlCommission(task, body, csrfToken),
      onSettled: changed,
    }),
    answer: useInteractionAnswer(task),
  }
}
