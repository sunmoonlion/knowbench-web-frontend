'use client'

import { ProgramUse } from './skill-programs'
import { OriginalList } from '@/components/program-editor/shared/trial-originals'
import { LookupEvidence } from '@/components/workbench/lookup-evidence'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNow, useTranslations } from 'next-intl'
import { StreamWarnings } from '@/components/program-editor/shared/stream-warnings'
import Link from 'next/link'
import { useState } from 'react'
import { workbenchKeys } from '@/lib/workbench/queries'
import { routes } from '@/lib/workbench/routes'
import { Button } from '@/components/ui/button'
import { RequestFailure, requestFailureKind } from '@/components/common/request-failure'
import { useWorkbench } from '@/lib/workbench/context'
import { AccountLink } from './billing-links'
import { ConnectorSummary } from './connector-summary'
import { ConnectorTerms } from '@/components/workbench/connector-terms'
import { ReadApprovalControl } from './read-approval-control'
import * as api from '@/lib/workbench/capabilities'

/** Work and expert approval surfaces share the same receipt as the session panel. */
export function PendingConnectorAction({
  sessionId,
  callId,
  interactionId,
  digest,
  held = false,
}: {
  held?: boolean
  sessionId: string
  callId: string
  interactionId?: string
  digest?: string
}) {
  const t = useTranslations('capabilities')
  const calls = useQuery({
    queryKey: ['capability-calls', sessionId, callId],
    queryFn: () => api.calls(sessionId, callId),
    refetchInterval: 5000,
  })
  if (calls.isError)
    return <RequestFailure error={calls.error} retry={() => void calls.refetch()} />
  const call = calls.data?.calls.find(
    (entry) =>
      entry.id === callId &&
      entry.session_id === sessionId &&
      (!interactionId || entry.interaction_id === interactionId) &&
      (!digest || entry.digest === digest),
  )
  return call ? (
    <CapabilityActionCard call={call} held={held} />
  ) : (
    <p role="status">{t(calls.isPending ? 'loadingApproval' : 'missingApproval')}</p>
  )
}

export function CapabilityActionCard({
  call,
  showResult = true,
  held = false,
}: {
  held?: boolean
  call: api.CapabilityCall
  showResult?: boolean
}) {
  const history = useTranslations('externalHistory')
  const reasonText = useTranslations('formalIntake.approvalReason')
  const detail = call.detail.execution_kind === 'registry_script' ? null : call.detail
  const program = call.detail.execution_kind === 'registry_script' ? call.detail.source : null
  const entry = call.detail.execution_kind === 'registry_script' ? call.detail.entry_key : undefined
  const programReview =
    call.detail.execution_kind === 'registry_script' ? call.detail.review : undefined
  const purpose = program?.program_contract?.purpose ?? detail?.purpose
  const external =
    !!detail &&
    (call.detail.execution_kind === 'formal_a2a' ||
      ['a2a_get_task', 'a2a_submit_task', 'a2a_cancel_task', 'a2a_reconcile_task'].includes(
        detail.tool.name,
      ))
  const isScript = ['skill_script', 'formal_script', 'registry_script'].includes(
    call.detail.execution_kind ?? '',
  )
  const skillScript = call.detail.execution_kind === 'skill_script'
  const running = isScript && call.status === 'dispatching'
  const waiting =
    isScript &&
    !skillScript &&
    call.status === 'pending_dispatch' &&
    call.receipt_problem === 'slot_occupied_before_creation'
  const queue = call.status === 'pending_dispatch' ? call.queue_control : null
  const canStop = running || waiting || queue === 'cancel_wait'
  const result = call.detail.result
  const stopRequested =
    isScript &&
    typeof result === 'object' &&
    result !== null &&
    'stop_requested' in result &&
    result.stop_requested === true
  const renderResult =
    showResult &&
    !running &&
    call.detail.execution_kind !== 'formal_method_model' &&
    (!stopRequested || skillScript)
  const scriptResult = isScript ? api.scriptResultSchema.safeParse(call.detail.result) : null
  const t = useTranslations('capabilities'),
    { csrfToken, locale } = useWorkbench(),
    client = useQueryClient()
  const materialHash =
    call.detail.execution_kind === 'formal_function' ? call.detail.material_sha256 : undefined
  const decision = useMutation({
    mutationFn: async (answer: 'accept' | 'decline' | 'read_scope') => {
      return api.decide(
        call,
        answer === 'read_scope' ? 'accept' : answer,
        csrfToken,
        answer === 'read_scope',
      )
    },
    retry: false,
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['capability-calls', call.session_id] }),
        client.invalidateQueries({ queryKey: ['formal-method-invocations', call.session_id] }),
        client.invalidateQueries({ queryKey: workbenchKeys.pending }),
        client.invalidateQueries({ queryKey: ['workbench', 'review', call.interaction_id] }),
        client.invalidateQueries({ queryKey: ['workbench', 'expert'] }),
        client.invalidateQueries({ queryKey: ['workbench', 'conversation'] }),
        client.invalidateQueries({ queryKey: ['workbench', 'project'] }),
      ])
    },
  })
  const approval = detail?.approval
  const receipt = call.business_decision
  const basis = receipt?.method_basis
  const state =
    call.status === 'expired' && receipt?.status === 'cancelled' ? 'cancelled' : call.status
  const pending = state === 'awaiting_approval'
  const now = useNow({ updateInterval: pending ? 1000 : 30_000 })
  const expired = !!receipt?.expires_at && Date.parse(receipt.expires_at) <= now.getTime()
  const summary = pending && call.interaction_id && !external ? approval : null
  const pauseText = useTranslations('expert.schedule')
  const options =
    !held &&
    pending &&
    call.interaction_id &&
    (detail?.approval_token || programReview?.approval_token) &&
    receipt?.status === 'pending' &&
    !expired
      ? receipt.options
      : []
  const declineOnly = options.includes('decline') && !options.includes('accept')
  const material = useQuery({
    queryKey: ['material-read', call.session_id, call.id, call.digest],
    queryFn: () => api.previewMaterialRead(call),
    enabled: pending && !!materialHash,
    retry: false,
    refetchInterval: 15000,
  })
  const scope = pending && materialHash && material.isSuccess ? material.data : undefined
  const grant = scope?.receipt
  const active = grant?.state === 'active' && Date.parse(grant.expires_at) > now.getTime()
  const [withdrawal, setWithdrawal] = useState<{ preview: string; operation: string }>()
  const reviewing = !!withdrawal && withdrawal.preview === grant?.preview_id
  const permission = useMutation({
    mutationFn: async (action: 'grant' | 'withdraw') => {
      if (!scope) throw new Error('Material scope unavailable')
      if (action === 'grant') return api.consentMaterialRead(call, scope, csrfToken)
      if (!grant || !reviewing) throw new Error('Material path changed')
      return api.withdrawMaterialRead(grant, withdrawal.operation, csrfToken)
    },
    retry: false,
    onSettled: async () => {
      setWithdrawal(undefined)
      await material.refetch()
    },
  })
  const busy = decision.isPending || permission.isPending
  const effect = approval?.effect
  const repeatUntil =
    !external &&
    !materialHash &&
    effect === 'read' &&
    options.includes('accept_read_scope') &&
    approval?.read_until &&
    Date.parse(approval.read_until) > now.getTime()
      ? approval.read_until
      : null
  const stop = useMutation({
    mutationFn: () => api.stopAction(call.id, csrfToken),
    retry: false,
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['capability-calls', call.session_id] }),
        client.invalidateQueries({ queryKey: ['formal-method-invocations', call.session_id] }),
      ])
    },
  })
  return (
    <section className="bg-card text-card-foreground min-w-0 space-y-3 rounded-xl border p-3 [overflow-wrap:anywhere] sm:p-5">
      {summary && detail ? (
        <ConnectorSummary
          detail={detail}
          approval={summary}
          deadline={receipt?.expires_at}
          expired={expired}
        />
      ) : call.interaction_id ? (
        <p className="font-medium">{t('businessTitle')}</p>
      ) : null}
      {basis && (
        <p>{t('approvalStep', { step: basis.path.join(' / '), version: basis.version })}</p>
      )}
      {receipt?.reason && <p>{reasonText(receipt.reason)}</p>}
      {pending && basis?.decline_impact === 'end_execution' && <p>{t('endsExecution')}</p>}
      {!summary && (
        <h4 className="font-medium">
          {call.detail.execution_kind === 'formal_method_model'
            ? `${call.detail.method_title} · v${call.detail.reference.version}`
            : program
              ? `${program.name} · v${program.version}`
              : detail?.tool.name}{' '}
          · {t.has(`state.${state}`) ? t(`state.${state}`) : state}
        </h4>
      )}
      {pending && !summary && receipt?.expires_at && (
        <p>
          {t('replyBy')}{' '}
          <time dateTime={receipt.expires_at}>
            {new Date(receipt.expires_at).toLocaleString(locale)}
          </time>
        </p>
      )}
      {[
        'formal_mcp',
        'formal_a2a',
        'formal_script',
        'formal_function',
        'formal_instruction',
      ].includes(call.detail.execution_kind ?? '') ? (
        <p>{t('formalMethodCall')}</p>
      ) : null}
      {call.detail.execution_kind === 'formal_method_model' ? (
        <div className="space-y-1">
          <p>{t('formalModelMethodCall')}</p>
          <p>{t('formalMethodOperation', { tool: call.detail.tool.name })}</p>
          <details>
            <summary>{t('formalMethodReference')}</summary>
            <p className="break-all">
              {call.detail.reference.method_id} · v{call.detail.reference.version} ·{' '}
              {call.detail.reference.digest}
            </p>
            <p>
              {t('formalMethodSource', {
                name: call.detail.connection_name,
                revision: call.detail.revision,
              })}
            </p>
            <p className="break-all">{call.detail.source_asset_id}</p>
          </details>
        </div>
      ) : null}
      {call.detail.execution_kind === 'formal_probe' ? <p>{t('formalModelProbeCall')}</p> : null}
      {!summary && detail && (
        <p>
          {detail.connection_name}
          {detail.account_label && <> · {detail.account_label}</>}
        </p>
      )}
      {!summary && purpose ? (
        <p>
          {t('purpose')}：{purpose}
        </p>
      ) : null}
      {program && (
        <>
          {program.program_contract && (
            <p>
              {t('programEntry', {
                path: [program.program_contract.entrypoint.path, entry].filter(Boolean).join(' · '),
              })}
            </p>
          )}
          <p>{t('operationId', { id: call.id })}</p>
          {programReview?.skill && (
            <div className="space-y-2 rounded border p-3 text-sm [overflow-wrap:anywhere]">
              <p>
                {t('skillProgram', {
                  name: programReview.skill.name,
                  version: programReview.skill.version,
                })}
              </p>
              <ProgramUse use={programReview.skill} />
              {pending && programReview.skill.trigger && (
                <p className="font-medium">{t('confirmTrigger')}</p>
              )}
            </div>
          )}
          {programReview && (
            <>
              <p>
                {t('programTurn', {
                  turn: programReview.turn_id,
                  destination: programReview.destination,
                })}
              </p>
              <details open={pending}>
                <summary className="min-h-11 cursor-pointer py-2">{t('viewInput')}</summary>
                <pre className="bg-muted max-h-64 overflow-auto rounded p-2 text-xs break-all whitespace-pre-wrap">
                  {JSON.stringify(programReview.arguments, null, 2)}
                </pre>
              </details>
            </>
          )}
        </>
      )}
      {call.detail.execution_kind === 'formal_instruction' && (
        <p>{t('instructionQuote', call.detail.instruction_quote)}</p>
      )}
      {'registered_source' in call.detail &&
        call.detail.registered_source.kind.startsWith('registered_') && (
          <p className="break-all">
            {call.detail.registered_source.entry} · v{call.detail.registered_source.version} ·{' '}
            {call.detail.registered_source.digest}
          </p>
        )}
      {'program_files' in call.detail && !!call.detail.program_files?.length && (
        <OriginalList items={call.detail.program_files} />
      )}
      {call.detail.execution_kind === 'formal_script' ||
      call.detail.execution_kind === 'registry_script' ? (
        <p>
          {call.detail.script_quote.payment === 'recorded' && (
            <strong className="block">{t('recordedTerms')}</strong>
          )}
          {call.detail.script_quote.payment === 'simulation' && (
            <strong className="block">{t('simulationTerms')}</strong>
          )}
          {t('scriptQuote', {
            environment: call.detail.script_quote.environment,
            rate: call.detail.script_quote.per_container_second,
            currency: call.detail.script_quote.currency,
            maximum: call.detail.script_quote.maximum,
          })}
        </p>
      ) : null}
      {call.script_funding && (
        <p role="status" className="wrap-anywhere">
          {t(`funding.${call.script_funding}`)}
          {call.status === 'pending_dispatch' &&
            call.script_funding === 'sim_funds_short' &&
            (call.detail.execution_kind === 'formal_script' ||
              call.detail.execution_kind === 'registry_script') &&
            call.detail.script_quote.payment === 'simulation' && (
              <AccountLink
                currency={call.detail.script_quote.currency}
                label={t('funding.account', { currency: call.detail.script_quote.currency })}
              />
            )}
        </p>
      )}
      <LookupEvidence
        call={call}
        scope={approval?.browser ?? approval?.local}
        allowOriginal={showResult && !held}
      />
      {approval && detail && !summary && (
        <ConnectorTerms approval={approval} revision={detail.revision} />
      )}
      {approval &&
        (approval.granted || approval.origin) &&
        (approval.revoked ||
          (approval.read_until && Date.parse(approval.read_until) > now.getTime())) && (
          <ReadApprovalControl
            approvalId={approval.origin ?? call.id}
            sessionId={call.session_id}
            owner={call.owner_actor_id}
            revoked={approval.revoked}
          />
        )}
      {materialHash && <p className="break-all">SHA-256 {materialHash}</p>}
      {materialHash && pending && (
        <div className="bg-muted/50 space-y-2 rounded-md p-3 text-sm">
          <h5 className="font-medium">{t('materialTitle')}</h5>
          {material.isError ? (
            <RequestFailure error={material.error} retry={() => void material.refetch()} />
          ) : !scope ? (
            <p role="status">{t('loadingApproval')}</p>
          ) : (
            <>
              <p className="break-all">
                {t('materialVersion', {
                  id: scope.read.material_id,
                  version: scope.read.version_no,
                })}
              </p>
              <p>
                {t('materialExpiry', {
                  time: new Date(grant?.expires_at ?? scope.expires_at).toLocaleString(locale),
                })}
              </p>
              <details className="break-all">
                <summary className="cursor-pointer">
                  {t('materialPath', { count: scope.read.path.length })}
                </summary>
                <p>{t('materialTask', { id: scope.read.task_id })}</p>
                <ol className="ml-5 list-decimal">
                  {scope.read.path.map((node) => (
                    <li key={node.call_id}>
                      {node.method_id}
                      {node.version && ' · v' + node.version}
                      <p>{node.definition_digest}</p>
                      <p>{t('operationId', { id: node.call_id })}</p>
                    </li>
                  ))}
                </ol>
                {grant && (
                  <>
                    <p>{t('materialReceipt', { id: grant.grant_id, revision: grant.revision })}</p>
                    {grant.withdrawal_id && <p>{t('operationId', { id: grant.withdrawal_id })}</p>}
                  </>
                )}
              </details>
              {grant ? (
                <>
                  <p role="status">
                    {t(
                      active
                        ? 'materialActive'
                        : grant.state === 'revoked'
                          ? 'materialWithdrawn'
                          : 'materialExpired',
                    )}
                  </p>
                  {active && withdrawal && !reviewing && (
                    <p role="status">{t('materialChanged')}</p>
                  )}
                  {active &&
                    (reviewing ? (
                      <div className="space-y-2">
                        <p>{t('materialImpact')}</p>
                        <p>
                          {t('materialActivity', {
                            released: grant.released,
                            pending: grant.in_flight,
                          })}
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            variant="destructive"
                            disabled={busy}
                            onClick={() => permission.mutate('withdraw')}
                          >
                            {t('materialConfirm')}
                          </Button>
                          <Button
                            variant="outline"
                            disabled={busy}
                            onClick={() => setWithdrawal(undefined)}
                          >
                            {t('materialKeep')}
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <Button
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          setWithdrawal({
                            preview: grant.preview_id,
                            operation: crypto.randomUUID(),
                          })
                        }
                      >
                        {t('materialRevoke')}
                      </Button>
                    ))}
                </>
              ) : (
                <>
                  <p>{t('materialHint')}</p>
                  {options.includes('accept') && (
                    <Button
                      variant="outline"
                      disabled={busy || Date.parse(scope.expires_at) <= now.getTime()}
                      onClick={() => permission.mutate('grant')}
                    >
                      {t('allowMaterialRead')}
                    </Button>
                  )}
                </>
              )}
              {permission.isError &&
                (!grant || (active && permission.variables === 'withdraw')) && (
                  <RequestFailure error={permission.error} retry={() => void material.refetch()} />
                )}
            </>
          )}
        </div>
      )}
      {external ? (
        <p>
          {history('retired')}{' '}
          <Link
            className="underline"
            href={
              routes.agents(locale) +
              '?tab=external&connection=' +
              encodeURIComponent(call.connection_id ?? '')
            }
          >
            {history('title')}
          </Link>
        </p>
      ) : null}
      {declineOnly && (approval || programReview) ? (
        <p role="status">{t(programReview ? 'programUnavailable' : 'operationUnavailable')}</p>
      ) : pending && !external && !basis ? (
        <p className="text-muted-foreground text-sm leading-relaxed">{t('actionHint')}</p>
      ) : null}
      {pending && !options.length && (
        <p role="status">{held ? pauseText('held') : t('noDecision')}</p>
      )}
      {receipt?.choice && <p role="status">{t(`decisionReceipt.${receipt.choice}`)}</p>}
      {pending && !approval && !isScript && call.detail.execution_kind !== 'formal_instruction' && (
        <p>{t('unknownActionCost')}</p>
      )}
      {call.interaction_id && detail && (
        <details className="text-sm break-all">
          <summary className="cursor-pointer">{t('basis')}</summary>
          {summary && (
            <p>
              {t('toolOperation', { tool: detail.tool.name, operation: summary.operation })} ·{' '}
              <bdi>{summary.destination}</bdi>
            </p>
          )}
          <p>{t('exactAction', { revision: detail.revision })}</p>
          {basis && (
            <>
              <p>{t(basis.method_scope === 'envelope' ? 'allowsEarly' : 'requiresEach')}</p>
              <p>
                {t(
                  basis.approved === null
                    ? 'earlierUnverified'
                    : basis.approved
                      ? 'wasApproved'
                      : 'notApproved',
                  { revision: basis.revision },
                )}
              </p>
            </>
          )}
          {!pending && receipt?.expires_at && (
            <p>
              {t('decisionExpiry', { date: new Date(receipt.expires_at).toLocaleString(locale) })}
            </p>
          )}
          <p>{t('operationId', { id: call.id })}</p>
          <p>SHA-256 {call.digest}</p>
        </details>
      )}
      {detail && (
        <details className="text-sm" open={!effect}>
          <summary className="cursor-pointer">
            {t(effect === 'send' ? 'viewSend' : 'viewInput')}
          </summary>
          <pre className="bg-muted max-h-64 overflow-auto rounded p-2 text-xs break-all whitespace-pre-wrap">
            {JSON.stringify(detail.arguments, null, 2)}
          </pre>
        </details>
      )}
      {repeatUntil && (
        <p className="rounded-lg border px-3 py-2.5 text-sm leading-relaxed">
          <strong className="block font-medium">{t('repeatCondition')}</strong>{' '}
          {t('repeatLimit', { date: new Date(repeatUntil).toLocaleString(locale) })}
        </p>
      )}
      {options.length ? (
        <div className="flex flex-col gap-2 border-t pt-3 sm:flex-row sm:flex-wrap [&_button]:h-auto [&_button]:min-h-11 [&_button]:max-w-full [&_button]:py-2 [&_button]:whitespace-normal">
          {!external && options.includes('accept') ? (
            <Button
              disabled={busy || (!!materialHash && (!active || reviewing))}
              onClick={() => decision.mutate('accept')}
            >
              {t(
                materialHash ? 'runMaterialRead' : effect ? `approveEffect.${effect}` : 'allowOnce',
              )}
            </Button>
          ) : null}
          {repeatUntil && (
            <Button variant="outline" disabled={busy} onClick={() => decision.mutate('read_scope')}>
              {t('allowReadScope')}
            </Button>
          )}
          {options.includes('decline') && (
            <Button variant="outline" disabled={busy} onClick={() => decision.mutate('decline')}>
              {t(effect ? `declineEffect.${effect}` : 'decline')}
            </Button>
          )}
        </div>
      ) : null}
      {canStop || queue ? (
        <div className="space-y-2">
          {queue ? (
            <>
              <p role="status">{t(queue === 'task' ? 'taskQueue' : 'upstreamQueue')}</p>
              <p>{t('operationId', { id: call.id })}</p>
            </>
          ) : (
            <p role="status">
              {t(
                waiting
                  ? 'waitingForCapacity'
                  : stopRequested
                    ? skillScript
                      ? 'skillStopPending'
                      : 'scriptStopping'
                    : 'scriptRunning',
              )}
            </p>
          )}
          {canStop && (
            <Button
              variant="outline"
              disabled={
                stopRequested ||
                stop.isPending ||
                (stop.isError && requestFailureKind(stop.error) !== 'busy')
              }
              onClick={() => stop.mutate()}
            >
              {t(waiting || queue ? 'cancelWait' : 'stopScript')}
            </Button>
          )}
        </div>
      ) : call.status === 'unknown' || call.status === 'dispatching' ? (
        <p role="status">{t('unknownOutcome')}</p>
      ) : null}
      {stopRequested && !running ? (
        <p>{t(skillScript ? 'skillStopRecorded' : 'scriptStopRecorded')}</p>
      ) : null}
      {renderResult && scriptResult?.success ? (
        <div className="space-y-2 text-sm">
          <p>{t('scriptExit', { code: scriptResult.data.exit_code ?? '—' })}</p>
          {scriptResult.data.timed_out ? <p role="status">{t('scriptTimeout')}</p> : null}
          <StreamWarnings capture={scriptResult.data.capture} />
          {scriptResult.data.stdout ? (
            <pre className="max-h-64 overflow-auto whitespace-pre-wrap">
              {scriptResult.data.stdout}
            </pre>
          ) : null}
          {scriptResult.data.stderr ? (
            <pre className="max-h-64 overflow-auto whitespace-pre-wrap">
              {scriptResult.data.stderr}
            </pre>
          ) : null}
          {scriptResult.data.artifact_error ? <p>{scriptResult.data.artifact_error}</p> : null}
          {scriptResult.data.artifacts.map((artifact, index) => (
            <a
              key={index}
              className="block break-all underline"
              href={`/api/workbench/capability-calls/${call.id}/artifacts/${index}`}
              download
            >
              {t('downloadArtifact', { name: artifact.path })}
            </a>
          ))}
        </div>
      ) : renderResult && !stopRequested && !pending && call.detail.result != null ? (
        <details>
          <summary>{t('result')}</summary>
          <pre className="max-h-64 overflow-auto text-xs whitespace-pre-wrap">
            {JSON.stringify(call.detail.result, null, 2)}
          </pre>
        </details>
      ) : null}
      {decision.isError ? (
        <RequestFailure
          error={decision.error}
          retry={() =>
            void client.invalidateQueries({ queryKey: ['capability-calls', call.session_id] })
          }
        />
      ) : null}
      {stop.isError && !stopRequested && canStop && (
        <RequestFailure
          error={stop.error}
          retry={() =>
            void client.invalidateQueries({ queryKey: ['capability-calls', call.session_id] })
          }
        />
      )}
    </section>
  )
}
