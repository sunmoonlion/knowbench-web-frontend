'use client'

import { useState } from 'react'
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { RequestFailure } from '@/components/common/request-failure'
import { useWorkbench } from '@/lib/workbench/context'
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
  const environmentRequest = useQuery({
    queryKey: requestKey,
    queryFn: () => getProgramEnvironmentRequest(source),
    gcTime: 0,
  })
  const [requestOperationId] = useState(() => crypto.randomUUID())
  const submitEnvironmentRequest = useMutation({
    mutationFn: () => submitProgramEnvironmentRequest(source, requestOperationId, csrfToken),
    retry: false,
    onMutate: () => client.cancelQueries({ queryKey: requestKey }),
    onSuccess: (request) => {
      client.setQueryData(requestKey, { supported: false, request })
    },
    onError: async () => {
      await environmentRequest.refetch()
    },
  })
  if (environmentRequest.data?.supported && !environmentRequest.data.request) return null
  return (
    <section className="space-y-2 rounded border p-3" aria-label={t('environmentRequest')}>
      {environmentRequest.isPending ? (
        <p role="status">{t('requestChecking')}</p>
      ) : environmentRequest.isError ? (
        <RequestFailure
          error={environmentRequest.error}
          retry={() => void environmentRequest.refetch()}
        />
      ) : environmentRequest.data?.request ? (
        <div className="space-y-1" role="status">
          <p>
            {t('requestState', {
              state: t(`requestStates.${environmentRequest.data.request.state}`),
            })}
          </p>
          <Button
            variant="outline"
            disabled={environmentRequest.isFetching}
            onClick={() => void environmentRequest.refetch()}
          >
            {t('recheckEnvironment')}
          </Button>
          {environmentRequest.data.request.public_reason && (
            <p className="text-sm break-words">{environmentRequest.data.request.public_reason}</p>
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
      {submitEnvironmentRequest.isError &&
        !environmentRequest.isError &&
        !environmentRequest.data?.request && (
          <RequestFailure
            error={submitEnvironmentRequest.error}
            retry={() => void environmentRequest.refetch()}
          />
        )}
    </section>
  )
}
