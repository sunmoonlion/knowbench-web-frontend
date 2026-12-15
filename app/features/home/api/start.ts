'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { turnReceiptSchema } from '@/contracts/workbench-v2'
import { useSubmitTurn, type FirstInput } from '@/lib/workbench/turn-requests'
import { workbenchKeys } from '@/lib/workbench/queries'

export function useStart() {
  const client = useQueryClient()
  const submit = useSubmitTurn()
  return useMutation({
    retry: false,
    mutationFn: async (input: FirstInput) => {
      const receipt = turnReceiptSchema.parse(await submit(input))
      return { id: receipt.session_id, project_id: receipt.project_id, kind: receipt.kind }
    },
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: workbenchKeys.conversations }),
        client.invalidateQueries({ queryKey: workbenchKeys.projects }),
      ]),
  })
}
