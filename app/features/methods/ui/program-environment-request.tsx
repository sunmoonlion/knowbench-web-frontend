'use client'

import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslations } from 'next-intl'
import type { ProgramListing, DirectSource } from '@/lib/program-editor/sources'
import { Button } from '@/components/ui/button'
import { RequestFailure } from '@/components/common/request-failure'
import { useWorkbench } from '@/lib/workbench/context'
import { pendingSubmission } from '@/components/program-editor/shared/pending-submission'
import {
  methodSkillCenterKey,
  type EnvironmentChoice,
  getProgramEnvironmentRequest,
  selectEnvironment,
  submitProgramEnvironmentRequest,
} from '@/lib/workbench/method-skill-center'

export function ProgramEnvironmentRequest({
  source,
  saved,
  editing,
}: {
  source: ProgramListing
  saved: (row: DirectSource) => void
  editing: boolean
}) {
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
  const pending = pendingSubmission(requestKey.join('/'))
  const selecting = pendingSubmission(requestKey.join('/') + '/select')
  const environmentRequest = useQuery({
    queryKey: requestKey,
    queryFn: async () => {
      const data = await getProgramEnvironmentRequest(source)
      if (data.request) pending.clear()
      if (data.choice?.selected_version) selecting.clear()
      if (data.request || data.supported || data.choice)
        return { ...data, held: null, selectionHeld: !!data.choice && selecting.read() !== null }
      const operation = pending.read()
      return {
        ...data,
        selectionHeld: false,
        held:
          operation === undefined
            ? ('requestStorage' as const)
            : operation
              ? ('requestUnconfirmed' as const)
              : null,
      }
    },
    gcTime: 0,
  })
  const submitEnvironmentRequest = useMutation({
    mutationFn: async () => {
      if (source.state !== 'active' || !user?.actorId) throw new Error('Check signed-in account')
      return pending.submit((operation) =>
        submitProgramEnvironmentRequest(source, operation, csrfToken),
      )
    },
    retry: false,
    networkMode: 'always',
    onMutate: () => client.cancelQueries({ queryKey: requestKey }),
    onSuccess: (request) => {
      client.setQueryData(requestKey, {
        supported: false,
        request,
        choice: null,
        held: null,
        selectionHeld: false,
      })
    },
    onError: async () => {
      await environmentRequest.refetch()
    },
  })
  const active = source.state === 'active'
  const receipt = environmentRequest.data?.request
  const held = environmentRequest.data?.held
  const choice = environmentRequest.data?.choice
  const identity = JSON.stringify([receipt?.request_id, receipt?.revision, choice])
  const selectionHeld = environmentRequest.data?.selectionHeld
  const select = useMutation({
    mutationFn: async () => {
      if (
        !active ||
        !user?.actorId ||
        editing ||
        selectionHeld ||
        environmentRequest.isFetching ||
        !receipt ||
        !choice?.available ||
        choice.selected_version ||
        receipt.state !== 'ready'
      )
        throw new Error('Check current version')
      return selecting.submit((operation) =>
        selectEnvironment(receipt, choice, operation, csrfToken),
      )
    },
    retry: false,
    networkMode: 'always',
    onMutate: () => client.cancelQueries({ queryKey: requestKey }),
    onSuccess: (row) => saved(row),
    onError: async () => {
      await environmentRequest.refetch()
    },
  })
  if (
    environmentRequest.data &&
    (environmentRequest.data.supported || !active) &&
    !choice &&
    !receipt &&
    !held &&
    !environmentRequest.isError
  )
    return null
  return (
    <section className="space-y-2 rounded border p-3" aria-label={t('environmentRequest')}>
      {environmentRequest.isPending ? (
        <p role="status">{t('requestChecking')}</p>
      ) : environmentRequest.isError ? (
        <RequestFailure
          error={environmentRequest.error}
          retry={() => void environmentRequest.refetch()}
        />
      ) : receipt || held || choice ? (
        <div className="space-y-2">
          <p>
            {receipt
              ? t('requestState', { state: t(`requestStates.${receipt.state}`) })
              : held && t(held)}
          </p>
          {choice && (
            <div className="space-y-2">
              <p>
                {t('resolved', {
                  version: choice.resolved.version,
                  dependencies: choice.resolved.dependencies.join(', ') || t('none'),
                })}
              </p>
              <code className="block text-xs break-all">{choice.fingerprint}</code>
              {choice.selected_version && (
                <p role="status">{t('selected', { version: choice.selected_version })}</p>
              )}
              {!choice.available && (
                <p>{t(choice.suspended ? 'environmentSuspended' : 'noAccess')}</p>
              )}
              {active && !choice.selected_version && receipt?.state === 'ready' && (
                <ConfirmSelection
                  key={identity}
                  choice={choice}
                  original={source.version}
                  editing={editing}
                  submitting={select.isPending}
                  held={!!selectionHeld}
                  busy={environmentRequest.isFetching}
                  submit={() => select.mutate()}
                />
              )}
              {select.isError && !choice.selected_version && !selectionHeld && (
                <p role="alert">{t('selectionChanged')}</p>
              )}
            </div>
          )}
          <Button
            className="min-h-11"
            variant="outline"
            disabled={environmentRequest.isFetching || select.isPending}
            onClick={() => {
              void environmentRequest.refetch()
            }}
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

function ConfirmSelection({
  choice,
  original,
  editing,
  submitting,
  held,
  busy,
  submit,
}: {
  choice: EnvironmentChoice
  original: number
  editing: boolean
  submitting: boolean
  held: boolean
  busy: boolean
  submit: () => void
}) {
  const t = useTranslations('directRegistry')
  const [reviewing, review] = useState(false)
  if (submitting) return <p role="status">{t('selecting')}</p>
  if (held) return <p role="status">{t('unknownSelection')}</p>
  if (!choice.available) return null
  if (editing) return <p>{t('editing')}</p>
  if (!reviewing)
    return (
      <Button className="min-h-11" disabled={busy} onClick={() => review(true)}>
        {t('reviewEnvironment')}
      </Button>
    )
  const latest = choice.latest_version
  const version = latest + 1
  return (
    <div className="space-y-2 rounded border p-3">
      {original !== latest && (
        <p>
          {t('compareVersions', {
            original,
            latest,
            changes:
              choice.changed.map((key) => t(`changes.${key}`)).join(' · ') || t('sameVersion'),
          })}
        </p>
      )}
      <p>{t('newRevision', { original, version })}</p>
      <div className="flex flex-wrap gap-2">
        <Button
          className="min-h-11"
          disabled={busy}
          onClick={() => {
            review(false)
            submit()
          }}
        >
          {t('confirmEnvironment', { version })}
        </Button>
        <Button className="min-h-11" variant="outline" onClick={() => review(false)}>
          {t('cancel')}
        </Button>
      </div>
    </div>
  )
}
