'use client'

import { useTranslations } from 'next-intl'
import { useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useTurnModel } from '@/components/workbench/turn-model'
import { useWorkbench } from '@/lib/workbench/context'
import { WorkbenchError } from '@/lib/workbench/http'
import { useProjects, useConversations } from '@/lib/workbench/queries'

import { useReadingDraft, saveReadingDraft, type Source } from '../api/reading-draft'

export function ReadingDraft({ reference }: { reference: string | null }) {
  const t = useTranslations('readingDraft')
  const { user } = useWorkbench()
  const { valid, state } = useReadingDraft(reference, user?.actorId)
  if (!valid) return <p role="alert">{t('invalid')}</p>
  if (state.isError)
    return (
      <div role="alert">
        <p>{t('unavailable')}</p>
        <Button onClick={() => void state.refetch()}>{t('lookup')}</Button>
      </div>
    )
  if (!state.data) return <p role="status">{t('checking')}</p>
  const { source, prepared } = state.data
  return (
    <section className="mx-auto w-full max-w-2xl space-y-3 p-4 [overflow-wrap:anywhere]">
      <h1 className="text-lg font-semibold">
        {t('title')} · {t(source.purpose)}
      </h1>
      <p>
        {t('version', { version: source.version_no })} ·{' '}
        {source.kind === 'facts' ? (
          <>
            {t(source.rendition.layer)} ·{' '}
            {t('facts', { revision: source.rendition.rendition_no, number: source.number })}
            <span className="block text-sm">{source.rendition.row_id}</span>
          </>
        ) : (
          <>
            {source.rendition
              ? t(source.rendition.kind === 'pages' ? 'pageText' : 'text') +
                ' v' +
                source.rendition.rendition_no
              : t('original')}{' '}
            · {t(source.kind, { number: source.number, sheet: source.sheet + 1 })}{' '}
            {source.start !== null &&
              source.end !== null &&
              t('range', { start: source.start + 1, end: source.end })}
          </>
        )}
      </p>
      <p>{t('until', { time: new Date(source.expires_at).toLocaleString() })}</p>
      <p>{t('scope')}</p>
      {prepared ? (
        <article role="status" className="space-y-2 rounded-md border p-3">
          <strong>{t('saved')}</strong>
          <p>{prepared.question}</p>
          <p>
            {prepared.session_id
              ? t('revision', { revision: prepared.expected_revision ?? 0 }) +
                ' · ' +
                prepared.session_id
              : t('new') + (prepared.project_id ? ' · ' + prepared.project_id : '')}
          </p>
        </article>
      ) : (
        <ChooseDestination
          key={reference + ':' + user?.actorId}
          source={source}
          refresh={() => void state.refetch()}
        />
      )}
      <p className="text-muted-foreground text-sm">{t('back')}</p>
    </section>
  )
}

function ChooseDestination({ source, refresh }: { source: Source; refresh: () => void }) {
  const t = useTranslations('readingDraft')
  const { csrfToken } = useWorkbench()
  const projects = useProjects()
  const sessions = useConversations()
  const [target, pick] = useState('')
  const [question, edit] = useState('')
  const locked = useRef(false)
  const [status, set] = useState<'ready' | 'saving' | 'unknown' | 'rejected' | 'saved'>('ready')
  const frozen = status !== 'ready'
  const candidates = sessions.isSuccess
    ? sessions.data.filter(
        (row) =>
          row.kind === source.purpose && row.state_version !== undefined && row.wheel === 'user',
      )
    : []
  const places = projects.isSuccess ? projects.data.filter((row) => !row.archived) : []
  const key = (s: (typeof candidates)[number]) => s.id + '@' + s.state_version
  const selected = candidates.find((s) => key(s) === target)
  const create = target === 'new' && source.purpose === 'chat'
  const project = source.purpose === 'work' ? places.find((p) => target === p.id) : undefined
  const model = useTurnModel(
    selected
      ? { session: selected.id, revision: selected.state_version, project: selected.project_id }
      : create
        ? { kind: 'chat', project: null }
        : project
          ? { kind: 'work', project: project.id }
          : null,
    frozen,
  )
  const active = !!(selected || create || project)
  async function save() {
    if (locked.current || !active || !model.choice || !question.trim()) return
    locked.current = true
    set('saving')
    try {
      await saveReadingDraft(source.reference, csrfToken, {
        question: question.trim(),
        model_choice: model.choice,
        ...(selected
          ? { session_id: selected.id, expected_revision: selected.state_version }
          : project
            ? { project_id: project.id }
            : {}),
      })
      set('saved')
      refresh()
    } catch (e) {
      set(
        e instanceof WorkbenchError && [400, 401, 403, 404, 422].includes(e.status ?? 0)
          ? 'rejected'
          : 'unknown',
      )
    }
  }
  if (frozen)
    return (
      <div role="status">
        <p>{t(status)}</p>
        {status !== 'saving' && <Button onClick={refresh}>{t('lookup')}</Button>}
      </div>
    )
  return (
    <div className="space-y-3">
      <label className="block">
        {t('target')}
        <select
          value={active ? target : ''}
          onChange={(e) => pick(e.target.value)}
          className="bg-background block w-full rounded-md border p-2"
        >
          <option value="">{t('choose')}</option>
          {source.purpose === 'chat' && <option value="new">{t('newChat')}</option>}
          {source.purpose === 'work' &&
            places.map((p) => (
              <option key={p.id} value={p.id}>
                {t('newWork', { name: p.title })}
              </option>
            ))}
          {candidates.map((s) => (
            <option key={s.id} value={key(s)}>
              {s.title || t(s.kind)} · {s.id.slice(0, 8)} ·{' '}
              {t('revision', { revision: s.state_version! })}
            </option>
          ))}
        </select>
      </label>
      {sessions.isError || projects.isError ? (
        <p role="alert">{t('loadFailed')}</p>
      ) : source.purpose === 'expert' && sessions.isSuccess && !candidates.length ? (
        <p>{t('expertNeeded')}</p>
      ) : null}
      <label className="block">
        {t('question')}
        <Textarea value={question} maxLength={2000} onChange={(e) => edit(e.target.value)} />
      </label>
      {active && model.view}
      <Button disabled={!active || !question.trim() || !model.choice} onClick={() => void save()}>
        {t('save')}
      </Button>
    </div>
  )
}
