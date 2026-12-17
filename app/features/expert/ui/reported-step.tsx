'use client'

import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { z } from 'zod'
import { useWorkbench } from '@/lib/workbench/context'
import { commissionRoute } from '@/lib/workbench/routes'
import { readIssue } from '@/lib/workbench/runtime-issues'
import { RequestFailure } from '@/components/common/request-failure'

type Scope = {
  owner: string
  id: string
  commission: string
  project: string
  conversation: string
}

export function ReportedStep(scope: Scope) {
  const { locale } = useWorkbench()
  const zh = locale === 'zh-CN'
  const valid = Object.values(scope).every((v) => z.uuid().safeParse(v).success)
  const query = useQuery({
    queryKey: ['workbench', 'reported-step', scope],
    queryFn: () => readIssue(scope.id),
    enabled: valid,
    gcTime: 0,
    retry: false,
  })
  const source = query.data?.origin
  if (valid && query.isError)
    return <RequestFailure error={query.error} retry={() => void query.refetch()} />
  if (valid && query.isFetching)
    return (
      <p role="status" className="p-4">
        {zh ? '正在核对原报告…' : 'Checking report…'}
      </p>
    )
  if (
    !valid ||
    !query.data?.available ||
    source?.kind !== 'expert' ||
    source.commission_id !== scope.commission ||
    source.project_id !== scope.project ||
    source.session_id !== scope.conversation ||
    !source.task_id ||
    source.task_revision === null
  )
    return (
      <p role="alert" className="p-4">
        {zh
          ? '无法核对原委托，请从本人的报告查看。'
          : 'Unable to verify this commission. Check your report.'}
      </p>
    )

  const step = source.step
  return (
    <section className="min-h-0 min-w-0 flex-1 space-y-3 overflow-y-auto p-4 text-sm [overflow-wrap:anywhere]">
      <h2 className="text-base font-semibold">
        {zh ? '报告时的工作' : 'Work at the time of the report'}
      </h2>
      {step ? (
        <article className="space-y-2 rounded-lg border p-3">
          <h3 className="font-medium">
            {zh
              ? `第 ${step.number} 步，共 ${step.total} 步`
              : `Step ${step.number} of ${step.total}`}{' '}
            · {step.slot}
          </h3>
          <p>
            {zh ? '开始时间' : 'Started'} · {new Date(step.opened_at).toLocaleString(locale)}
          </p>
          <p>
            {zh ? '执行尝试' : 'Attempt'} · {step.attempt_id}
          </p>
        </article>
      ) : (
        <p role="status">
          {zh ? '报告中没有可核对的具体步骤。' : 'No step could be verified for this report.'}
        </p>
      )}
      <p>
        {zh ? '执行任务' : 'Task'} · {source.task_id}
      </p>
      <p>
        {zh ? '报告时的任务修订' : 'Reported task revision'} · {source.task_revision}
      </p>
      <p>
        {zh ? '问题号' : 'Issue'} · {scope.id}
      </p>
      <Link
        className="inline-flex min-h-11 items-center underline"
        href={commissionRoute(locale, {
          id: scope.commission,
          project_id: scope.project,
          session_id: scope.conversation,
        })}
      >
        {zh ? '查看原委托和交付' : 'View commission and delivery'}
      </Link>
    </section>
  )
}
