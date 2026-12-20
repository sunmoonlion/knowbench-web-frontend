'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations, useFormatter } from 'next-intl'
import { useState } from 'react'
import { RequestFailure } from '@/components/common/request-failure'
import { Button } from '@/components/ui/button'
import { GrantImpact } from '@/components/workbench/resource-grants'
import * as api from '@/lib/workbench/capabilities'
import * as changes from '@/lib/workbench/skill-changes'
import { useWorkbench } from '@/lib/workbench/context'
import { methodSkillCenterKey } from '@/lib/workbench/method-skill-center'
import { useImportOperation } from './import-operation'
import { SkillImporter } from './skill-importer'
import { SkillDifference } from './skill-review'

type Props = {
  offers?: api.PlatformOffer[]
  asset: api.Asset
  history?: api.SkillHistory | null
  options: api.DependencyOption[]
  scriptsEnabled: boolean
  installed: (id: string) => void
  finished: (saved: changes.DecisionReceipt) => void
}

function Uses({ items }: { items: changes.Review['uses'] }) {
  const t = useTranslations('skillVersions')
  return (
    <ul className="space-y-1 [overflow-wrap:anywhere]">
      {items.map((r, i) => (
        <li key={r.call_id ?? i}>
          {r.version} · {(r.task_id ?? r.session_id).slice(0, 8)} ·{' '}
          {r.step === 'direct' ? t('direct') : (r.step ?? '—')} ·{' '}
          {r.call_id && r.call_id.slice(0, 8) + ' · '}
          {t.has('progress.' + r.status) ? t('progress.' + r.status) : t('progress.unknown')}
        </li>
      ))}
    </ul>
  )
}

export function SkillNotice({
  saved,
  finished,
}: {
  saved: changes.DecisionReceipt | null
  finished: (item: changes.DecisionReceipt) => void
}) {
  const t = useTranslations('skillVersions')
  const op = useImportOperation('skill-decision', null)
  const client = useQueryClient()
  const read = useMutation({
    mutationFn: changes.check,
    onSuccess: (data) => {
      op.clear(data.operation_id)
      finished(data)
      void client.invalidateQueries({ queryKey: [...methodSkillCenterKey, op.owner, 'page'] })
      void client.invalidateQueries({ queryKey: ['capability-selection'] })
    },
  })
  const id = op.waiting ?? saved?.operation_id
  if (!id) return null
  return (
    <section
      role="status"
      className="space-y-2 rounded-lg border p-3 text-sm [overflow-wrap:anywhere]"
    >
      {op.waiting ? (
        <p>{t('pending')}</p>
      ) : (
        saved && (
          <>
            <p>
              {t('completed.' + saved.action)} · {saved.revision}
            </p>
            {saved.uses.length > 0 && (
              <>
                <p>{t('inflight')}</p>
                <p>{t('atDecision')}</p>
                <Uses items={saved.uses} />
                {saved.current_uses.length > 0 && (
                  <>
                    <p>{t('currentCalls')}</p>
                    <Uses items={saved.current_uses} />
                  </>
                )}
              </>
            )}
          </>
        )
      )}
      <p>{id}</p>
      <Button variant="outline" size="sm" disabled={read.isPending} onClick={() => read.mutate(id)}>
        {t('lookup')}
      </Button>
      {read.isError && <RequestFailure error={read.error} />}
    </section>
  )
}

function Editor({
  asset,
  history,
  options,
  scriptsEnabled,
  installed,
  offers,
}: Props & { history: api.SkillHistory }) {
  const { user } = useWorkbench()
  const mode = history.source_url
    ? 'repository'
    : asset.detail.imported_from === 'written'
      ? 'written'
      : 'file'
  const content = useQuery({
    queryKey: [...methodSkillCenterKey, user?.actorId, 'edit', asset.id],
    queryFn: () => api.installedInstructions(asset.id),
    enabled: mode === 'written',
    gcTime: 0,
  })
  if (mode === 'written' && !content.data)
    return content.isError ? (
      <RequestFailure error={content.error} retry={() => void content.refetch()} />
    ) : (
      <progress />
    )
  return (
    <SkillImporter
      offers={offers}
      update={{
        offer: offers?.find((o) => o.slug === asset.detail.platform?.slug),
        mode,
        pin: history.pin,
        url: history.source_url ?? undefined,
        instructions: content.data,
      }}
      options={options}
      scriptsEnabled={scriptsEnabled}
      handoff={null}
      done={installed}
    />
  )
}

export function SkillDecisions(props: Props) {
  const { asset, history, finished } = props
  const t = useTranslations('skillVersions')
  const c = useTranslations('capabilities')
  const { csrfToken, user } = useWorkbench()
  const op = useImportOperation('skill-decision', null)
  const [editing, edit] = useState(false)
  const [choice, set] = useState<{ action: changes.Decision; target: string }>()
  const review = useQuery({
    queryKey: [
      ...methodSkillCenterKey,
      user?.actorId,
      'skill-impact',
      asset.id,
      asset.revision,
      choice,
    ],
    enabled: !!choice,
    queryFn: () => changes.review(asset.id, choice!.action, choice!.target),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  })
  const save = useMutation({
    mutationFn: (body: changes.Review) =>
      op.run((id) => changes.decide(asset.id, id, body, csrfToken)),
    onSuccess: finished,
  })
  const lookup = useMutation({
    mutationFn: changes.check,
    onSuccess: (saved) => {
      op.clear(saved.operation_id)
      finished(saved)
    },
  })
  const format = useFormatter()
  const observed = history?.observation
  const current = history?.editions.find((r) => r.id === asset.id)
  const target = history?.editions.find((r) => r.id === choice?.target)
  const busy = op.busy || !!op.waiting || save.isPending
  const active = asset.status === 'active'
  const source = asset.detail.imported_from
  const platform = asset.detail.platform
  const published = props.offers?.find((o) => o.slug === platform?.slug)
  const newer = platform && published && published.release > platform.release
  function select(action: changes.Decision, id = asset.id) {
    save.reset()
    set({ action, target: id })
    edit(false)
  }
  const details = review.data
  if (asset.status === 'disconnected') return null
  return (
    <section className="space-y-3 text-sm [overflow-wrap:anywhere]">
      {history && (
        <>
          <h4 className="font-medium">{t('versions', { count: history.editions.length })}</h4>
          {history.editions.map((r) => (
            <div key={r.id} className="rounded-md border p-2">
              <p>
                {r.name} · {r.version} {asset.id === r.id && t('current')}
              </p>
              <p>{r.description}</p>
              <small className="block font-mono">{r.source?.commit ?? r.digest}</small>
              {asset.id !== r.id && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => select('switch', r.id)}
                >
                  {t('restore')}
                </Button>
              )}
            </div>
          ))}
          {observed && (
            <div className="space-y-1 rounded-lg border p-3">
              <p>
                {!observed.tracking
                  ? t('untracked')
                  : !active
                    ? t('suspended')
                    : observed.issue
                      ? t('issue.' + observed.issue)
                      : !observed.checked_at
                        ? t('awaitingCheck')
                        : observed.digest !== current?.digest
                          ? t('available')
                          : t('upToDate')}
              </p>
              {observed.checked_at && (
                <p>
                  {t('lastCheck')}{' '}
                  {format.dateTime(new Date(observed.checked_at), {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </p>
              )}
              {observed.last_success && (
                <p>
                  {t('lastSuccess')}{' '}
                  {format.dateTime(new Date(observed.last_success), {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}{' '}
                  · {observed.commit?.slice(0, 12)}
                </p>
              )}
              {(active || observed.tracking) && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => select(observed.tracking ? 'unfollow' : 'follow')}
                >
                  {observed.tracking ? t('stopCheck') : t('startCheck')}
                </Button>
              )}
            </div>
          )}
          {platform && (
            <p>
              {t('release', { number: platform.release })} ·{' '}
              {published ? (newer ? t('available') : t('current')) : t('withdrawn')}
            </p>
          )}
          {active &&
            (newer ||
              history.source_url ||
              source === 'written' ||
              source === 'zip' ||
              source === 'markdown') && (
              <>
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    set(undefined)
                    edit(!editing)
                  }}
                >
                  {editing
                    ? c('cancel')
                    : newer
                      ? t('compareRelease')
                      : history.source_url
                        ? t('inspect')
                        : source === 'written'
                          ? t('edit')
                          : t('upload')}
                </Button>
                {editing && <Editor {...props} history={history} />}
              </>
            )}
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => select(active ? 'disable' : 'enable')}
        >
          {c(active ? 'disable' : 'enable')}
        </Button>
        <Button variant="outline" size="sm" disabled={busy} onClick={() => select('remove')}>
          {c('uninstall')}
        </Button>
      </div>
      {op.waiting ? (
        <>
          <p>
            {t('pending')} · {op.waiting}
          </p>
          <Button disabled={lookup.isPending} onClick={() => lookup.mutate(op.waiting!)}>
            {t('lookup')}
          </Button>
          {lookup.isError && <RequestFailure error={lookup.error} />}
        </>
      ) : (
        choice && (
          <div className="space-y-3 rounded-lg border p-3">
            <p>
              {choice.action === 'remove' ? c('uninstallWarning') : t('review.' + choice.action)}
            </p>
            <p>
              {asset.detail.display_name ?? asset.name} · {asset.detail.version}
            </p>
            {choice.action === 'switch' && !active && <p>{t('remainsDisabled')}</p>}
            {choice.action === 'switch' && current && target && (
              <SkillDifference
                current={current}
                candidate={{
                  ...target,
                  requirements: target.tools,
                  scripts: target.files
                    .map((f) => f.path)
                    .filter(
                      (p) =>
                        p.startsWith('scripts/') || /\.(py|sh|js|cmd|exe|bat|mjs|ts|ps1)$/.test(p),
                    ),
                }}
              />
            )}
            {review.isError ? (
              <>
                <p role="alert">{t('unverified')}</p>
                <RequestFailure error={review.error} retry={() => void review.refetch()} />
              </>
            ) : !details ? (
              <progress />
            ) : (
              <>
                <details>
                  <summary>{t('sessions', { count: details.sessions.length })}</summary>
                  {details.sessions.map((r) => (
                    <p key={r.session_id + r.asset_id}>
                      {r.title || r.session_id.slice(0, 8)} · {r.version} · {t(r.mode)}
                    </p>
                  ))}
                </details>
                <details>
                  <summary>{t('methods', { count: details.methods.length })}</summary>
                  {details.methods.map((r) => (
                    <p key={r.method_id + r.method_version + r.asset_id}>
                      {r.title || r.method_id.slice(0, 8)} v{r.method_version} · Skill {r.version}
                    </p>
                  ))}
                </details>
                <details>
                  <summary>{t('uses', { count: details.uses.length })}</summary>
                  <Uses items={details.uses} />
                </details>
                {details.uses.length > 0 && <p>{t('inflight')}</p>}
                {user?.actorId && <GrantImpact owner={user.actorId} asset={asset.id} />}
                {save.isError ? (
                  <RequestFailure
                    error={save.error}
                    retry={() => {
                      save.reset()
                      void review.refetch()
                    }}
                  />
                ) : (
                  <Button disabled={busy || review.isFetching} onClick={() => save.mutate(details)}>
                    {choice.action === 'remove'
                      ? c('confirmUninstall')
                      : t('confirm.' + choice.action)}
                  </Button>
                )}
              </>
            )}
            <Button variant="outline" disabled={busy} onClick={() => set(undefined)}>
              {c('cancel')}
            </Button>
          </div>
        )
      )}
    </section>
  )
}
