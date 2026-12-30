'use client'

import { z } from 'zod'
import { routes } from '@/lib/workbench/routes'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { MatchCap, useMatchCap } from '@/components/workbench/match-cap'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { useWorkbench } from '@/lib/workbench/context'
import {
  type DutyDelivery,
  adoptVersion,
  changeDuty,
  readDuty,
  readHandoffVersions,
  readProjectDuty,
} from '../api/formal-expert'

function roundLink(task: string) {
  const query = new URLSearchParams(window.location.search)
  query.delete('formal_method')
  query.set('formalMatch', task)
  return '?' + query.toString()
}

export function HandoffVersions({ task }: { task: string }) {
  const t = useTranslations('expertContinuity')
  const { csrfToken } = useWorkbench()
  const [open, setOpen] = useState(false)
  const query = useQuery({
    queryKey: ['handoff-versions', task],
    queryFn: () => readHandoffVersions(task),
    enabled: open,
    retry: false,
  })
  const cap = useMatchCap('expert', 'adopt/' + task, open && !!query.data?.options.length)
  const adopt = useMutation({
    mutationFn: (opt: NonNullable<typeof query.data>['options'][number]) =>
      adoptVersion(task, csrfToken, opt.candidate.reference, opt.review_digest, cap.terms),
    onSuccess: () => query.refetch(),
  })
  return (
    <section>
      <Button
        variant="outline"
        onClick={() => {
          setOpen(true)
          if (open) void query.refetch()
        }}
      >
        {t('checkVersions')}
      </Button>
      {open && query.data && (
        <>
          {!!query.data.options.length && <MatchCap cap={cap} disabled={adopt.isPending} />}
          {query.data.options.length === 0 && <p>{t('noVersions')}</p>}
          {query.data.previous && (
            <p>
              {t('priorVersion', { version: query.data.previous.reference.version })} ·{' '}
              {Object.values(query.data.previous.declaration.promises).join(' / ')}
            </p>
          )}
          {query.data.options.map((opt) => (
            <div key={opt.review_digest}>
              <strong>
                {opt.candidate.declaration.title} · v{opt.candidate.reference.version}
              </strong>
              <p>{Object.values(opt.candidate.declaration.promises).join(' / ')}</p>
              <dl>
                {(['applies_when', 'excludes'] as const).map((key) => (
                  <div key={key}>
                    <dt>{t('fields.' + key)}</dt>
                    <dd>{opt.candidate.declaration[key].join(' / ') || '—'}</dd>
                  </div>
                ))}
              </dl>
              <details>
                <summary>{t('changes')}</summary>
                <dl>
                  {Object.entries(opt.changes).map(([key, values]) => (
                    <div key={key}>
                      <dt>{t.has('fields.' + key) ? t('fields.' + key) : key}</dt>
                      <dd>
                        <span>{t('before')}</span>{' '}
                        {typeof values.before === 'string'
                          ? values.before
                          : JSON.stringify(values.before)}
                      </dd>
                      <dd>
                        <span>{t('after')}</span>{' '}
                        {typeof values.after === 'string'
                          ? values.after
                          : JSON.stringify(values.after)}
                      </dd>
                    </div>
                  ))}
                </dl>
              </details>
              <code className="break-all">{opt.candidate.reference.digest}</code>
              {!query.data.adopted.some(
                (a) =>
                  a.reference.digest === opt.candidate.reference.digest &&
                  a.reference.version === opt.candidate.reference.version &&
                  a.reference.method_id === opt.candidate.reference.method_id,
              ) && (
                <Button disabled={adopt.isPending || !cap.valid} onClick={() => adopt.mutate(opt)}>
                  {t('adopt')}
                </Button>
              )}
            </div>
          ))}
          {query.data.adopted.map((a) => (
            <p key={a.task_id}>
              <a className="underline" href={roundLink(a.task_id)}>
                {t('openVersion', { version: a.reference.version })}
              </a>
            </p>
          ))}
        </>
      )}
      {(query.isError || adopt.isError) && <p role="alert">{t('unavailable')}</p>}
    </section>
  )
}

function DutyFacts({
  d,
  archived = false,
}: {
  d: NonNullable<Awaited<ReturnType<typeof readDuty>>>
  archived?: boolean
}) {
  const t = useTranslations('expertContinuity')
  const { locale } = useWorkbench()
  return (
    <>
      <p>
        {d.config.instruction} · v{d.config.reference.version} ·{' '}
        {t('cadence', { hours: d.config.interval_hours })}
        {' · '}
        {d.config.match_budget
          ? t('matchCap', { amount: d.config.match_budget.limit })
          : t('missingCap')}
      </p>
      {archived ? (
        <p>{t('archived')}</p>
      ) : (
        <>
          {d.paused ? (
            <p>{t('paused')}</p>
          ) : !d.problem && (d.approved || d.config.output === null) ? (
            <p>{t('next', { when: new Date(d.next_at).toLocaleString(locale) })}</p>
          ) : null}
          {d.problem && <p role="alert">{t('blocked', { reason: d.problem })}</p>}
          {d.config.output === null ? (
            <p>{t('noPrevious')}</p>
          ) : (
            !d.approved && !d.outstanding_input && <p>{t('awaiting')}</p>
          )}
          {d.outstanding_input && (
            <p>
              {t('awaitBinding', {
                name: d.outstanding_input.output,
                version: d.outstanding_input.version,
                when: new Date(d.outstanding_input.period).toLocaleString(locale),
              })}{' '}
              · {d.outstanding_input.sha256}
            </p>
          )}
          {d.approved && d.config.output && (
            <p>
              {t('released', { name: d.config.output })}{' '}
              {d.approved.version && (
                <>
                  · v{d.approved.version} · {d.approved.sha256}
                </>
              )}
            </p>
          )}
        </>
      )}
    </>
  )
}

export function ProjectDuty({ project, id }: { project: string; id: string }) {
  const t = useTranslations('expertContinuity')
  const { user, locale } = useWorkbench()
  const valid = z.uuid().safeParse(id).success
  const q = useQuery({
    queryKey: ['project-duty', user?.actorId, project, id],
    queryFn: () => readProjectDuty(id, project),
    enabled: valid,
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: 'always',
  })
  const d = q.data
  return (
    <section
      className="space-y-2 rounded-lg border p-4 text-sm [overflow-wrap:anywhere]"
      aria-labelledby="project-duty"
    >
      <h2 className="font-semibold" id="project-duty">
        {t('duty')}
      </h2>
      {!valid || q.isError ? (
        <p role="alert">{t('unavailable')}</p>
      ) : !d || q.isFetching ? (
        <p role="status">{t('loading')}</p>
      ) : (
        <>
          <DutyFacts d={d} archived={d.state === 'archived'} />
          {d.state !== 'archived' && d.outstanding_input && (
            <a
              className="mr-2 inline-flex min-h-11 items-center underline"
              href={routes.askExpert(locale, project) + '?formalMatch=' + d.origin}
            >
              {t('reviewPrior')}
            </a>
          )}
          {d.state !== 'archived' && (
            <a
              className="inline-flex min-h-11 items-center underline"
              href={routes.askExpert(locale, project) + '?formalMatch=' + d.current_match}
            >
              {t('current')}
            </a>
          )}
        </>
      )}
      {valid && (
        <Button
          variant="outline"
          className="ml-2 min-h-11"
          disabled={q.isFetching}
          onClick={() => void q.refetch()}
        >
          {t('checkDuty')}
        </Button>
      )}
    </section>
  )
}

export function ExpertDuty({
  origin,
  task,
  execution,
  delivery,
  question,
}: {
  origin: string
  task: string
  execution?: string
  delivery?: DutyDelivery | null
  question: string
}) {
  const t = useTranslations('expertContinuity')
  const { csrfToken, locale, user } = useWorkbench()
  const cache = useQueryClient()
  const key = ['expert-duty', user?.actorId, origin]
  const outputs = Object.keys(delivery?.slots ?? {})
  const [open, setOpen] = useState(false)
  const [instruction, setInstruction] = useState(question)
  const [hours, setHours] = useState('24')
  const [field, setField] = useState<string | null>(null)
  const slots = (field && delivery?.slots[field]) || []
  const [slot, setSlot] = useState('')
  const query = useQuery({
    queryKey: key,
    queryFn: async () => {
      const current = await readDuty(origin)
      if (current && current.origin !== origin) throw Error('Unexpected duty')
      return current
    },
    gcTime: 0,
    enabled: open,
    retry: false,
  })
  const save = useMutation({
    mutationFn: ({
      action,
      body,
    }: {
      action: Parameters<typeof changeDuty>[1]
      body: Record<string, unknown>
    }) => changeDuty(origin, action, csrfToken, body),
    retry: false,
    onMutate: () => cache.cancelQueries({ queryKey: key }),
    onSuccess: (result) => cache.setQueryData(key, result),
  })
  const d = query.data
  const revocable = d?.approved ?? d?.outstanding_input
  const busy = save.isPending || query.isFetching || query.isError || save.isError
  const cap = useMatchCap(
    'scheduled',
    'duty/' + origin,
    open && ((d === null && !!execution) || d?.config.match_budget === null),
  )
  return (
    <section className="space-y-2 [overflow-wrap:anywhere]">
      <Button
        variant="outline"
        disabled={save.isPending || query.isFetching}
        onClick={() => {
          setOpen(true)
          if (open)
            void query.refetch().then((latest) => {
              if (latest.isSuccess) save.reset()
            })
        }}
      >
        {open ? t('checkDuty') : t('duty')}
      </Button>
      {open && d === null && execution && delivery && (
        <div className="grid gap-2">
          <label>
            {t('instruction')}
            <textarea
              value={instruction}
              maxLength={1967}
              onChange={(e) => setInstruction(e.target.value)}
            />
          </label>
          <label>
            {t('hours')}
            <input type="number" min={1} value={hours} onChange={(e) => setHours(e.target.value)} />
          </label>
          <label>
            {t('field')}
            <select
              className="min-h-11 max-w-full"
              value={field === null ? '' : field ? 'output:' + field : 'none'}
              onChange={(e) => {
                setField(e.target.value === 'none' ? '' : e.target.value.slice('output:'.length))
                setSlot('')
              }}
            >
              <option value="" disabled>
                {t('field')}
              </option>
              <option value="none">{t('noPrevious')}</option>
              {outputs.map((o) => (
                <option key={o} value={'output:' + o}>
                  {o}
                </option>
              ))}
            </select>
          </label>
          {slots.length > 0 && (
            <label>
              {t('slot')}
              <select
                className="min-h-11 max-w-full"
                value={slot}
                onChange={(e) => setSlot(e.target.value)}
              >
                <option value="">{t('referenceOnly')}</option>
                {slots.map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </label>
          )}
          <MatchCap cap={cap} disabled={busy} />
          <p>{t('terms')}</p>
          <Button
            disabled={
              busy ||
              !cap.valid ||
              !instruction.trim() ||
              field === null ||
              (!!field && !outputs.includes(field)) ||
              (!!slot && !slots.includes(slot)) ||
              !Number.isSafeInteger(Number(hours)) ||
              Number(hours) < 1
            }
            onClick={() =>
              save.mutate({
                action: '',
                body: {
                  instruction: instruction.trim(),
                  interval_hours: Number(hours),
                  match_budget: cap.terms,
                  output: field || null,
                  value_slot: slot || null,
                },
              })
            }
          >
            {t('create')}
          </Button>
        </div>
      )}
      {open && d && (
        <div className="space-y-2">
          <DutyFacts d={d} />
          {d.config.match_budget === null ? (
            <>
              <MatchCap cap={cap} disabled={busy} />
              <p>{t('confirmHint')}</p>
              <Button
                disabled={busy || !d.paused || !cap.valid}
                onClick={() =>
                  save.mutate({
                    action: '/budget',
                    body: { revision: d.revision, match_budget: cap.terms },
                  })
                }
              >
                {t('confirmCap')}
              </Button>
            </>
          ) : (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => save.mutate({ action: '/state', body: { paused: !d.paused } })}
            >
              {t(d.paused ? 'resume' : 'pause')}
            </Button>
          )}
          {d.current_match !== task && (
            <a className="underline" href={roundLink(d.current_match)}>
              {t('current')}
            </a>
          )}
          {revocable && (
            <div>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() =>
                  save.mutate({
                    action: '/withdrawal',
                    body: { execution_id: revocable.execution, revision: d.revision },
                  })
                }
              >
                {t('withdraw')}
              </Button>
            </div>
          )}
          {!d.approved && d.config.material_slot && <p role="alert">{t('oldInput')}</p>}
          {!d.paused &&
            !revocable &&
            !d.config.material_slot &&
            d.current_match === task &&
            execution &&
            delivery &&
            d.config.output &&
            outputs.includes(d.config.output) && (
              <div className="space-y-2">
                <p>
                  {t('scope', {
                    name: d.config.output,
                    version: delivery.version,
                    when: new Date(d.next_at).toLocaleString(locale),
                    target: d.config.value_slot || t('referenceOnly'),
                  })}
                </p>
                <p className="break-all">SHA-256 · {delivery.sha256}</p>
                <Button
                  className="h-auto min-h-11 max-w-full whitespace-normal"
                  disabled={busy}
                  onClick={() =>
                    save.mutate({
                      action: '/output',
                      body: {
                        execution_id: execution,
                        revision: d.revision,
                        artifact: delivery.artifact,
                        version: delivery.version,
                        sha256: delivery.sha256,
                        output: d.config.output,
                      },
                    })
                  }
                >
                  {t('release', { name: d.config.output })}
                </Button>
              </div>
            )}
        </div>
      )}
      {open && query.isFetching && <p role="status">{t('loading')}</p>}
      {(query.isError || save.isError) && <p role="alert">{t('uncertain')}</p>}
    </section>
  )
}
