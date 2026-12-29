import { useMutation } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { ResourceSummary, useExecutionResources } from './execution-resources'
import { TaskModels } from './task-models'
import type { ModelChoices, ExecutionScope } from '../api/formal-expert-preparation'
import { useState, useEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { WorkbenchError } from '@/lib/workbench/http'
import { useWorkbench } from '@/lib/workbench/context'
import {
  type ExecutionStep,
  readExecutionPreview,
  readConfirmedExecution,
  submitExecution,
} from '../api/formal-expert-preparation'

export function ExecutionPreview({
  task,
  revision,
  onConfirmed,
  savedModels,
  onApply,
  reprice,
}: {
  task: string
  revision: number
  savedModels: ModelChoices
  onApply: (models: ModelChoices) => void
  reprice: boolean
  onConfirmed: () => void
}) {
  const t = useTranslations('formalIntake')
  const { csrfToken, user } = useWorkbench()
  const key = user?.actorId ? JSON.stringify(['approval-draft', user.actorId, task]) : null
  const receiptKey = key && 'execution-pending:' + key
  const [pending, setPending] = useState<string | null>(() => {
    try {
      return receiptKey && sessionStorage.getItem(receiptKey)
    } catch {
      return null
    }
  })
  function mark(value: string | null) {
    setPending(value)
    if (!receiptKey) return
    try {
      if (value) sessionStorage.setItem(receiptKey, value)
      else sessionStorage.removeItem(receiptKey)
    } catch {
      /* The open screen still remembers the in-flight confirmation. */
    }
  }
  const resources = useExecutionResources(key)
  const [choices, setChoices] = useState<string[]>([])
  const [increase, approveIncrease] = useState<string>()
  const [changed, setChanged] = useState(false)
  function save(next: string[]) {
    setChoices(next)
    if (key) {
      try {
        sessionStorage.setItem(key, JSON.stringify(next))
      } catch {
        /* Storage may be disabled. Keep this review in memory. */
      }
    }
  }
  const read = useMutation({
    mutationFn: async () => {
      const data = await readExecutionPreview(task, revision)
      if (data.task_id !== task || data.revision !== revision)
        throw new Error('Unexpected revision')
      return { ...data, reviewer: key }
    },
    onSuccess: (data) => {
      if (data.reviewer !== key) return
      approveIncrease(undefined)
      resources.restore(data.steps)
      let previous: string[] = []
      if (key) {
        try {
          const stored: unknown = JSON.parse(sessionStorage.getItem(key) ?? '[]')
          if (Array.isArray(stored)) previous = stored.filter((v) => typeof v === 'string')
        } catch {
          /* Start unchecked if the draft cannot be verified. */
        }
      }
      const restored = eligibleActions(data.steps)
        .map((a) => a.scope_id)
        .filter((id) => previous.includes(id))
      setChanged(restored.length !== previous.length)
      save(restored)
    },
    retry: false,
  })
  const requested = useRef(false)
  const check = read.mutate
  useEffect(() => {
    if (reprice && !pending && !requested.current) {
      requested.current = true
      check()
    }
  }, [reprice, check, pending])
  const [draft, setDraft] = useState<ModelChoices | null>(null)
  function completed() {
    mark(null)
    if (key) {
      try {
        sessionStorage.removeItem(key)
      } catch {
        /* Memory-only draft. */
      }
    }
    resources.clear()
    onConfirmed()
  }
  async function lookup(identity: string) {
    const receipt = await readConfirmedExecution(task)
    if (!receipt || JSON.stringify([receipt.revision, receipt.preview_digest]) !== identity)
      throw new Error('The original confirmation is still unresolved')
    return receipt
  }
  const recover = useMutation({
    mutationFn: lookup,
    onSuccess: completed,
    retry: false,
  })
  const submit = useMutation({
    mutationFn: async ({
      fingerprint,
      ids,
      grants,
    }: {
      fingerprint: string
      ids: string[]
      grants: ExecutionScope[]
    }) => {
      const identity = JSON.stringify([revision, fingerprint])
      if (pending) return lookup(pending)
      mark(identity)
      try {
        const receipt = await submitExecution(
          task,
          revision,
          fingerprint,
          csrfToken,
          ids,
          grants,
          increase === fingerprint,
        )
        if (receipt.revision !== revision || receipt.preview_digest !== fingerprint)
          throw new Error('Unexpected execution receipt')
        return receipt
      } catch (error) {
        if (
          error instanceof WorkbenchError &&
          [400, 403, 404, 409, 422].includes(error.status ?? 0)
        ) {
          mark(null)
          read.reset()
          throw error
        }
        return lookup(identity)
      }
    },
    onSuccess: completed,
    retry: false,
  })
  const result = !pending && read.data?.reviewer === key ? read.data : undefined
  const locked = submit.isPending || submit.isSuccess || !!pending || recover.isSuccess
  const available = eligibleActions(result?.steps ?? [])
  const grants = resources.values(result?.steps ?? [])
  const ready =
    result && !draft && !result.work_budget.blocked && !result.dispatch_gap && !result.issues.length
  return (
    <section className="min-w-0 space-y-2 [overflow-wrap:anywhere]">
      <Button
        type="button"
        variant="outline"
        disabled={read.isPending || locked || !!resources.editing || !!draft}
        onClick={() => read.mutate()}
      >
        {t('checkExecution')}
      </Button>
      {pending && !submit.isPending && (
        <div role="status">
          <p>{t('receiptPending')}</p>
          <Button
            type="button"
            disabled={recover.isPending}
            onClick={() => recover.mutate(pending)}
          >
            {t('checkReceipt')}
          </Button>
        </div>
      )}
      {submit.isError && !pending && !read.data && <p role="alert">{t('confirmationFailed')}</p>}
      {read.isError && <p role="alert">{t('previewFailed')}</p>}
      {result && (
        <>
          {result.object_batch && (
            <section>
              <p>
                {t('batchScope', {
                  count: result.object_batch.members.length,
                  maximum: result.object_batch.maximum,
                })}
              </p>
              <p>{t(result.object_batch.on_missing === 'stop' ? 'batchStop' : 'batchPartial')}</p>
              <ul>
                {result.object_batch.members.map((m) => (
                  <li key={m.step}>
                    {m.object_id} · {m.step}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {result.choices?.map((choice) => (
            <p key={choice.step}>
              {t('selectedByInput', {
                step: choice.step,
                input: choice.input,
                value: choice.value,
                method: choice.reference.method_id,
                version: choice.reference.version,
              })}
            </p>
          ))}
          {result.subexperts?.length ? (
            <details>
              <summary>{t('nestedExperts')}</summary>
              {result.scope_hours && <p>{t('nestedScope', { hours: result.scope_hours })}</p>}
              <ul>
                {result.subexperts.map((e) => (
                  <li key={e.path.join('/')}>
                    <strong>{e.title}</strong> · {e.path.join(' / ')} · v{e.reference.version}
                    <p className="break-all">
                      {e.reference.method_id} · {e.reference.digest}
                    </p>
                    <p>{t('nestedOutputs', { names: e.outputs.join(', ') })}</p>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          <section className="space-y-1 rounded-lg border p-3 text-sm wrap-anywhere">
            <h4 className="font-medium">{t('commissionLimit')}</h4>
            <p>
              {t('priorCosts', {
                unit: result.work_budget.currency,
                used: result.work_budget.used,
                held: result.work_budget.held,
                n: result.work_budget.pending,
              })}
            </p>
            <p>
              {t('proposedLimit', {
                current: result.work_budget.current ?? t('noPrevious'),
                proposed: result.work_budget.proposed ?? t('noCeiling'),
                available: result.work_budget.blocked
                  ? t('availabilityPending')
                  : (result.work_budget.available ?? t('noCeiling')),
                unit: result.work_budget.currency,
              })}
            </p>
            <p className="text-muted-foreground">{t('limitMeaning')}</p>
          </section>
          <p>
            {result.estimated_maximum === null
              ? t('unknownPrice')
              : t('priceCeiling', { amount: result.estimated_maximum })}
          </p>
          {result.review_budget && result.review_budget.maximum_with_reworks && (
            <p>
              {t('reviewBudget', {
                count: result.review_budget.max_reworks,
                amount: result.review_budget.maximum_with_reworks,
              })}
            </p>
          )}
          <TaskModels
            rows={result.model_rows}
            saved={savedModels}
            draft={draft}
            setDraft={setDraft}
            locked={locked || !!resources.editing}
            onApply={onApply}
          />
          {ready && result.steps.length > 0 && (
            <ResourceSummary
              steps={result.steps}
              hours={result.resource_hours}
              locked={locked}
              draft={resources}
            />
          )}
          <ol className="list-decimal pl-5">
            {result.steps.map((s) => (
              <li key={s.path.join('/')}>
                <strong>{s.title}</strong> · {s.path.join(' / ')} · v{s.reference.version}
                <p>
                  {t(
                    s.ai_role === 'reviewer'
                      ? 'reviewDuty'
                      : s.ai_role === 'executor'
                        ? 'executorDuty'
                        : 'programDuty',
                  )}
                </p>
                {s.review_phase && <p>{t(s.review_phase)}</p>}
                {s.independent_review_of && (
                  <p>{t('independentReviewOf', { step: s.independent_review_of })}</p>
                )}
                {s.account && <span> · {s.account}</span>}
                {s.quote && ' · ¥' + s.quote.maximum}
                {s.quote?.per_container_second && s.quote.maximum_seconds && (
                  <p>
                    {s.quote.payment === 'simulation' && (
                      <strong className="block">{t('simulationTerms')}</strong>
                    )}
                    {t('scriptRate', {
                      rate: s.quote.per_container_second,
                      seconds: s.quote.maximum_seconds,
                    })}
                  </p>
                )}
                {s.quote?.provider && (
                  <p>
                    {s.quote.provider} · {s.quote.model} {s.quote.family} · {s.quote.destination}{' '}
                    {s.quote.credential_id}
                    {s.quote.fields?.length ? ' · ' + s.quote.fields.join(', ') : ''}
                  </p>
                )}
                {s.material && (
                  <p className="break-all">
                    {s.material.material_id} · v{s.material.version_no} · SHA-256{' '}
                    {s.material.sha256}
                  </p>
                )}
                {s.permissions.map((p, i) => (
                  <p key={i}>
                    {[p.operations.join(', '), p.purpose, p.destination, p.fields.join(', ')]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                ))}
                {Object.entries(s.from_outputs).map(([name, ref]) => (
                  <p key={name}>
                    {t('fromOutput', { name, step: ref.step.join(' / '), output: ref.output })}
                  </p>
                ))}
              </li>
            ))}
          </ol>
          {ready && result.steps.length > 0 && (
            <fieldset disabled={locked} className="space-y-2 rounded-md border p-3 text-sm">
              <legend className="px-1 font-medium">{t('businessReview')}</legend>
              {changed && <p role="status">{t('selectionChanged')}</p>}
              {available.length > 0 && (
                <>
                  <p>{t('canApprove')}</p>
                  {result.business_approval_hours && (
                    <p>{t('approvalHours', { hours: result.business_approval_hours })}</p>
                  )}
                  <p className="text-muted-foreground">{t('optionalApproval')}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => save(available.map((a) => a.scope_id))}
                    >
                      {t('selectAvailable')}
                    </Button>
                    <Button type="button" variant="outline" size="sm" onClick={() => save([])}>
                      {t('clearAvailable')}
                    </Button>
                  </div>
                  {result.steps.map((step) => {
                    const a = step.business_approval
                    if (a?.reason !== 'eligible') return null
                    return (
                      <label
                        key={a.action_id}
                        className="bg-muted/50 flex items-start gap-2 rounded-md p-2"
                      >
                        <input
                          type="checkbox"
                          className="mt-1"
                          checked={choices.includes(a.scope_id)}
                          onChange={(e) =>
                            save(
                              e.target.checked
                                ? [...choices, a.scope_id]
                                : choices.filter((id) => id !== a.scope_id),
                            )
                          }
                        />
                        <span className="min-w-0 break-words">
                          <strong>{step.title}</strong> · {step.path.join(' / ')} · {a.operation}
                          {step.account && ' · ' + step.account}
                          {step.quote && ' · ' + t('priceCeiling', { amount: step.quote.maximum })}
                          {step.material && (
                            <span className="block break-all">
                              {step.material.material_id} · v{step.material.version_no}
                            </span>
                          )}
                          {step.permissions.map((permission, i) => (
                            <span key={i} className="block break-all">
                              {permission.purpose} · {permission.destination}
                            </span>
                          ))}
                          {step.approval_arguments && (
                            <code dir="auto" className="block break-all whitespace-pre-wrap">
                              {JSON.stringify(step.approval_arguments, null, 2)}
                            </code>
                          )}
                        </span>
                      </label>
                    )
                  })}
                </>
              )}
              {available.length < result.steps.length && (
                <>
                  <p className="font-medium">{t('laterApproval')}</p>
                  <ul className="list-disc space-y-1 pl-5">
                    {result.steps
                      .filter((s) => s.business_approval?.reason !== 'eligible')
                      .map((step) => (
                        <li key={step.path.join('/')}>
                          {step.title} · {step.path.join(' / ')} ·{' '}
                          {step.business_approval?.operation} ·{' '}
                          {t(`approvalReason.${step.business_approval?.reason ?? 'unresolved'}`)}
                        </li>
                      ))}
                  </ul>
                </>
              )}
            </fieldset>
          )}
          {result.dispatch_gap && result.dispatch_gap !== 'preview_incomplete' && (
            <p>{t(`previewIssues.${result.dispatch_gap}`)}</p>
          )}
          {ready && (
            <div className="space-y-2">
              {result.work_budget.increase && (
                <label className="flex min-h-11 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-5 shrink-0"
                    disabled={locked || read.isPending}
                    checked={increase === result.preview_digest}
                    onChange={(e) =>
                      approveIncrease(e.target.checked ? result.preview_digest : undefined)
                    }
                  />
                  {result.work_budget.proposed === null
                    ? t('approveUncapped')
                    : t('approveHigher', { amount: result.work_budget.proposed })}
                </label>
              )}
              <Button
                type="button"
                disabled={
                  locked ||
                  (result.work_budget.increase && increase !== result.preview_digest) ||
                  !key ||
                  !grants.length ||
                  grants.length !== result.steps.length ||
                  !!resources.editing
                }
                onClick={() =>
                  submit.mutate({
                    fingerprint: result.preview_digest,
                    grants,
                    ids: available
                      .filter((a) => choices.includes(a.scope_id))
                      .map((a) => a.action_id),
                  })
                }
              >
                {t('confirmExecution')}
              </Button>
            </div>
          )}
          {result.issues.map((issue, i) => (
            <p key={i}>
              {[
                issue.path.join(' / '),
                issue.slot,
                t.has(`previewIssues.${issue.code}`)
                  ? t(`previewIssues.${issue.code}`)
                  : issue.code,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          ))}
        </>
      )}
    </section>
  )
}

function eligibleActions(steps: ExecutionStep[]) {
  return steps.flatMap((s) =>
    s.business_approval?.reason === 'eligible' ? [s.business_approval] : [],
  )
}
