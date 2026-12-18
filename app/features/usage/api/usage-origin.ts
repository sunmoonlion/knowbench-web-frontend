'use client'
import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'
import { usageOriginSchema } from '@/contracts/workbench-v2'
import { useWorkbench } from '@/lib/workbench/context'
import { getJson, seg } from '@/lib/workbench/http'

export function useUsageOrigin(reference: string) {
  const { user } = useWorkbench()
  const valid = !!user?.actorId && z.uuid().safeParse(reference).success
  const result = useQuery({
    queryKey: ['workbench', 'usage-origin', user?.actorId, reference],
    queryFn: ({ signal }) =>
      getJson(
        usageOriginSchema.refine((x) => x.receipt.reference === reference),
        '/api/workbench/usage/' + seg(reference),
        (input, init) => fetch(input, { ...init, cache: 'no-store', signal }),
      ),
    enabled: valid,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: 'always',
  })
  const data =
    valid && result.isSuccess && !result.isFetching && !result.isPlaceholderData
      ? result.data
      : null
  return { valid, data, result }
}
