'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, useSyncExternalStore } from 'react'
import { useTranslations } from 'next-intl'
import { RequestFailure } from '@/components/common/request-failure'
import { Button } from '@/components/ui/button'
import { useWorkbench } from '@/lib/workbench/context'
import * as api from '@/lib/workbench/collaboration-rules'
import { WorkbenchError } from '@/lib/workbench/http'

function retained(key: string) {
  try {
    return sessionStorage.getItem(key)
  } catch {
    return null
  }
}

function Settings({ actor }: { actor: string }) {
  const t = useTranslations('collaborationRules')
  const { csrfToken } = useWorkbench()
  const client = useQueryClient()
  const key = ['collaboration-rules', actor]
  const slot = 'knowbench.collaboration.' + actor
  const [draft, edit] = useState<api.Proposal | null>(null)
  const [pending, setPending] = useState<string | null>(() => retained(slot))
  const [last, remember] = useState<api.Save | null>(null)
  const [receipt, setReceipt] = useState<api.Rules | null>(null)
  const query = useQuery({ queryKey: key, queryFn: api.read, retry: false, gcTime: 0 })
  const current = query.data?.current
  const limits = query.data?.limits
  const update = (data: api.Settings) => {
    client.setQueryData(key, (previous: api.Settings | undefined) =>
      previous && previous.current.revision > data.current.revision ? previous : data,
    )
  }
  const check = useMutation({
    mutationFn: (proposal: api.Proposal) => api.check(proposal, csrfToken),
    retry: false,
    onSuccess: update,
  })
  function track(id: string | null) {
    setPending(id)
    try {
      if (id) sessionStorage.setItem(slot, id)
      else sessionStorage.removeItem(slot)
    } catch {
      /* In-memory recovery is still available. */
    }
  }
  const save = useMutation({
    mutationFn: (body: api.Save | string) => {
      if (typeof body === 'string') return api.lookup(body)
      track(body.operation_id)
      remember(body)
      return api.save(body, csrfToken)
    },
    retry: false,
    onSuccess: (data) => {
      update(data)
      setReceipt(data.saved)
      check.reset()
      track(null)
      remember(null)
      edit(null)
    },
    onError: async (error, body) => {
      if (
        typeof body !== 'string' &&
        error instanceof WorkbenchError &&
        [400, 401, 403, 404, 409, 422].includes(error.status ?? 0)
      ) {
        track(null)
        remember(null)
        check.reset()
        await query.refetch()
      }
    },
  })
  if (query.isError)
    return <RequestFailure error={query.error} retry={() => void query.refetch()} />
  if (!current || !limits) return <p role="status">{t('loading')}</p>
  const busy = check.isPending || save.isPending || query.isFetching
  const conflict =
    draft &&
    (draft.expected_revision !== current.revision || draft.limits_version !== limits.version)
  const missing = save.error instanceof WorkbenchError && save.error.status === 404
  const modify = (value: api.Proposal | null) => {
    check.reset()
    save.reset()
    setReceipt(null)
    edit(value)
  }
  return (
    <div className="space-y-4 text-sm">
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="space-y-2 rounded-xl border p-4">
          <h2 className="font-semibold">{t('mine', { revision: current.revision })}</h2>
          <p>{t('mode.' + current.mode)}</p>
          <p>{t(current.allow_requests ? 'byRequest' : 'noRequest')}</p>
          <p className="text-muted-foreground">{t('original')}</p>
        </section>
        <section className="space-y-2 rounded-xl border p-4">
          <h2 className="font-semibold">{t('platform')}</h2>
          <p>
            {t('defaultOnly', { parallel: limits.parallel_agents, depth: limits.delegation_depth })}
          </p>
          <p>{t('disallow')}</p>
          <p>{t('review')}</p>
        </section>
      </div>
      <details className="space-y-2">
        <summary className="cursor-pointer">{t('boundaries')}</summary>
        <p>{t('sharing')}</p>
        <p>{t('budget')}</p>
        <p>{t('approval')}</p>
        <p>{t('uncertain')}</p>
      </details>
      {receipt ? (
        <p role="status">{t('saved', { saved: receipt.revision, current: current.revision })}</p>
      ) : null}
      {pending && !save.isPending ? (
        <section className="bg-muted space-y-2 rounded-lg p-4">
          <p role="alert" className="break-all">
            {t(missing ? 'absent' : 'unknown', { id: pending })}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={() => save.mutate(pending)}>
              {t('lookup')}
            </Button>
            {missing && last ? (
              <Button variant="outline" disabled={busy} onClick={() => save.mutate(last)}>
                {t('retry')}
              </Button>
            ) : null}
            {missing && !last ? (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => {
                  track(null)
                  modify(null)
                  void query.refetch()
                }}
              >
                {t('read')}
              </Button>
            ) : null}
          </div>
        </section>
      ) : null}
      {!pending && save.isError && !conflict ? <RequestFailure error={save.error} /> : null}
      {!draft ? (
        <div className="flex flex-wrap gap-2">
          <Button
            disabled={busy || !!pending}
            onClick={() =>
              modify({
                expected_revision: current.revision,
                limits_version: limits.version,
                preferences: { mode: current.mode, allow_requests: current.allow_requests },
              })
            }
          >
            {t('edit')}
          </Button>
          <Button variant="outline" disabled={busy} onClick={() => void query.refetch()}>
            {t('read')}
          </Button>
        </div>
      ) : (
        <fieldset disabled={busy || !!pending} className="min-w-0 space-y-4 rounded-xl border p-4">
          <legend className="px-1 font-semibold">{t('choices')}</legend>
          {limits.modes.map((mode) => (
            <label key={mode} className="flex items-center gap-2">
              <input
                type="radio"
                name="collaboration-mode"
                checked={mode === draft.preferences.mode}
                onChange={() =>
                  modify({
                    ...draft,
                    preferences: {
                      mode,
                      allow_requests: mode === 'on_demand' && draft.preferences.allow_requests,
                    },
                  })
                }
              />
              {t('mode.' + mode)}
            </label>
          ))}
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              disabled={draft.preferences.mode === 'single'}
              checked={draft.preferences.allow_requests}
              onChange={(e) =>
                modify({
                  ...draft,
                  preferences: { ...draft.preferences, allow_requests: e.target.checked },
                })
              }
            />
            {t('ask')}
          </label>
          <p className="text-muted-foreground">{t('checkHint')}</p>
          {check.isError ? <RequestFailure error={check.error} /> : null}
          {check.data && !conflict ? (
            <div role="status">
              {check.data.issues.length ? (
                check.data.issues.map((code) => <p key={code}>{t('issue.' + code)}</p>)
              ) : (
                <p>{t('checked')}</p>
              )}
            </div>
          ) : null}
          {conflict ? (
            <div className="space-y-2">
              <p role="alert">{t('conflict', { revision: current.revision })}</p>
              <Button
                variant="outline"
                onClick={() =>
                  modify({
                    ...draft,
                    expected_revision: current.revision,
                    limits_version: limits.version,
                  })
                }
              >
                {t('compare')}
              </Button>
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={!!conflict} onClick={() => check.mutate(draft)}>
              {t('check')}
            </Button>
            <Button
              disabled={!!conflict}
              onClick={() => save.mutate({ ...draft, operation_id: crypto.randomUUID() })}
            >
              {t('save')}
            </Button>
            <Button variant="ghost" onClick={() => modify(null)}>
              {t('cancel')}
            </Button>
          </div>
        </fieldset>
      )}
    </div>
  )
}

const subscribe = () => () => {}
export function CollaborationSettings() {
  const { user } = useWorkbench()
  const hydrated = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  )
  const t = useTranslations('collaborationRules')
  if (!hydrated) return <p role="status">{t('loading')}</p>
  if (!user?.actorId) return <RequestFailure error={{ status: 401 }} />
  return <Settings key={user.actorId} actor={user.actorId} />
}
