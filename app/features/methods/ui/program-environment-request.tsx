'use client'

import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { RequestFailure } from '@/components/common/request-failure'
import { useWorkbench } from '@/lib/workbench/context'
import { WorkbenchError } from '@/lib/workbench/http'
import {
  methodSkillCenterKey,
  type DirectSource,
  getProgramEnvironmentRequest,
  submitProgramEnvironmentRequest,
} from '@/lib/workbench/method-skill-center'

export function ProgramEnvironmentRequest({ source }: { source: DirectSource }) {
  const t = useTranslations('directRegistry')
  const { csrfToken, user } = useWorkbench()
  const client = useQueryClient()
  const requestKey = [
    ...methodSkillCenterKey,
    'sources',
    user?.actorId,
    'environment-request',
    source.source_id,
    source.version,
    source.digest,
  ]
  const storage = requestKey.join('/')
  function clearPending() {
    try {
      sessionStorage.removeItem(storage)
    } catch {
      // The server's revision-bound receipt remains readable without storage.
    }
  }
  const environmentRequest = useQuery({
    queryKey: requestKey,
    queryFn: async () => {
      const data = await getProgramEnvironmentRequest(source)
      if (data.request) clearPending()
      if (data.request || data.supported) return { ...data, held: null }
      try {
        return {
          ...data,
          held: sessionStorage.getItem(storage) ? ('requestUnconfirmed' as const) : null,
        }
      } catch {
        return { ...data, held: 'requestStorage' as const }
      }
    },
    gcTime: 0,
  })
  const submitEnvironmentRequest = useMutation({
    mutationFn: async () => {
      if (!user?.actorId || sessionStorage.getItem(storage))
        throw new Error('Check original request')
      const operation = crypto.randomUUID()
      sessionStorage.setItem(storage, operation)
      try {
        return await submitProgramEnvironmentRequest(source, operation, csrfToken)
      } catch (error) {
        if (
          error instanceof WorkbenchError &&
          [400, 401, 403, 404, 422].includes(error.status ?? 0)
        )
          clearPending()
        throw error
      }
    },
    retry: false,
    networkMode: 'always',
    onMutate: () => client.cancelQueries({ queryKey: requestKey }),
    onSuccess: (request) => {
      clearPending()
      client.setQueryData(requestKey, { supported: false, request, held: null })
    },
    onError: async () => {
      await environmentRequest.refetch()
    },
  })
  if (environmentRequest.data?.supported && !environmentRequest.data.request) return null
  const receipt = environmentRequest.data?.request
  const held = environmentRequest.data?.held
  return (
    <section className="space-y-2 rounded border p-3" aria-label={t('environmentRequest')}>
      {environmentRequest.isPending ? (
        <p role="status">{t('requestChecking')}</p>
      ) : environmentRequest.isError ? (
        <RequestFailure
          error={environmentRequest.error}
          retry={() => void environmentRequest.refetch()}
        />
      ) : receipt || held ? (
        <div className="space-y-1" role="status">
          <p>
            {receipt
              ? t('requestState', { state: t(`requestStates.${receipt.state}`) })
              : held && t(held)}
          </p>
          <Button
            variant="outline"
            disabled={environmentRequest.isFetching}
            onClick={() => void environmentRequest.refetch()}
          >
            {t('recheckEnvironment')}
          </Button>
          {receipt?.public_reason && (
            <p className="text-sm break-words whitespace-pre-wrap">{receipt.public_reason}</p>
          )}
        </div>
      ) : (
        <Button
          variant="outline"
          disabled={submitEnvironmentRequest.isPending || environmentRequest.isFetching}
          onClick={() => submitEnvironmentRequest.mutate()}
        >
          {t('requestEnvironment')}
        </Button>
      )}
      {submitEnvironmentRequest.isError && !environmentRequest.isError && !receipt && !held && (
        <RequestFailure
          error={submitEnvironmentRequest.error}
          retry={() => void environmentRequest.refetch()}
        />
      )}
    </section>
  )
}
