'use client'

import { useState } from 'react'
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { useEditor, RequestFailure, notifyUsage, receiptPrefix } from '../host'
import { WorkbenchError } from '../error'
import { OriginalList } from './trial-originals'
import { StreamWarnings } from './stream-warnings'
import {
  trialTarget,
  type TrialTarget,
  type TrialCursor,
  type TrialReceipt,
} from '@/lib/program-editor/trials'

export const receiptKey = (owner: string | undefined, target: TrialTarget, cursor?: TrialCursor) =>
  [...receiptPrefix, 'program-trials', owner, trialTarget(target), cursor] as const

export function Values({ label, value }: { label: string; value: Record<string, unknown> }) {
  return (
    <div className="min-w-0 space-y-1">
      <p className="font-medium">{label}</p>
      <pre
        className="bg-muted max-h-56 overflow-auto rounded-md p-3 text-sm [overflow-wrap:anywhere] whitespace-pre-wrap"
        dir="auto"
      >
        {JSON.stringify(value, null, 2)}
      </pre>
    </div>
  )
}

function canKeepSummary(error: unknown) {
  if (error instanceof WorkbenchError) {
    return error.status === undefined
      ? error.code === 'backend_unavailable'
      : error.status === 408 || error.status === 429 || error.status >= 500
  }
  // The workshop's fetch reports a connection loss before it has an HTTP response.
  return error instanceof TypeError
}

export function TrialHistory({
  target,
  cursor,
  navigate,
}: {
  target: TrialTarget
  cursor?: TrialCursor
  navigate?: (next?: TrialCursor) => void
}) {
  const { user, readTrial, locale } = useEditor()
  const client = useQueryClient()
  const t = useTranslations('programTrial')
  const key = receiptKey(user?.actorId, target, cursor)
  const query = useQuery({
    queryKey: key,
    queryFn: async () => {
      try {
        return await readTrial(target, cursor)
      } catch (error) {
        // An access denial or a mismatched response must also invalidate the
        // previous summary before any subsequent network failure.
        if (!canKeepSummary(error) && client.getQueryData(key)) client.setQueryData(key, null)
        throw error
      }
    },
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchInterval: (q) =>
      cursor?.trial_id &&
      !q.state.error &&
      ['queued', 'running', 'stopping'].includes(q.state.data?.state ?? '')
        ? 4000
        : false,
  })
  const row = query.data
  return (
    <section className="min-w-0 space-y-3 border-t pt-3 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="mr-auto font-medium">{t('receipts')}</h4>
        <Button
          variant="outline"
          className="min-h-11"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          {t('refresh')}
        </Button>
        {navigate && cursor && (
          <Button variant="outline" className="min-h-11" onClick={() => navigate()}>
            {t('latest')}
          </Button>
        )}
        {navigate && row?.has_older && !query.isError && (
          <Button
            variant="outline"
            className="min-h-11"
            onClick={() => navigate({ before: row.trial_id })}
          >
            {t('older')}
          </Button>
        )}
      </div>
      {query.isError ? (
        <>
          <RequestFailure error={query.error} />
          {row && canKeepSummary(query.error) && (
            <div role="status" className="space-y-1 text-sm">
              <p>
                {t('lastChecked', { time: new Date(query.dataUpdatedAt).toLocaleString(locale) })}
              </p>
              <p>
                {t('trialId')} <span className="font-mono text-xs">{row.trial_id}</span>
              </p>
              <p>
                {t('execution')} · {t('state.' + row.state)}
              </p>
              <p>
                {t('comparison')} · {t('compare.' + row.comparison)}
              </p>
            </div>
          )}
        </>
      ) : query.isPending ? (
        <p role="status">{t('loading')}</p>
      ) : row ? (
        <Receipt key={row.trial_id} row={row} refresh={() => void query.refetch()} />
      ) : (
        <p>{t('empty')}</p>
      )}
    </section>
  )
}

function Receipt({ row, refresh }: { row: TrialReceipt; refresh: () => void }) {
  const { locale, user, csrfToken, stopTrial, afterReceipt } = useEditor()
  const t = useTranslations('programTrial')
  const launch = useTranslations('directRegistry.launch')
  const client = useQueryClient()
  const [confirm, setConfirm] = useState<string | null | undefined>()
  const stop = useMutation({
    mutationFn: (shown: TrialReceipt) => stopTrial(shown, csrfToken),
    retry: false,
    gcTime: 0,
    onSettled: () => {
      setConfirm(undefined)
      refresh()
      if (user?.actorId) notifyUsage(client, user.actorId)
    },
  })
  return (
    <div className="min-w-0 space-y-3 text-sm">
      <div className="space-y-1">
        <p>
          {new Date(row.created_at).toLocaleString(locale)} ·{' '}
          {'draft_id' in row.source
            ? t('draftRevision', { revision: row.source.revision })
            : 'v' + row.source.version}{' '}
          · {launch(row.entry)} {row.entry_key?.startsWith('function:') && row.entry_key.slice(9)} ·{' '}
          {t('requestedPython', { version: row.requested_python })}
        </p>
        <p>
          {t('trialId')} <span className="font-mono text-xs">{row.trial_id}</span>
        </p>
        {row.originals && (
          <p>
            {t('files.task')} <span className="font-mono text-xs">{row.task_id}</span>
          </p>
        )}
        {row.attempt_id && (
          <p>
            {t('attempt')} <span className="font-mono text-xs">{row.attempt_id}</span>
          </p>
        )}
      </div>
      <div className="rounded-lg border p-3" role="status">
        <p className="font-medium">
          {t('execution')} · {t('state.' + row.state)}
        </p>
        {row.waiting_for_capacity ? (
          <p>{t('waitingForCapacity')}</p>
        ) : row.verified_environment ? (
          <>
            <p>{t('observedPython', { version: row.verified_environment.version })}</p>
            <details className="min-w-0">
              <summary className="min-h-11 cursor-pointer py-3">
                {t('environmentFingerprint')}
              </summary>
              <p className="font-mono text-xs break-all select-all">
                {row.verified_environment.fingerprint}
              </p>
            </details>
          </>
        ) : (
          <p>{t('unverifiedEnvironment')}</p>
        )}
        {row.originals && <OriginalList items={row.originals} />}
        {row.received_inputs ? (
          <details className="min-w-0">
            <summary className="min-h-11 cursor-pointer py-3">
              {t('inputReceipt', { count: row.received_inputs.length })}
            </summary>
            <ul className="divide-y">
              {row.received_inputs.map((input) => (
                <li key={input.name} className="space-y-1 py-2">
                  <p>
                    {input.name} · {t('inputBytes', { bytes: input.bytes })}
                  </p>
                  <p className="font-mono text-xs break-all select-all">SHA-256 {input.sha256}</p>
                </li>
              ))}
            </ul>
            <p className="text-muted-foreground">{t('inputMeaning')}</p>
          </details>
        ) : (
          !row.waiting_for_capacity && <p>{t('inputUnconfirmed')}</p>
        )}
        {row.exit_code !== null && <p>{t('exit', { code: row.exit_code })}</p>}
        {row.failure && <p>{t('failure.' + row.failure)}</p>}
        {(row.capture || row.state === 'succeeded') && <StreamWarnings capture={row.capture} />}
        <p>
          {t('comparison')} · {t('compare.' + row.comparison)}
        </p>
        {!row.waiting_for_capacity && (
          <p>
            {t('elapsed')} ·{' '}
            {row.seconds === null ? t('unverified') : t('seconds', { value: row.seconds })}
          </p>
        )}
        <p>
          {row.amount === null
            ? t(row.state === 'succeeded' ? 'meterPending' : 'unverifiedCost')
            : t(row.fee_confirmed ? 'verifiedCost' : 'pendingCost', {
                value: row.amount + ' ' + row.currency,
              })}{' '}
          · {t('limit', { value: row.maximum })} · {t(row.payment)}
        </p>
      </div>
      {row.can_stop &&
        (confirm === row.attempt_id ? (
          <div className="space-y-2">
            <p>{t('stopScope')}</p>
            <div className="flex flex-wrap gap-2">
              <Button
                className="min-h-11"
                variant="destructive"
                disabled={stop.isPending}
                onClick={() => stop.mutate(row)}
              >
                {t('confirmStop')}
              </Button>
              <Button
                className="min-h-11"
                variant="outline"
                disabled={stop.isPending}
                onClick={() => setConfirm(undefined)}
              >
                {t('keep')}
              </Button>
            </div>
          </div>
        ) : (
          <Button
            variant="outline"
            className="min-h-11"
            disabled={stop.isPending || stop.isError}
            onClick={() => setConfirm(row.attempt_id)}
          >
            {t('stop')}
          </Button>
        ))}
      {stop.isError && <p role="alert">{t('stopUnclear')}</p>}
      <details>
        <summary className="cursor-pointer py-3">{t('sample')}</summary>
        <Values label={t('arguments')} value={row.arguments} />
      </details>
      <div className="grid min-w-0 gap-3 md:grid-cols-2">
        {row.expected && <Values label={t('expected')} value={row.expected} />}
        {row.actual && <Values label={t('actual')} value={row.actual} />}
      </div>
      {afterReceipt(row)}
    </div>
  )
}
