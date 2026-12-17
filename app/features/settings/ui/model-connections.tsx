'use client'

import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'
import { z } from 'zod'
import type { Impact, ConnectionReceipt } from '@/contracts/workbench-settings'
import { WorkbenchError } from '@/lib/workbench/http'
import { useConnections } from '@/lib/workbench/queries'
import { changeModelConnection, checkConnection, readConnectionReceipt } from '../api/client'

const field = 'block mt-1 w-full min-w-0 rounded-lg border bg-background px-3 py-2'
const button = 'min-h-11 rounded-lg border px-3 py-2 disabled:opacity-50'
const primary = button + ' bg-primary text-primary-foreground'
type Preview = { kind: 'update' | 'revoke'; impact: Impact }
type Request = Parameters<typeof changeModelConnection>[0]
type Problem = 'unavailable' | 'conflict' | 'invalid' | 'unknown'

function remember(operation?: string) {
  const url = new URL(window.location.href)
  if (operation) url.searchParams.set('model_op', operation)
  else url.searchParams.delete('model_op')
  window.history.replaceState(null, '', url)
}

function Editor({
  preview,
  busy,
  submit,
  cancel,
}: {
  preview?: Preview
  busy: boolean
  submit: (req: Request) => void
  cancel: () => void
}) {
  const t = useTranslations('workbench.settings')
  const m = useTranslations('modelConnections')
  const s = useTranslations('settings')
  const duty = useTranslations('agentDispatch.role')
  const key = useRef<HTMLInputElement>(null)
  const impact = preview?.impact
  const original = impact?.connection
  const [provider, setProvider] = useState(original?.provider ?? 'kimi')
  const [address, setAddress] = useState(original?.base_url ?? '')
  const disabled = preview?.kind === 'revoke'
  const needsKey =
    !original ||
    original.status !== 'active' ||
    original.provider !== provider.trim() ||
    (original.base_url ?? '') !== address.trim()
  return (
    <form
      className="mt-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (busy) return
        const operation = crypto.randomUUID()
        if (preview?.kind === 'revoke')
          return submit({ operation, kind: 'revoke', impact: preview.impact })
        const data = new FormData(event.currentTarget)
        const secret = key.current?.value ?? ''
        if (key.current) key.current.value = ''
        const input = {
          connection_name: String(data.get('connection')).trim(),
          provider: provider.trim(),
          base_url: address.trim() || null,
          model_names: [
            ...new Set(
              String(data.get('models'))
                .split(/[,，\s]+/)
                .filter(Boolean),
            ),
          ],
          sandbox_id: original?.sandbox_id ?? null,
        }
        submit(
          preview
            ? {
                kind: 'update',
                impact: preview.impact,
                operation,
                input: secret ? { ...input, api_key: secret } : input,
              }
            : { kind: 'create', operation, input: { ...input, api_key: secret } },
        )
      }}
    >
      <fieldset className="min-w-0 space-y-3" disabled={busy}>
        {impact && original && (
          <div className="bg-muted space-y-1 rounded-lg p-3 [overflow-wrap:anywhere]">
            <h4 className="font-medium">
              {m('impact', {
                name: original.connection_name || original.provider,
                revision: impact.revision,
              })}
            </h4>
            <p>
              {original.provider} · {original.base_url || m('providerDefault')} · ****
              {original.hint} · {original.connection_id}
            </p>
            <p>{m('roles', { roles: impact.roles.map((r) => duty(r)).join(', ') || m('none') })}</p>
            <p>{m('sandboxes', { ids: impact.sandboxes.join(', ') || m('none') })}</p>
            <p>{m('trials', { ids: impact.trials.join(', ') || m('none') })}</p>
            <p>{m('tasks', { ids: impact.tasks.join(', ') || m('none') })}</p>
            <p>{m(disabled ? 'disableHint' : 'changeHint')}</p>
          </div>
        )}
        {!disabled && (
          <>
            <label className="block">
              {t('connectionName')}
              <input
                className={field}
                name="connection"
                required
                maxLength={64}
                placeholder={t('connectionExample')}
                defaultValue={original?.connection_name ?? ''}
              />
            </label>
            <label className="block">
              {t('provider')}
              <input
                required
                className={field}
                maxLength={64}
                value={provider}
                onChange={(e) => setProvider(e.target.value)}
              />
            </label>
            <label className="block">
              {t('modelNames')}
              <input
                className={field}
                name="models"
                required
                defaultValue={original?.model_names.join(', ') ?? 'kimi-k3'}
              />
            </label>
            <label className="block">
              {s('baseUrl')}
              <input
                className={field}
                type="url"
                inputMode="url"
                maxLength={512}
                placeholder="https://"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
              <small>{s('baseUrlHint')}</small>
            </label>
            <label className="block">
              {t('apiKey')}
              <input
                className={field}
                ref={key}
                type="password"
                minLength={8}
                maxLength={512}
                autoComplete="new-password"
                required={needsKey}
              />
              {original && <small>{m(needsKey ? 'freshKey' : 'reuse')}</small>}
            </label>
          </>
        )}
        <div className="flex flex-wrap gap-2">
          <button className={disabled ? button + ' text-destructive' : primary} type="submit">
            {disabled ? m('confirm') : preview ? m('save') : t('submitKey')}
          </button>
          {preview && (
            <button className={button} type="button" onClick={cancel}>
              {m('cancel')}
            </button>
          )}
        </div>
      </fieldset>
    </form>
  )
}

export function ModelConnections({ csrfToken }: { csrfToken: string }) {
  const t = useTranslations('workbench.settings')
  const m = useTranslations('modelConnections')
  const cache = useQueryClient()
  const [search, setSearch] = useState('')
  const [cursor, setCursor] = useState('')
  const query = new URLSearchParams(search)
  if (cursor) query.set('cursor', cursor)
  const list = useConnections(query.toString())
  const top = useRef<HTMLElement>(null)
  const [preview, setPreview] = useState<Preview>()
  const [receipt, setReceipt] = useState<ConnectionReceipt>()
  const [pending, setPending] = useState<string>()
  const [problem, setProblem] = useState<Problem>()
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)

  function refresh() {
    setCursor('')
    for (const queryKey of [['wb-credentials'], ['wb-provisioned'], ['wb-prefs']])
      void cache.invalidateQueries({ queryKey })
  }
  function accept(result: ConnectionReceipt) {
    setReceipt(result)
    setPending(undefined)
    setProblem(undefined)
    setPreview(undefined)
    refresh()
  }
  useEffect(() => {
    const op = z.uuid().safeParse(new URLSearchParams(location.search).get('model_op'))
    if (!op.success) return
    let active = true
    lock.current = true
    readConnectionReceipt(op.data)
      .then((value) => {
        if (!active) return
        if (value.operation !== op.data) throw new Error('contract_invalid')
        setReceipt(value)
      })
      .catch(() => {
        if (active) {
          setPending(op.data)
          setProblem('unknown')
        }
      })
      .finally(() => {
        if (active) lock.current = false
      })
    return () => {
      active = false
      lock.current = false
    }
  }, [])

  async function perform(action: () => Promise<void>) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setProblem(undefined)
    try {
      await action()
    } finally {
      lock.current = false
      setBusy(false)
      top.current?.scrollIntoView?.({ block: 'start' })
    }
  }
  function inspect(id: string, kind: Preview['kind']) {
    void perform(async () => {
      setReceipt(undefined)
      remember()
      try {
        const impact = await checkConnection(id)
        if (impact.id !== id) throw new Error('contract_invalid')
        setPreview({ kind, impact })
      } catch {
        setProblem('unavailable')
        refresh()
      }
    })
  }
  function submit(change: Request) {
    if (pending) return
    void perform(async () => {
      setReceipt(undefined)
      remember(change.operation)
      try {
        const result = await changeModelConnection(change, csrfToken)
        if (result.operation !== change.operation || result.action !== change.kind)
          throw new Error('contract_invalid')
        accept(result)
      } catch (err) {
        if (err instanceof WorkbenchError && [400, 403, 404, 409, 422].includes(err.status ?? 0)) {
          remember()
          if (err.status === 409 || err.status === 404) {
            setPreview(undefined)
            setProblem('conflict')
            refresh()
          } else setProblem('invalid')
        } else {
          setPending(change.operation)
          setProblem('unknown')
        }
      }
    })
  }
  function reconcile(operation: string) {
    void perform(async () => {
      try {
        const result = await readConnectionReceipt(operation)
        if (result.operation !== operation) throw new Error('contract_invalid')
        accept(result)
      } catch {
        setProblem('unknown')
      }
    })
  }
  const blocked = busy || !!pending
  return (
    <section
      className="min-w-0 scroll-mt-16 rounded-xl border p-4 text-sm"
      aria-labelledby="settings-keys"
      ref={top}
    >
      <h3 id="settings-keys" className="text-base font-semibold">
        {t('keys')}
      </h3>
      <p className="text-muted-foreground mt-1">{t('keysHint')}</p>
      {receipt && (
        <div
          role="status"
          data-operation={receipt.operation}
          className="bg-muted mt-3 rounded-lg p-3 [overflow-wrap:anywhere]"
        >
          {m(receipt.action)} ·{' '}
          {m('receipt', {
            operation: receipt.operation,
            id: receipt.connection_id,
            revision: receipt.revision,
          })}
        </div>
      )}
      {problem && (
        <p role="alert" className="text-destructive mt-3">
          {m(problem)}
        </p>
      )}
      {pending && (
        <div className="mt-2 [overflow-wrap:anywhere]">
          {pending}{' '}
          <button
            type="button"
            className={button}
            disabled={busy}
            onClick={() => reconcile(pending)}
          >
            {m('lookup')}
          </button>
        </div>
      )}
      <Editor
        key={preview ? preview.kind + preview.impact.basis : (receipt?.operation ?? 'new')}
        preview={preview}
        busy={blocked}
        submit={submit}
        cancel={() => {
          setPreview(undefined)
          setProblem(undefined)
        }}
      />
      <form
        className="mt-5 flex flex-wrap items-end gap-2 border-t pt-3"
        onSubmit={(event) => {
          event.preventDefault()
          const params = new URLSearchParams()
          for (const [k, v] of new FormData(event.currentTarget))
            if (String(v).trim()) params.set(k, String(v).trim())
          setSearch(params.toString())
          setCursor('')
        }}
      >
        <label className="min-w-0 flex-1 basis-36">
          {m('byProvider')}
          <input className={field} name="provider" maxLength={64} />
        </label>
        <label>
          {m('byStatus')}
          <select name="status" className={field}>
            <option value="">{m('all')}</option>
            <option value="active">{t('active')}</option>
            <option value="unverified">{m('unverified')}</option>
            <option value="revoked">{t('revoked')}</option>
          </select>
        </label>
        <button className={button} type="submit">
          {m('filter')}
        </button>
      </form>
      {list.isError && (
        <button type="button" className={button} onClick={() => void list.refetch()}>
          {m('reload')}
        </button>
      )}
      <ul className="mt-3 divide-y">
        {list.data?.credentials.map((c) => (
          <li
            key={c.id}
            data-credential-status={c.status}
            data-connection={c.connection_id}
            className="space-y-1 py-3 [overflow-wrap:anywhere]"
          >
            <strong>
              {c.connection_name || c.provider} · {c.connection_id.slice(-6)}
            </strong>{' '}
            · {c.status === 'unverified' ? m('unverified') : t(c.status)}
            <p>
              {c.provider} · {c.model_names.join(', ')} · ****{c.hint}
            </p>
            <p>{c.base_url || m('providerDefault')}</p>
            <p className="text-muted-foreground">
              {m('updated', {
                revision: c.revision,
                time: new Date(c.updated_at).toLocaleString(),
              })}
            </p>
            {c.status !== 'revoked' && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={button}
                  disabled={blocked || !!preview}
                  onClick={() => inspect(c.id, 'update')}
                >
                  {m('edit')}
                </button>
                <button
                  type="button"
                  className={button}
                  disabled={blocked || !!preview}
                  onClick={() => inspect(c.id, 'revoke')}
                >
                  {t('revoke')}
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {list.data && !list.data.credentials.length && <p>{t('noKeys')}</p>}
      {cursor && (
        <button type="button" className={button} onClick={() => setCursor('')}>
          {m('first')}
        </button>
      )}
      {list.data?.cursor && (
        <button type="button" className={button} onClick={() => setCursor(list.data?.cursor ?? '')}>
          {m('next')}
        </button>
      )}
    </section>
  )
}
