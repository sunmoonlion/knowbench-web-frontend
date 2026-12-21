'use client'

import { useRef, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { RequestFailure, useEditor, notifyUsage } from '../host'
import { TrialHistory, Values, receiptKey } from './program-trial-receipt'
import type { ProgramDraft } from '@/lib/program-editor/drafts'
import { WorkbenchError } from '../error'
import { launchKey, programEntries } from '@/lib/program-editor/launch'
import { type ProgramListing } from '@/lib/program-editor/sources'
import {
  type DraftSource,
  trialTarget,
  type TrialCursor,
  type TrialReceipt,
  type TrialReview,
} from '@/lib/program-editor/trials'
import { pendingSubmission } from './pending-submission'
import { OriginalList, OriginalPicker, type LoadOriginals } from './trial-originals'
import type { OriginalRef } from '@/lib/program-editor/originals'
import { sampleValues, TrialFields } from './program-trial-fields'

export function DraftTrials({
  draft,
}: {
  draft: Pick<ProgramDraft, 'draft_id' | 'revision' | 'stamp' | 'origin'>
}) {
  const t = useTranslations('programTrial')
  const { user, readCandidate } = useEditor()
  const [open, toggle] = useState(false)
  const candidate = useQuery({
    queryKey: ['draft-candidate', user?.actorId, draft.draft_id, draft.revision, draft.stamp],
    queryFn: () => readCandidate(draft),
    enabled: open && !!user?.actorId,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  })
  return (
    <section className="min-w-0 space-y-3">
      <Button
        type="button"
        variant="outline"
        className="min-h-11"
        aria-expanded={open}
        onClick={() => toggle(!open)}
      >
        {t('draftTitle', { revision: draft.revision })}
      </Button>
      {open &&
        (candidate.isError ? (
          <RequestFailure error={candidate.error} retry={() => void candidate.refetch()} />
        ) : candidate.data ? (
          <TrialPanel
            source={candidate.data.source}
            needsGrant={!candidate.data.baseline}
            editing={false}
          />
        ) : (
          <p role="status">{t('loadingCandidate')}</p>
        ))}
    </section>
  )
}

export function TrialPanel({
  source,
  editing,
  needsGrant = false,
  loadOriginals,
}: {
  source: ProgramListing | DraftSource
  editing: boolean
  needsGrant?: boolean
  loadOriginals?: LoadOriginals
}) {
  const t = useTranslations('programTrial')
  const { csrfToken, user, reviewTrial, approveTrial, readTrial, workshop } = useEditor()
  const owner = user?.actorId
  const client = useQueryClient()
  const draft = 'draft_id' in source
  const launch = useTranslations('directRegistry.launch')
  const pending = pendingSubmission(
    ['program-trial', owner, ...Object.values(trialTarget(source))].join('/'),
  )
  const [unresolved, setUnresolved] = useState(pending.read)
  const [expected, compare] = useState(workshop)
  const [selected, choose] = useState<OriginalRef[]>([])
  const [picker, refresh] = useState(0)
  const [review, show] = useState<TrialReview>()
  const [cursor, navigate] = useState<TrialCursor>()
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState<unknown>()
  const running = useRef(false)
  const contract = source.program_contract!
  const [selection, selectEntry] = useState('')
  const entries = programEntries(contract)
  const key = contract.alternatives
    ? selection
    : !draft && source.access !== 'owner'
      ? source.access.entry_key
      : undefined
  const current = contract.alternatives
    ? entries.find((row) => launchKey(row) === key)
    : contract.entrypoint
  const available =
    (draft
      ? !needsGrant
      : source.state === 'active' && (source.access === 'owner' || source.access.trial)) &&
    !editing &&
    !!owner
  const blocked = busy || unresolved !== null || !available
  function receive(row: TrialReceipt) {
    const exact = { trial_id: row.trial_id }
    pending.clear(row.trial_id)
    if (row.originals) {
      choose([])
      refresh((i) => i + 1)
      void client.invalidateQueries({ queryKey: ['trial-originals', owner] })
    }
    setUnresolved(pending.read())
    client.setQueryData(receiptKey(owner, source, exact), row)
    navigate(exact)
    if (owner) notifyUsage(client, owner)
  }
  async function act(run: () => Promise<void>) {
    if (running.current) return
    running.current = true
    setBusy(true)
    fail(undefined)
    try {
      await run()
    } catch (e) {
      fail(e)
      setUnresolved(pending.read())
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  function preview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (blocked || review || !current) return
    const data = new FormData(event.currentTarget)
    void act(async () => {
      const sample = {
        ...trialTarget(source),
        ...(key ? { entry_key: key } : {}),
        ...(!draft && !workshop && selected.length ? { originals: selected } : {}),
        trial_id: crypto.randomUUID(),
        arguments: sampleValues(data, 'arguments', contract.input_schema),
        expected: expected ? sampleValues(data, 'expected', contract.output_schema) : null,
      }
      show(await reviewTrial(sample, csrfToken))
    })
  }
  function approve() {
    if (!review || blocked || review.sample.entry_key !== key) return
    void act(async () => {
      show(undefined)
      const accepted = await pending.submit(
        () => approveTrial(review, csrfToken),
        review.sample.trial_id,
      )
      receive(accepted)
    })
  }
  function recover() {
    if (!unresolved) return
    void act(async () => {
      const row = await readTrial(source, { trial_id: unresolved })
      if (row) receive(row)
    })
  }
  return (
    <div
      className="min-w-0 space-y-4 rounded-lg border p-3 text-sm [overflow-wrap:anywhere]"
      aria-busy={busy}
    >
      {draft && <p>{t('draftScope')}</p>}
      <p>{t(!draft && !workshop && loadOriginals ? 'files.scope' : 'scope')}</p>
      <p>
        {current && (
          <>
            {launch(current.kind)} {current.kind === 'function' && current.name} ·{' '}
          </>
        )}
        {contract.entrypoint.path} · Python {contract.environment.version}
      </p>
      {available ? (
        <form onSubmit={preview} autoComplete="off">
          <fieldset className="min-w-0 space-y-2" disabled={blocked || !!review}>
            {contract.alternatives && (
              <label className="block">
                {launch('title')}
                <select
                  className="bg-background block min-h-11 w-full min-w-0 rounded border p-2"
                  value={selection}
                  required
                  onChange={(event) => selectEntry(event.target.value)}
                >
                  <option value="">{launch('choose')}</option>
                  {entries.map((row) => (
                    <option key={launchKey(row)} value={launchKey(row)}>
                      {launch(row.kind)} {row.kind === 'function' ? row.name : ''}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <TrialFields group="arguments" schema={contract.input_schema} />
            {!draft && !workshop && owner && loadOriginals && (
              <OriginalPicker
                key={picker}
                owner={owner}
                load={loadOriginals}
                selected={selected}
                choose={choose}
              />
            )}
            <label className="flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                className="size-5"
                checked={expected}
                disabled={workshop}
                onChange={(e) => compare(e.target.checked)}
              />
              {t('withExpected')}
            </label>
            {expected ? (
              <TrialFields group="expected" schema={contract.output_schema} />
            ) : (
              <p>{t('compare.none')}</p>
            )}
            {!review && (
              <Button type="submit" className="min-h-11">
                {t('review')}
              </Button>
            )}
          </fieldset>
        </form>
      ) : (
        <p>{t(needsGrant ? 'needsGrant' : editing ? 'editing' : 'inactive')}</p>
      )}
      {review && available && (
        <div className="space-y-3 rounded-md border p-3">
          <h4 className="font-medium">
            {draft
              ? t('confirmDraft', { name: source.name, revision: source.revision })
              : t('confirm', { name: source.name, version: source.version })}
          </h4>
          {review.offer.entry_key && (
            <p>
              {launch('title')} · {review.offer.entry_key}
            </p>
          )}
          <Values label={t('arguments')} value={review.sample.arguments} />
          {review.offer.originals && (
            <>
              <OriginalList items={review.offer.originals} />
              <p>{t('files.consent')}</p>
            </>
          )}
          {review.sample.expected ? (
            <Values label={t('expected')} value={review.sample.expected} />
          ) : (
            <p>{t('compare.none')}</p>
          )}
          <p>
            {t('price', {
              environment: review.offer.environment,
              revision: review.offer.revision,
              rate: review.offer.per_container_second,
              seconds: review.offer.maximum_seconds,
            })}
          </p>
          <p className="font-medium">
            {t('limit', { value: review.offer.maximum })} · {t(review.offer.payment)}
          </p>
          <p>{t('consent')}</p>
          <div className="flex flex-wrap gap-2">
            <Button className="min-h-11" disabled={blocked} onClick={approve}>
              {t('approve')}
            </Button>
            <Button
              variant="outline"
              className="min-h-11"
              disabled={busy}
              onClick={() => show(undefined)}
            >
              {t('edit')}
            </Button>
          </div>
        </div>
      )}
      {unresolved === undefined ? (
        <p role="alert">{t('storage')}</p>
      ) : unresolved ? (
        <div role="alert" className="space-y-2">
          <p>
            {t('unclear')} <span className="font-mono">{unresolved}</span>
          </p>
          <Button variant="outline" className="min-h-11" disabled={busy} onClick={recover}>
            {t('recover')}
          </Button>
        </div>
      ) : null}
      {error !== undefined && <TrialFailure error={error} />}
      <TrialHistory target={source} cursor={cursor} navigate={navigate} />
    </div>
  )
}

function TrialFailure({ error }: { error: unknown }) {
  const t = useTranslations('programTrial')
  const code = error instanceof WorkbenchError ? error.code : ''
  const key =
    code === 'program_trial_input_invalid'
      ? 'invalidInput'
      : code === 'program_trial_expected_invalid'
        ? 'invalidExpectation'
        : code === 'program_trial_unavailable'
          ? 'sandbox'
          : error instanceof SyntaxError
            ? 'invalidFormat'
            : null
  return key ? (
    <p className="text-destructive" role="alert">
      {t(key)}
    </p>
  ) : (
    <RequestFailure error={error} />
  )
}
