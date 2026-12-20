'use client'

import { useRef, useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { RequestFailure } from '@/components/common/request-failure'
import { TrialHistory, Values, receiptKey } from '@/components/workbench/program-trial-receipt'
import { useWorkbench } from '@/lib/workbench/context'
import { WorkbenchError } from '@/lib/workbench/http'
import { usageKey } from '@/lib/workbench/resource-history'
import { type ProgramListing } from '@/lib/workbench/method-skill-center'
import {
  approveTrial,
  readTrial,
  reviewTrial,
  trialTarget,
  type TrialCursor,
  type TrialReceipt,
  type TrialReview,
} from '@/lib/workbench/program-trials'
import { pendingSubmission } from './pending-submission'
import { sampleValues, TrialFields } from './program-trial-fields'

export function ProgramTrials({ source, editing }: { source: ProgramListing; editing: boolean }) {
  const t = useTranslations('programTrial')
  const [open, toggle] = useState(false)
  return (
    <section className="min-w-0 space-y-3">
      <Button
        variant="outline"
        className="min-h-11"
        aria-expanded={open}
        onClick={() => toggle(!open)}
      >
        {t('title', { version: source.version })}
      </Button>
      {open && <TrialPanel source={source} editing={editing} />}
    </section>
  )
}

function TrialPanel({ source, editing }: { source: ProgramListing; editing: boolean }) {
  const t = useTranslations('programTrial')
  const { csrfToken, user } = useWorkbench()
  const owner = user?.actorId
  const client = useQueryClient()
  const pending = pendingSubmission(
    ['program-trial', owner, source.source_id, source.version, source.digest].join('/'),
  )
  const [unresolved, setUnresolved] = useState(pending.read)
  const [expected, compare] = useState(false)
  const [review, show] = useState<TrialReview>()
  const [cursor, navigate] = useState<TrialCursor>()
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState<unknown>()
  const running = useRef(false)
  const contract = source.program_contract!
  const available = source.state === 'active' && !editing && !!owner
  const blocked = busy || unresolved !== null || !available
  function receive(row: TrialReceipt) {
    const exact = { trial_id: row.trial_id }
    pending.clear(row.trial_id)
    setUnresolved(pending.read())
    client.setQueryData(receiptKey(owner, source, exact), row)
    navigate(exact)
    if (owner) void client.invalidateQueries({ queryKey: usageKey(owner) })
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
    if (blocked || review) return
    const data = new FormData(event.currentTarget)
    void act(async () => {
      const sample = {
        ...trialTarget(source),
        trial_id: crypto.randomUUID(),
        arguments: sampleValues(data, 'arguments', contract.input_schema),
        expected: expected ? sampleValues(data, 'expected', contract.output_schema) : null,
      }
      show(await reviewTrial(sample, csrfToken))
    })
  }
  function approve() {
    if (!review || blocked) return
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
      <p>{t('scope')}</p>
      {available ? (
        <form onSubmit={preview} autoComplete="off">
          <fieldset className="min-w-0 space-y-2" disabled={blocked || !!review}>
            <TrialFields group="arguments" schema={contract.input_schema} />
            <label className="flex min-h-11 items-center gap-2">
              <input
                type="checkbox"
                className="size-5"
                checked={expected}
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
        <p>{t(editing ? 'editing' : 'inactive')}</p>
      )}
      {review && available && (
        <div className="space-y-3 rounded-md border p-3">
          <h4 className="font-medium">
            {t('confirm', { name: source.name, version: source.version })}
          </h4>
          <Values label={t('arguments')} value={review.sample.arguments} />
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
