'use client'

import { useEffect, useEffectEvent, useState, useRef, type RefObject } from 'react'
import { PermissionNotice, usePermission } from './explanation-permission'
import { useTranslations, useFormatter } from 'next-intl'
import { Button } from '@/components/ui/button'
import { useEditor } from '../host'
import {
  type AssistanceAction,
  type AssistanceRequest,
  type AssistanceQuote,
  type AssistanceReceipt,
} from '@/lib/program-editor/assistance'
import { pendingSubmission } from './pending-submission'
import { TurnPrice } from './turn-receipt'
import type { useProgramDraft } from './use-program-draft'

type Draft = ReturnType<typeof useProgramDraft>
type View = { offer: AssistanceQuote; request: AssistanceRequest } | AssistanceReceipt
type Props = {
  requirements?: string
  opening: RefObject<string | undefined>
  draft: Draft
  disabled: boolean
  canExplain: boolean
  onBusy: (value: boolean) => void
}
const textStyle =
  'bg-muted max-h-52 overflow-auto rounded p-3 whitespace-pre-wrap [overflow-wrap:anywhere]'

export function ProgramAssistance({
  requirements,
  draft,
  disabled,
  canExplain,
  onBusy,
  opening,
}: Props) {
  const t = useTranslations('programAssistance')
  const {
    user,
    csrfToken,
    readDraft,
    reviewAssistance,
    readAssistance,
    authorizeAssistance,
    decideAssistance,
  } = useEditor()
  const [form, show] = useState<AssistanceAction>()
  const [view, display] = useState<View>()
  const [message, notify] = useState<'empty' | 'unavailable' | 'unknown' | 'storage' | 'conflict'>()
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const anchor = ['program-assistance', user?.actorId, draft.id].join('/')
  const pending = pendingSubmission(anchor)
  const choice = (operation: string) => pendingSubmission(anchor + '/' + operation)
  const [original, remember] = useState(pending.read)
  const { base, fields } = draft
  const hasCode = !!fields.content.trim()
  const paused = disabled || busy || !!draft.busy || draft.locked || !!draft.remote
  const editable = !paused && !draft.moved && !draft.dirty && !draft.error
  const current =
    view && 'offer' in view && base && !draft.dirty && base.stamp === view.request.stamp
  const row = view && 'state' in view ? view : null
  const decisionPending = row ? !!choice(row.operation_id).read() : false
  const uncertain = !!original || decisionPending
  const control = usePermission(
    anchor,
    draft.id,
    opening,
    canExplain && editable && !uncertain && !view && !form && base && user?.actorId
      ? { stamp: base.stamp, revision: base.revision }
      : null,
    (receipt) => {
      show(undefined)
      display(receipt)
    },
  )
  const permitted =
    control.permission?.revision === base?.revision && control.permission?.status === 'allowed'
  const waiting =
    !paused &&
    !uncertain &&
    control.permission?.status === 'used' &&
    row &&
    row.operation_id === control.permission.operation_id &&
    (row.state === 'queued' || row.state === 'processing')
      ? row.operation_id
      : undefined
  const refresh = useEffectEvent(async (operation: string, signal: AbortSignal) => {
    try {
      const result = await readAssistance(draft.id, { operation })
      if (result && !signal.aborted) display(result)
    } catch {
      if (!signal.aborted) notify('unknown')
    }
  })
  useEffect(() => {
    if (!waiting) return
    const controller = new AbortController()
    let remaining = 15
    let timer: ReturnType<typeof setTimeout>
    async function poll(operation: string) {
      await refresh(operation, controller.signal)
      if (!controller.signal.aborted && --remaining > 0)
        timer = setTimeout(() => void poll(operation), 2000)
    }
    timer = setTimeout(() => void poll(waiting), 1500)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [waiting])
  const change = (value?: AssistanceAction) => {
    opening.current = undefined
    show(value)
    display(undefined)
    notify(undefined)
  }
  const perform = async (task: () => Promise<void>) => {
    if (running.current || !user?.actorId) return
    running.current = true
    setBusy(true)
    onBusy(true)
    notify(undefined)
    try {
      await task()
    } catch {
      const op = pending.read()
      notify(
        op === undefined
          ? 'storage'
          : op || (row && choice(row.operation_id).read())
            ? 'unknown'
            : 'unavailable',
      )
    } finally {
      remember(pending.read())
      running.current = false
      onBusy(false)
      setBusy(false)
    }
  }
  const receive = async (result: AssistanceReceipt) => {
    const key = choice(result.operation_id)
    pending.clear(result.operation_id)
    show(undefined)
    display(result)
    if (result.decision_id) key.clear(result.decision_id)
    if (result.applied_revision && (base?.revision ?? 0) < result.applied_revision) {
      const latest = await readDraft(draft.id)
      draft.applied(latest, result.applied_revision)
    }
  }
  const history = (position: { operation: string } | { before: string } | null) =>
    perform(async () => {
      const id = pending.read()
      const result = await readAssistance(draft.id, id ? { operation: id } : position)
      if (result) await receive(result)
      else notify(id ? 'unknown' : 'empty')
    })
  const preview = (input: Omit<AssistanceRequest, 'revision' | 'stamp'>) =>
    perform(async () => {
      const saved = base ?? (await draft.flush('save'))
      if (!saved) throw Error()
      const request = { ...input, revision: saved.revision, stamp: saved.stamp }
      const result = await reviewAssistance(draft.id, request, csrfToken)
      if ('state' in result) await receive(result)
      else display({ offer: result, request })
    })
  const confirm = () =>
    perform(async () => {
      if (!editable || !current || !view || !('offer' in view)) throw Error()
      const result = await pending.submit((operation) =>
        authorizeAssistance(draft.id, view.request, view.offer.basis, operation, csrfToken),
      )
      await receive(result)
    })
  const choose = (action: 'adopt' | 'dismiss') =>
    perform(async () => {
      if (!base || !row || !editable || uncertain) throw Error()
      const result = await choice(row.operation_id).submit((decision) =>
        decideAssistance(base, row, action, decision, csrfToken),
      )
      await receive(result)
    })
  return (
    <section
      className="min-w-0 space-y-3 text-sm [overflow-wrap:anywhere]"
      aria-label={t('heading')}
    >
      <div className="flex flex-wrap gap-2">
        {!uncertain && (
          <>
            <Button
              type="button"
              variant="outline"
              disabled={paused}
              onClick={() => change(hasCode ? 'revise' : 'compose')}
            >
              {t(hasCode ? 'revise' : 'compose')}
            </Button>
            {canExplain && !control.unknown && !permitted && (
              <Button
                type="button"
                variant="outline"
                disabled={paused}
                onClick={() => change('explain')}
              >
                {t('explain')}
              </Button>
            )}
          </>
        )}
        {(base || original) && (
          <Button
            type="button"
            variant="outline"
            disabled={paused}
            onClick={() => history(row && decisionPending ? { operation: row.operation_id } : null)}
          >
            {t(uncertain ? 'lookup' : 'history')}
          </Button>
        )}
      </div>
      {busy && <p role="status">{t('busy')}</p>}
      <PermissionNotice
        control={control}
        paused={paused || uncertain}
        revision={base?.revision}
        row={row}
        perform={perform}
      />
      {message && <p role="alert">{t(message)}</p>}
      {uncertain && !message && <p role="status">{t('unknown')}</p>}
      {!uncertain && form && !row && !view && (
        <Scope
          key={form}
          action={form}
          initialRequirements={form === 'compose' ? requirements : undefined}
          content={fields.content}
          disabled={paused}
          ready={
            editable && (form === 'compose' ? !hasCode : form === 'explain' ? canExplain : hasCode)
          }
          preview={preview}
          cancel={() => change()}
        />
      )}
      {!uncertain && view && 'offer' in view && (
        <div className="space-y-2 rounded-lg border p-3">
          <h3 className="font-medium">
            {t(view.request.action)} · {t('revision', { revision: view.request.revision })}
          </h3>
          <TurnPrice view={view.offer} />
          <p>{t('scope')}</p>
          {(['requirements', 'excerpt', 'input_schema', 'output_schema'] as const).map(
            (k) =>
              view.offer.material[k] !== undefined && (
                <div key={k}>
                  <p>{t(k)}</p>
                  <pre className={textStyle}>
                    <bdi>{view.offer.material[k]}</bdi>
                  </pre>
                </div>
              ),
          )}
          {!current && <p role="alert">{t('conflict')}</p>}
          {view.request.action === 'explain' && <p>{t('deferHint')}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" disabled={paused} onClick={() => change()}>
              {t('manual')}
            </Button>
            <Button
              type="button"
              disabled={!current || !editable || original === undefined}
              onClick={confirm}
            >
              {t('authorize')}
            </Button>
            {view.request.action === 'explain' && (
              <Button
                type="button"
                variant="outline"
                className="min-h-11 max-w-full whitespace-normal"
                disabled={
                  !current || !editable || control.unknown !== null || original === undefined
                }
                onClick={() =>
                  perform(async () => {
                    change()
                    await control.allow(view.request, view.offer)
                  })
                }
              >
                {t('defer')}
              </Button>
            )}
          </div>
        </div>
      )}
      {row && (
        <Result
          row={row}
          draft={draft}
          locked={paused || uncertain}
          editable={editable && !uncertain}
          choose={choose}
          refresh={() => history({ operation: row.operation_id })}
          older={() => history({ before: row.operation_id })}
          hide={() => change()}
        />
      )}
    </section>
  )
}

function Scope({
  initialRequirements,
  action,
  content,
  ready,
  disabled,
  cancel,
  preview,
}: {
  initialRequirements?: string
  action: AssistanceAction
  content: string
  ready: boolean
  disabled: boolean
  cancel: () => void
  preview: (input: Omit<AssistanceRequest, 'revision' | 'stamp'>) => void
}) {
  const t = useTranslations('programAssistance')
  const [requirements, change] = useState(initialRequirements ?? '')
  const [include, select] = useState(false)
  const [first, start] = useState('')
  const [last, end] = useState('')
  const lines = content.split('\n')
  const excerpt = action !== 'compose'
  const writing = action !== 'explain'
  const valid =
    Number.isInteger(+first) &&
    Number.isInteger(+last) &&
    +first > 0 &&
    +last >= +first &&
    +last <= lines.length
  const fragment = valid ? lines.slice(+first - 1, +last).join('\n') : ''
  const ranges = [
    ['first', first, start],
    ['last', last, end],
  ] as const
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-3 rounded-lg border p-3">
      <legend>{t(action)}</legend>
      <p>{t(writing ? 'draftHint' : 'explainHint')}</p>
      {writing && (
        <label className="block">
          {t('requirements')}
          {requirements.length > 4000 && <span role="alert">{t('tooLong')}</span>}
          <textarea
            rows={3}
            className="block w-full rounded border p-2"
            maxLength={4000}
            value={requirements}
            onChange={(e) => change(e.target.value)}
          />
        </label>
      )}
      {excerpt && (
        <>
          <p>{t('select', { count: lines.length })}</p>
          <div className="grid grid-cols-2 gap-3">
            {ranges.map(([k, v, set]) => (
              <label key={k}>
                {t(k)}
                <input
                  type="number"
                  min={1}
                  max={lines.length}
                  className="block min-h-11 w-full min-w-0 rounded border p-2"
                  inputMode="numeric"
                  value={v}
                  onChange={(e) => set(e.target.value)}
                />
              </label>
            ))}
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              start('1')
              end(String(lines.length))
            }}
          >
            {t('all')}
          </Button>
          {valid && (
            <pre className={textStyle}>
              <bdi>{fragment}</bdi>
            </pre>
          )}
        </>
      )}
      {writing && (
        <label className="flex min-h-11 items-center gap-2">
          <input type="checkbox" checked={include} onChange={(e) => select(e.target.checked)} />
          {t('include')}
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" onClick={cancel}>
          {t('manual')}
        </Button>
        <Button
          type="button"
          disabled={
            !ready ||
            (writing && (!requirements.trim() || requirements.length > 4000)) ||
            (excerpt && !fragment.trim())
          }
          onClick={() =>
            preview({
              action,
              requirements,
              include_interface: include,
              first_line: excerpt ? +first : null,
              last_line: excerpt ? +last : null,
            })
          }
        >
          {t('preview')}
        </Button>
      </div>
    </fieldset>
  )
}

function Result({
  row,
  draft,
  editable,
  locked,
  refresh,
  older,
  hide,
  choose,
}: {
  row: AssistanceReceipt
  draft: Draft
  editable: boolean
  locked: boolean
  refresh: () => void
  older: () => void
  hide: () => void
  choose: (action: 'adopt' | 'dismiss') => void
}) {
  const t = useTranslations('programAssistance')
  const fmt = useFormatter()
  const proposal = row.proposal
  const matches = row.current && draft.base?.revision === row.revision && !draft.dirty
  const original =
    matches && row.first_line && row.last_line
      ? draft.fields.content
          .split('\n')
          .slice(row.first_line - 1, row.last_line)
          .join('\n')
      : null
  return (
    <section className="space-y-2 rounded-lg border p-3">
      <h3 className="font-medium">
        {t(row.action)} · {t('revision', { revision: row.revision })}
      </h3>
      <p role="status">{t(row.state)}</p>
      <TurnPrice view={row} />
      <p>
        {fmt.dateTime(new Date(row.request_time), { dateStyle: 'medium', timeStyle: 'medium' })}
      </p>
      <p>
        {t('operation')} <bdi>{row.operation_id}</bdi>
      </p>
      {row.applied_revision && <p>{t('applied', { revision: row.applied_revision })}</p>}
      {proposal && (
        <>
          {!matches && <p role="alert">{t('conflict')}</p>}
          {original && (
            <>
              <p>{t('original')}</p>
              <pre className={textStyle}>
                <bdi>{original}</bdi>
              </pre>
            </>
          )}
          <h4 className="font-medium">{t('candidate')}</h4>
          {'code' in proposal ? (
            <>
              <pre className={textStyle}>
                <bdi>{proposal.code}</bdi>
              </pre>
              <p>{proposal.changes}</p>
            </>
          ) : (
            <>
              <p>{proposal.purpose}</p>
              {proposal.parameters && (
                <p>
                  {t('parameters')} · {proposal.parameters}
                </p>
              )}
              {proposal.limitations && (
                <p>
                  {t('limitations')} · {proposal.limitations}
                </p>
              )}
            </>
          )}
          {proposal.questions && (
            <p>
              {t('questions')} · {proposal.questions}
            </p>
          )}
          <p>{t('adoptionHint')}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={!editable}
              onClick={() => choose('dismiss')}
            >
              {t('dismiss')}
            </Button>
            <Button type="button" disabled={!editable || !matches} onClick={() => choose('adopt')}>
              {t('adopt')}
            </Button>
          </div>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={locked} onClick={hide}>
          {t('close')}
        </Button>
        <Button type="button" variant="outline" disabled={locked} onClick={older}>
          {t('older')}
        </Button>
        <Button type="button" variant="outline" disabled={locked} onClick={refresh}>
          {t('lookup')}
        </Button>
      </div>
    </section>
  )
}
