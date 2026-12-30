'use client'

import { useMutation, useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useSearchParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import { z } from 'zod'

import { FormalExpertStart } from '@/components/workbench/formal-expert-start'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useWorkbench } from '@/lib/workbench/context'
import { formalMethodReferenceSchema as pin } from '@/lib/workbench/formal-method-reference'
import type { ExpertSource } from '@/lib/workbench/start-formal-match'
import { routes } from '@/lib/workbench/routes'
import { readRound, selectVersion, endUnmatched } from '../api/formal-expert'
import type { ClarificationDraft } from '../model/intake-draft'
import { ExpertDuty } from './expert-continuity'
import { ExpertPreparation } from './formal-expert-preparation'
import { ChildHandoffs } from './child-handoffs'
import { PartialDelivery } from './partial-delivery'
import { TemporaryPlanning } from './temporary-planning'
import { FormalHandoff } from './formal-handoff'
import { ScopePreview } from './formal-expert-scope'

const terminal = new Set(['SUCCEEDED', 'CANCELLED', 'FAILED', 'REJECTED'])
const pinKey = (p: z.infer<typeof pin>) => [p.method_id, p.version, p.digest].join('/')

function MatchClarification({
  draft,
  prompt,
  question,
  project,
  from,
  task,
  blocked,
  onStarted,
}: {
  draft: ClarificationDraft
  prompt: string
  question: string
  project: string
  from: ExpertSource | null
  task: string
  blocked: boolean
  onStarted: (id: string, question: string) => void
}) {
  const t = useTranslations('formalIntake')
  const { answer: saved, editAnswer } = draft
  const { reply, replaceQuestion } =
    saved?.task === task && saved.prompt === prompt ? saved : { reply: '', replaceQuestion: false }
  const answer = reply.trim()
  const combined = question + '\n\n' + answer
  const revised = replaceQuestion ? answer : combined

  return (
    <div className="space-y-2">
      <p className="whitespace-pre-wrap">{prompt}</p>
      <label className="block space-y-1">
        <span>{t('replyLabel')}</span>
        <Textarea
          value={reply}
          rows={3}
          placeholder={t('replyPlaceholder')}
          onChange={(event) =>
            editAnswer({ task, prompt, replaceQuestion, reply: event.target.value })
          }
        />
      </label>
      {(combined.length > 2000 || replaceQuestion) && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={replaceQuestion}
            onChange={(event) =>
              editAnswer({ task, prompt, reply, replaceQuestion: event.target.checked })
            }
          />
          {t('replyReplace')}
        </label>
      )}
      {answer && revised.length > 2000 && <p role="status">{t('replyTooLong')}</p>}
      <FormalExpertStart
        project={project}
        from={from}
        task={task}
        question={revised}
        blocked={blocked || !answer || revised === question}
        actionLabel={t('replySubmit')}
        onStarted={onStarted}
      />
    </div>
  )
}

export function FormalExpertIntake({
  clarificationDraft,
  project,
  question,
  blocked = false,
  onRestore,
  onSubmitted,
  from,
}: {
  project: string
  from: ExpertSource | null
  question: string
  clarificationDraft: ClarificationDraft
  blocked?: boolean
  onRestore?: (value: string) => void
  onSubmitted: (value: string) => void
}) {
  const t = useTranslations('formalIntake')
  const { csrfToken, locale, user } = useWorkbench()
  const params = useSearchParams()
  const matches = params.getAll('formalMatch')
  const param = matches.length === 1 ? matches[0] : null
  const [task, setTask] = useState(param)
  const current = question.trim()
  const round = useQuery({
    queryKey: ['formal-expert-round', user?.actorId, project, task],
    gcTime: 0,
    enabled: !!task,
    retry: false,
    queryFn: async () => {
      const data = await readRound(task!)
      if (data.project_id !== project || data.task_id !== task) throw new Error('Unexpected match')
      return data
    },
    refetchInterval: (q) =>
      q.state.error || terminal.has(q.state.data?.execution_state ?? q.state.data?.state ?? '')
        ? false
        : 2000,
  })
  const original = round.data?.question
  useEffect(() => {
    if (original && onRestore) onRestore(original)
  }, [original, onRestore])
  const choice = useMutation({
    mutationFn: (reference: z.infer<typeof pin>) =>
      selectVersion(task!, csrfToken, reference, round.data!.formal!.review_digest),
    onSuccess: () => round.refetch(),
    retry: false,
  })
  const end = useMutation({
    mutationFn: (digest: string) => endUnmatched(task!, csrfToken, digest),
    onSuccess: () => round.refetch(),
    retry: false,
  })
  const same = original === current
  const result = same ? round.data?.formal : undefined
  const busy = !!task && !round.isError && (!round.data || !terminal.has(round.data.state))
  const clarification =
    !round.isError &&
    !round.data?.superseded_by &&
    !round.data?.execution &&
    !result?.selected &&
    !result?.ended
      ? result?.match.clarification
      : null
  const prior = round.data?.followup?.released
  function openRound(id: string, submittedQuestion: string) {
    onSubmitted(submittedQuestion)
    setTask(id)
    const url = new URL(window.location.href)
    url.searchParams.set('formalMatch', id)
    window.history.replaceState(window.history.state, '', url)
  }
  return (
    <section className="space-y-3" aria-label={t('title')}>
      {round.data?.source_materials && (
        <details className="text-sm">
          <summary>{t('sourceVersions', { count: round.data.source_materials.length })}</summary>
          <ul>
            {round.data.source_materials.map((pin) => (
              <li key={pin.material_id} className="break-all">
                {pin.material_id} · v{pin.version_no} · {pin.sha256}
              </li>
            ))}
          </ul>
        </details>
      )}
      {round.data?.followup && (
        <div>
          <a
            className="underline"
            href={'?formalMatch=' + encodeURIComponent(round.data.followup.origin)}
          >
            {t('sourceRequest')}
          </a>
          {prior && (
            <p className="break-all">
              {t('priorMaterial', { name: prior.output })} ·{' '}
              {'material' in prior ? (
                <>
                  {prior.material.material_id} · v{prior.material.version_no} ·{' '}
                  {prior.material.sha256}
                </>
              ) : (
                <>
                  {prior.artifact} · v{prior.version} · {prior.sha256}
                </>
              )}
            </p>
          )}
        </div>
      )}
      {!clarification && (
        <FormalExpertStart
          project={project}
          from={from}
          task={task}
          ended={round.data?.formal?.ended}
          question={current}
          blocked={
            blocked ||
            busy ||
            !!result ||
            (!!round.data?.execution && same) ||
            !!round.data?.superseded_by ||
            (!!task && !round.data)
          }
          onStarted={openRound}
        />
      )}
      {round.data?.superseded_by && (
        <a
          className="underline"
          href={(() => {
            const url = new URL(window.location.href)
            url.searchParams.set('formalMatch', round.data.superseded_by)
            return url.pathname + url.search
          })()}
        >
          {t('latest')}
        </a>
      )}
      {busy && (
        <p role="status">
          {t('working')}{' '}
          {round.data?.session_id && (
            <a
              className="underline"
              href={routes.projectConversation(locale, project, round.data.session_id)}
            >
              {t('round')}
            </a>
          )}
        </p>
      )}
      {round.isError && (
        <p role="alert">
          {t('unavailable')}{' '}
          <Button type="button" variant="outline" onClick={() => void round.refetch()}>
            {t('retry')}
          </Button>
        </p>
      )}
      {same &&
        round.data &&
        terminal.has(round.data.state) &&
        !round.data.execution &&
        !round.data.superseded_by &&
        !result && <p role="alert">{round.data.error || t('failed')}</p>}
      {same && round.data?.execution && round.data.session_id && (
        <div>
          <a
            className="underline"
            href={routes.projectConversation(locale, project, round.data.session_id)}
          >
            {t('openExecution')}
          </a>
          {round.data.execution_state &&
            ['FAILED', 'CANCELLED', 'REJECTED'].includes(round.data.execution_state) && (
              <p>{t('noFinalOutput')}</p>
            )}
          {['FAILED', 'CANCELLED', 'REJECTED'].includes(round.data.execution_state ?? '') && (
            <PartialDelivery task={round.data.execution.task_id} />
          )}
          {task && round.data.feedback && (
            <FormalHandoff
              task={task}
              question={current}
              result={round.data.feedback}
              reload={() => round.refetch()}
            />
          )}
          {task && round.data.delivery && !round.data.temporary_delivery && (
            <ExpertDuty
              key={task}
              task={task}
              origin={round.data.followup?.kind === 'duty' ? round.data.followup.origin : task}
              execution={round.data.execution.task_id}
              delivery={round.data.duty_delivery}
              question={current}
            />
          )}
          <ChildHandoffs task={round.data.execution.task_id} />
          {round.data.delivery && (
            <section aria-label={t('delivery')}>
              <h3>{t('delivery')}</h3>
              {round.data.temporary_delivery && <p>{t('temporaryDelivery')}</p>}
              <dl>
                {Object.entries(round.data.delivery).map(([key, value]) => (
                  <div key={key}>
                    <dt>{key}</dt>
                    <dd className="break-words whitespace-pre-wrap">
                      {typeof value === 'string' ? value : JSON.stringify(value, null, 2)}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
        </div>
      )}
      {result && !round.isError && (
        <>
          {!result.selected && (
            <p>{result.source === 'empty_directory' ? t('empty') : result.match.explanation}</p>
          )}
          {!result.selected && result.more && (
            <p className="text-muted-foreground text-sm">{t('partial')}</p>
          )}
          {task &&
            !result.selected &&
            !result.ended &&
            !round.data?.superseded_by &&
            result.next != null && (
              <FormalExpertStart
                key={task + ':' + result.next}
                project={project}
                from={from}
                task={task}
                question={current}
                initialOffset={result.next}
                actionLabel={t('continueSearch')}
                blocked={blocked || busy || round.isFetching}
                onStarted={openRound}
              />
            )}
          {result.ended ? (
            <p role="status">{t('ended')}</p>
          ) : result.match.outcome === 'no_match' ? (
            <Button
              variant="outline"
              disabled={end.isPending || round.isFetching}
              onClick={() => end.mutate(result.review_digest)}
            >
              {t('end')}
            </Button>
          ) : null}
          {end.isError && !result.ended && (
            <p role="alert">
              {t('endFailed')}{' '}
              <Button variant="outline" onClick={() => void round.refetch()}>
                {t('retry')}
              </Button>
            </p>
          )}
          {task &&
            result.planning_available &&
            !result.ended &&
            result.match.outcome === 'no_match' && (
              <TemporaryPlanning
                question={current}
                key={task}
                task={task}
                digest={result.review_digest}
                reload={() => round.refetch()}
              />
            )}
          {task &&
            (!result.ended || result.handoff) &&
            (result.match.outcome === 'no_match' || result.selected) && (
              <FormalHandoff
                key={task + result.review_digest}
                task={task}
                question={current}
                initialGap={result.match.explanation}
                result={result}
                reload={() => round.refetch()}
              />
            )}
          {task && clarification ? (
            <MatchClarification
              draft={clarificationDraft}
              key={task}
              prompt={clarification}
              question={current}
              task={task}
              project={project}
              from={from}
              blocked={blocked || busy}
              onStarted={openRound}
            />
          ) : (
            result.match.clarification && <p>{result.match.clarification}</p>
          )}
          {result.match.picks.map((p) => {
            const e = result.options.find((o) => pinKey(o.reference) === pinKey(p.reference))
            if (!e) return null
            return (
              <article key={pinKey(p.reference)} className="space-y-2 rounded-lg border p-3">
                <h3 className="font-medium">
                  {e.declaration.title} · v{p.reference.version}
                </h3>
                <p>{p.reason}</p>
                <ul className="list-disc pl-5">
                  {p.coverage.map((c) => (
                    <li key={c.requirement}>
                      {result.match.requirements.find((r) => r.id === c.requirement)?.statement} —{' '}
                      {e.declaration.promises[c.promise]}
                      {e.declaration.conditions?.[c.promise] && (
                        <p>{t('condition', { value: e.declaration.conditions[c.promise].when })}</p>
                      )}
                    </li>
                  ))}
                </ul>
                {!!e.declaration.excludes.length && (
                  <p>{t('excludes', { value: e.declaration.excludes.join(' · ') })}</p>
                )}
                {p.limitations.map((v, i) => (
                  <p key={i}>{v}</p>
                ))}
                {result.selected ? (
                  pinKey(result.selected) === pinKey(p.reference) && (
                    <p role="status">{t('selected')}</p>
                  )
                ) : (
                  <Button
                    variant="outline"
                    disabled={choice.isPending || round.isFetching}
                    onClick={() => choice.mutate(p.reference)}
                  >
                    {t('choose')}
                  </Button>
                )}
              </article>
            )
          })}
          {result.selected && result.scope_preview && task && (
            <>
              <ScopePreview scope={result.scope_preview} />
              <ExpertPreparation
                key={task + result.review_digest}
                task={task}
                onConfirmed={() => void round.refetch()}
                fingerprint={result.review_digest}
                scope={result.scope_preview}
              />
            </>
          )}
          {choice.isError && (
            <p role="alert">
              {t('unavailable')}{' '}
              <Button variant="outline" onClick={() => void round.refetch()}>
                {t('retry')}
              </Button>
            </p>
          )}
        </>
      )}
    </section>
  )
}
