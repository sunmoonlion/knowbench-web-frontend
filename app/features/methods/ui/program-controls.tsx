'use client'

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import type { ProgramListing } from '@/lib/program-editor/sources'
import { Button } from '@/components/ui/button'
import { RequestFailure } from '@/components/common/request-failure'
import { useWorkbench } from '@/lib/workbench/context'
import { methodSkillCenterKey, resourcePages } from '@/lib/workbench/method-skill-center'
import {
  reviewProgram,
  controlProgram,
  readProgramReceipt,
  seeProgramReceipt,
  type ProgramAction,
  type ProgramReceipt,
  type ProgramControl,
} from '@/lib/workbench/program-controls'
import { pendingSubmission } from '@/components/program-editor/shared/pending-submission'

export function ProgramControls({ source, editing }: { source: ProgramListing; editing: boolean }) {
  const t = useTranslations('directRegistry.control')
  const [open, setOpen] = useState(false)
  return (
    <section className="space-y-2">
      <Button
        className="min-h-11"
        variant="outline"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {t('manage', { version: source.version })}
      </Button>
      {open && <Review source={source} editing={editing} />}
    </section>
  )
}

function Review({ source, editing }: { source: ProgramListing; editing: boolean }) {
  const t = useTranslations('directRegistry.control')
  const states = useTranslations('methodSkillCenter.state')
  const { csrfToken, user, locale } = useWorkbench()
  const client = useQueryClient()
  const key = [
    ...methodSkillCenterKey,
    'program-controls',
    user?.actorId,
    source.source_id,
    source.version,
    source.digest,
  ]
  const pending = pendingSubmission(key.join('/'))
  const [receipt, received] = useState<ProgramReceipt | null>(null)
  const refresh = async () => {
    const prefix = [...methodSkillCenterKey, 'sources', user?.actorId]
    await Promise.all([
      client.invalidateQueries({ queryKey: [...prefix, 'versions'] }),
      client.invalidateQueries({
        queryKey: [
          ...prefix,
          'environment-request',
          source.source_id,
          source.version,
          source.digest,
        ],
      }),
      client.invalidateQueries({ queryKey: resourcePages(user?.actorId, locale) }),
    ])
  }
  const review = useQuery({
    queryKey: key,
    retry: false,
    gcTime: 0,
    refetchInterval: (query) => (query.state.data?.view.state === 'deleting' ? 5000 : false),
    queryFn: async () => {
      const id = pending.read()
      let recovered: ProgramReceipt | null = null
      if (id) {
        try {
          recovered = await readProgramReceipt(source, id)
          pending.clear(id)
        } catch {
          // The control view still shows current state. Never retry a decision.
        }
      }
      const view = await reviewProgram(source)
      if (recovered || view.state !== source.state || view.unread !== source.unread) await refresh()
      return { view, recovered, held: pending.read() !== null }
    },
  })
  const update = useMutation({
    mutationFn: async ({ view, action }: { view: ProgramControl; action: ProgramAction }) => {
      if (
        !user?.actorId ||
        editing ||
        review.isFetching ||
        view.impact_digest !== review.data?.view.impact_digest
      )
        throw new Error('Check current version')
      return pending.submit((id) => controlProgram(view, action, id, csrfToken))
    },
    onMutate: () => client.cancelQueries({ queryKey: key }),
    retry: false,
    networkMode: 'always',
    onSuccess: async (row) => {
      received(row)
      await refresh()
    },
    onSettled: async () => {
      await review.refetch()
    },
  })
  const seen = useMutation({
    mutationFn: (row: ProgramReceipt) => seeProgramReceipt(row, csrfToken),
    retry: false,
    onSettled: async () => {
      await review.refetch()
    },
  })
  if (review.isPending) return <p role="status">{t('checking')}</p>
  if (review.isError)
    return <RequestFailure error={review.error} retry={() => void review.refetch()} />
  const { view, held, recovered } = review.data
  const decision = recovered ?? receipt
  const saved =
    decision && view.latest?.operation_id === decision.operation_id ? view.latest : decision
  const busy = review.isFetching || update.isPending || seen.isPending
  return (
    <div className="space-y-3 rounded border p-3 text-sm" aria-busy={busy}>
      <p>{t('status', { version: view.version, state: states(view.state) })}</p>
      {view.suspended && view.state === 'disabled' && <p role="status">{t('suspended')}</p>}
      {view.environment_suspended && view.state === 'disabled' && (
        <p role="status">{t('environmentSuspended')}</p>
      )}
      {(view.latest?.action === 'reopen' || view.latest?.action === 'reopen_environment') &&
        view.state === 'disabled' &&
        !view.environment_suspended &&
        !view.suspended && <p>{t('ownerDisabled')}</p>}
      {saved && (
        <p role="status">{t('result', { revision: saved.revision, state: states(saved.state) })}</p>
      )}
      {view.state === 'deleting' && <p role="status">{t('cleanup')}</p>}
      {view.state === 'deleted' && <p>{t('removed')}</p>}
      {view.state !== 'deleted' && view.deletion_blocks.length > 0 && (
        <div className="space-y-1">
          <p className="font-medium">
            {t(view.state === 'deleting' ? 'cleanupBlocked' : 'blocked')}
          </p>
          <ul className="list-disc space-y-1 ps-5">
            {view.deletion_blocks.map((block) => (
              <li key={block}>{t('blocks.' + block)}</li>
            ))}
          </ul>
        </div>
      )}
      {view.latest && view.state !== 'deleted' && (
        <details>
          <summary className="cursor-pointer py-3 font-medium">{t('now')}</summary>
          <Impact impact={view.impact} />
        </details>
      )}
      {saved && saved.operation_id !== view.latest?.operation_id && (
        <DecisionImpact decision={saved} />
      )}
      {view.latest && (
        <div className="space-y-1">
          <p>
            {t('last', {
              action: t('actions.' + view.latest.action),
              time: new Date(view.latest.changed_at).toLocaleString(locale),
            })}
          </p>
          <code className="block text-xs break-all">{view.latest.operation_id}</code>
          <DecisionImpact decision={view.latest} />
          {view.unread && (
            <Button
              variant="outline"
              className="min-h-11"
              disabled={busy}
              onClick={() => seen.mutate(view.latest!)}
            >
              {t('seen')}
            </Button>
          )}
        </div>
      )}
      {seen.isError && view.unread && <p role="alert">{t('noticePending')}</p>}
      {held ? <p role="status">{t('pending')}</p> : null}
      {update.isError && !held && !recovered && <p role="alert">{t('changed')}</p>}
      {editing ? (
        <p>{t('editing')}</p>
      ) : (
        !held &&
        view.allowed.length > 0 && (
          <Confirm
            key={view.impact_digest}
            view={view}
            busy={busy}
            choose={(action) => update.mutate({ view, action })}
          />
        )
      )}
      <Button
        variant="outline"
        className="min-h-11"
        disabled={busy}
        onClick={() => void review.refetch()}
      >
        {t('refresh')}
      </Button>
    </div>
  )
}

function DecisionImpact({ decision }: { decision: ProgramReceipt }) {
  const t = useTranslations('directRegistry.control')
  return (
    <details>
      <summary className="cursor-pointer py-3 font-medium">
        {t('then', { revision: decision.revision, action: t('actions.' + decision.action) })}
      </summary>
      {decision.impact ? <Impact impact={decision.impact} /> : <p>{t('noDetails')}</p>}
    </details>
  )
}

function Impact({ impact }: { impact: ProgramControl['impact'] }) {
  const t = useTranslations('directRegistry.control')
  const scenes = useTranslations('capabilities.programs')
  const { uses } = impact
  const count = (value: number | null, unit: 'draftTotal' | 'itemTotal' = 'itemTotal') =>
    value === null ? t('unknown') : t(unit, { count: value })
  return (
    <div className="space-y-2">
      <p>
        {t('references', {
          frozen: impact.frozen,
          guaranteed: impact.guaranteed,
          requests: impact.requests,
        })}
      </p>
      <p>{t('work', { tasks: impact.tasks, calls: impact.calls, unsettled: impact.unsettled })}</p>
      {uses ? (
        <>
          <p>
            {t('draftCounts', {
              workshop: count(uses.workshop, 'draftTotal'),
              drafts: uses.drafts,
              trials: uses.trials,
            })}
          </p>
          <p>
            {t('connected', {
              editions: uses.skill_editions,
              experts: count(uses.experts),
              sessions: count(uses.sessions),
              retention: uses.retention,
            })}
          </p>
          <p>{t('registration.' + uses.registration)}</p>
          {uses.presets?.length ? (
            <p>{t('preset', { scenes: uses.presets.map((v) => scenes(v)).join(' / ') })}</p>
          ) : null}
          {uses.discovery.length > 0 && (
            <p>{t('discovery.' + (uses.discovery.length === 2 ? 'both' : uses.discovery[0]))}</p>
          )}
          {uses.workshop === null && <p>{t('checkWorkshop')}</p>}
        </>
      ) : (
        <p>{t('noDetails')}</p>
      )}
      {impact.unverified && <p>{t('unverified')}</p>}
    </div>
  )
}

function Confirm({
  view,
  busy,
  choose,
}: {
  view: ProgramControl
  busy: boolean
  choose: (action: ProgramAction) => void
}) {
  const t = useTranslations('directRegistry.control')
  const [action, select] = useState<ProgramAction | null>(null)
  if (!action)
    return (
      <div className="flex flex-wrap gap-2">
        {view.allowed.map((a) => (
          <Button
            key={a}
            className="min-h-11"
            variant="outline"
            disabled={busy}
            onClick={() => select(a)}
          >
            {t('actions.' + a)}
          </Button>
        ))}
      </div>
    )
  return (
    <div className="space-y-2">
      <p>{t('effect.' + action, { version: view.version })}</p>
      <Impact impact={view.impact} />
      <div className="flex flex-wrap gap-2">
        <Button
          className="min-h-11"
          variant={action === 'resume' ? 'default' : 'destructive'}
          disabled={busy}
          onClick={() => {
            select(null)
            choose(action)
          }}
        >
          {t('confirm', { action: t('actions.' + action), version: view.version })}
        </Button>
        <Button className="min-h-11" variant="outline" onClick={() => select(null)}>
          {t('cancel')}
        </Button>
      </div>
    </div>
  )
}
