'use client'

import { BillingLinks } from './billing-links'
import { useEffect, useState } from 'react'
import { executionEvidenceSchema, type ExecutionEvidence } from '@/contracts/workbench-v2'
import { getJson, seg } from '@/lib/workbench/http'
import { ReportRuntimeIssue } from './report-runtime-issue'
import { useLocale, useTranslations } from 'next-intl'
import { ContainerUsage } from '@/components/issue-evidence/program-receipt'

import type { AttemptDispatch } from '@/lib/workbench/agent-dispatch'

export function AgentDetails({ assignment }: { assignment?: AttemptDispatch }) {
  const t = useTranslations('agentDispatch')
  const rules = useTranslations('collaborationRules')
  const [open, setOpen] = useState(false)
  if (!assignment) return null
  return (
    <>
      {assignment.ai_role === 'not_required' && (
        <p className="text-muted-foreground text-xs leading-5">{t('program')}</p>
      )}
      {assignment.ai_role !== 'not_required' && assignment.recovered && (
        <p className="text-muted-foreground text-xs leading-5">{t('recovered')}</p>
      )}
      <details
        onToggle={(e) => setOpen(e.currentTarget.open)}
        className="text-muted-foreground text-xs leading-5"
      >
        <summary className="hover:text-foreground cursor-pointer">{t('details')}</summary>
        {assignment.ai_role !== 'not_required' && (
          <>
            <p>
              {t('description', {
                version: assignment.definition_version,
                role: t(`role.${assignment.ai_role}`),
                roleVersion: assignment.role_version,
              })}
            </p>
            {assignment.platform_budget && (
              <p>
                {assignment.platform_budget.limit
                  ? t('turnLimit', { amount: assignment.platform_budget.limit })
                  : t('noTurnSpend')}
              </p>
            )}
            {assignment.planned_model && assignment.model_source && (
              <p className="break-words">
                {t('planned', {
                  model: assignment.planned_model.model,
                  provider: assignment.planned_model.provider,
                  source: t('selection.' + assignment.model_source),
                })}
                {assignment.model_connection && assignment.credential_revision && (
                  <>
                    {' '}
                    ·{' '}
                    {t('connection', {
                      id: assignment.model_connection.credential_id.slice(0, 8),
                      revision: assignment.credential_revision,
                    })}
                  </>
                )}
              </p>
            )}
            {assignment.collaboration && (
              <p>
                {rules('adopted', {
                  revision: assignment.collaboration.revision,
                  mode: rules('mode.' + assignment.collaboration.mode),
                  help: rules(assignment.collaboration.allow_requests ? 'byRequest' : 'noRequest'),
                })}
              </p>
            )}
            {assignment.previousVersion && (
              <p>
                {t('changed', {
                  from: assignment.previousVersion,
                  to: assignment.definition_version,
                })}
              </p>
            )}
            <p>{t(assignment.human_role === 'session_owner' ? 'owner' : 'automatic')}</p>
            {assignment.role_phase && <p>{t(`phase.${assignment.role_phase}`)}</p>}
          </>
        )}
        {open && (
          <Evidence key={assignment.session + '/' + assignment.event} assignment={assignment} />
        )}
        {open && assignment.task && (
          <ReportRuntimeIssue task={assignment.task} event={assignment.event} />
        )}
      </details>
    </>
  )
}

function Evidence({ assignment }: { assignment: AttemptDispatch }) {
  const t = useTranslations('agentDispatch.evidence')
  const [record, setRecord] = useState<ExecutionEvidence | null | 'error'>(null)
  const [reload, setReload] = useState(0)
  const { session, event, ai_role } = assignment
  useEffect(() => {
    const controller = new AbortController()
    const read = async () => {
      try {
        const value = await getJson(
          executionEvidenceSchema,
          `/api/workbench/sessions/${seg(session)}/events/${seg(event)}/execution`,
          (input, init) => fetch(input, { ...init, signal: controller.signal }),
        )
        if (controller.signal.aborted) return
        if (
          value.session_id !== session ||
          value.source_id !== event ||
          (value.path !== 'unknown' &&
            value.path !== (ai_role === 'not_required' ? 'program' : 'agent'))
        ) {
          setRecord('error')
          return
        }
        setRecord(value)
      } catch {
        if (!controller.signal.aborted) setRecord('error')
      }
    }
    void read()
    const refocus = () => {
      controller.abort()
      setRecord(null)
      setReload((n) => n + 1)
    }
    window.addEventListener('focus', refocus)
    return () => {
      window.removeEventListener('focus', refocus)
      controller.abort()
    }
  }, [session, event, ai_role, reload])
  const refresh = () => {
    setRecord(null)
    setReload((n) => n + 1)
  }
  if (record === null) return <p role="status">{t('loading')}</p>
  return (
    <section className="mt-1 space-y-1 border-s ps-3 wrap-anywhere" aria-label={t('title')}>
      {record === 'error' ? (
        <p role="status">{t('error')}</p>
      ) : record.path === 'unknown' ? (
        <p>{t('unverified')}</p>
      ) : (
        <>
          <ExecutionSummary record={record} />
          {record.receipts.length > 0 && <BillingLinks receipts={record.receipts} />}
        </>
      )}
      <button
        type="button"
        className="text-foreground underline underline-offset-2"
        onClick={refresh}
      >
        {t('refresh')}
      </button>
    </section>
  )
}

export function ExecutionSummary({ record }: { record: ExecutionEvidence }) {
  const locale = useLocale()
  const t = useTranslations('agentDispatch.evidence')
  const pending = t('pending')
  const reported = record.reported_model
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
      {record.path === 'agent' && (
        <>
          {record.member && (
            <>
              <dt>{t('assigned')}</dt>
              <dd>{t(`member.${record.member}`)}</dd>
            </>
          )}
          {record.isolation_check && (
            <>
              <dt>{t('isolation')}</dt>
              <dd>{t(`isolationCheck.${record.isolation_check}`)}</dd>
            </>
          )}
          <dt>{t('plan')}</dt>
          <dd>
            {record.planned ? `${record.planned.provider} / ${record.planned.model}` : pending}
          </dd>
          <dt>{t('actual')}</dt>
          <dd>
            {record.model_source === 'conflict' ? (
              t('conflict')
            ) : reported ? (
              <>
                {record.reported_provider && `${record.reported_provider} / `}
                {reported} · {t(record.model_source === 'provider' ? 'provider' : 'executor')}
              </>
            ) : (
              pending
            )}
          </dd>
          <dt>{t('family')}</dt>
          <dd>{record.reported_family ?? pending}</dd>
          {record.family_check && (
            <>
              <dt>{t('comparison')}</dt>
              <dd>{t(`familyCheck.${record.family_check}`)}</dd>
            </>
          )}
          <dt>{t('enabled')}</dt>
          <dd>
            {record.enabled_tools === null
              ? pending
              : record.enabled_tools.length === 0
                ? t('none')
                : record.enabled_tools.map((tool) => <p key={tool}>{tool}</p>)}
          </dd>
          <dt>{t('tokens')}</dt>
          <dd>{record.reported_tokens ?? pending}</dd>
        </>
      )}
      {(record.path === 'program' || record.operation_status) && (
        <>
          <dt>{t('operation')}</dt>
          <dd>{record.operation_status ? t(`status.${record.operation_status}`) : pending}</dd>
          {record.script_usage && (
            <ContainerUsage usage={record.script_usage} zh={locale.startsWith('zh')} />
          )}
        </>
      )}
      {record.path === 'agent' && (
        <>
          <dt>{t('calls')}</dt>
          <dd>
            {record.calls
              ? Object.entries(record.calls).map(([key, count]) => (
                  <p key={key}>
                    {t(`action.${key as keyof NonNullable<ExecutionEvidence['calls']>}`)} × {count}
                  </p>
                ))
              : pending}
          </dd>
        </>
      )}
      <dt>{t('fee')}</dt>
      <dd>
        {record.ledger_amount && record.ledger_currency
          ? `${record.ledger_amount} ${record.ledger_currency}`
          : pending}
      </dd>
    </dl>
  )
}
