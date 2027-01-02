'use client'

import { useQuery } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useEffect } from 'react'
import { z } from 'zod'

import { conversationKindSchema, verificationReference } from '@/contracts/workbench-v2'
import { useWorkbench } from '@/lib/workbench/context'
import { getJson, seg } from '@/lib/workbench/http'
import { commissionRoute, conversationRoute, taskIdOf } from '@/lib/workbench/routes'

// 从 KnowBase 上传返回的任务号只提供定位线索。按原任务查当前可见位置，不读取附件、办理结果或申请授权。
const location = z
  .object({
    actor_id: z.uuid(),
    verification: verificationReference.optional(),
    task_id: z.uuid(),
    project_id: z.uuid().nullable(),
    session_id: z.uuid(),
    kind: conversationKindSchema,
    commission_id: z.uuid().nullable(),
  })
  .strict()
  .refine(
    (row) =>
      (row.project_id !== null || row.kind === 'chat') &&
      (row.kind === 'expert') === (row.commission_id !== null),
  )

export function useOpenTaskFromRef(
  ref: string | null,
  fromVerification = false,
): {
  invalid: boolean
  error: Error | null
  retry: () => Promise<unknown>
} {
  const router = useRouter()
  const { locale, user } = useWorkbench()
  const actor = user?.actorId
  const task = fromVerification ? null : taskIdOf(ref)
  const verification = fromVerification ? verificationReference.safeParse(ref).data : undefined
  const target = verification ?? task
  const group = fromVerification ? 'verifications' : 'tasks'
  const found = useQuery({
    queryKey: ['workbench', 'task-where', actor, group, target] as const,
    queryFn: ({ signal }) =>
      getJson(
        location.refine(
          (row) =>
            row.actor_id === actor &&
            row.verification === verification &&
            (!task || row.task_id === task),
        ),
        `/api/workbench/${group}/${seg(target!)}/location`,
        (url, init) => fetch(url, { ...init, signal }),
      ),
    enabled: Boolean(actor && target),
    retry: false,
    gcTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  })
  const where = found.isSuccess && !found.isFetching ? found.data : undefined
  useEffect(() => {
    if (
      !where ||
      !target ||
      where.actor_id !== actor ||
      where.verification !== verification ||
      (task && where.task_id !== task)
    )
      return
    const { project_id, session_id, commission_id, kind } = where
    router.replace(
      project_id && commission_id
        ? commissionRoute(locale, { project_id, session_id, id: commission_id })
        : conversationRoute(locale, { project_id, id: session_id, kind }),
    )
  }, [where, actor, task, target, verification, locale, router])
  return { invalid: !target || !actor, error: found.error, retry: found.refetch }
}
