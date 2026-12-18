'use client'

import { useMutation, useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { PublicOperations } from './public-operations'
import { RequestFailure } from '@/components/common/request-failure'
import { useWorkbench } from '@/lib/workbench/context'
import { routes } from '@/lib/workbench/routes'
import { openInstallation, type ConnectionService } from '@/lib/workbench/capabilities'
import { methodSkillCenterKey } from '@/lib/workbench/method-skill-center'
import { WorkbenchError } from '@/lib/workbench/http'
import {
  submitRequest,
  checkReceipt,
  loadRequests,
  markSeen,
  type MyRequest,
} from '@/lib/workbench/service-requests'

const field = 'block mt-1 w-full rounded-lg border bg-background px-3 py-2 text-base'
const card = 'space-y-3 rounded-xl border p-4 text-sm'
type View = 'directory' | 'mine' | 'apply'
type Filters = Record<string, string>
const storageKey = (owner: string) => 'mcp-submission:' + owner
function pending(owner: string) {
  try {
    return sessionStorage.getItem(storageKey(owner))
  } catch {
    return null
  }
}

export function ServiceDirectory({ form }: { form: (service: ConnectionService) => ReactNode }) {
  const { user, locale } = useWorkbench()
  const owner = user?.actorId ?? ''
  const t = useTranslations('mcpRequests')
  const c = useTranslations('capabilities')
  const [tab, setTab] = useState<View>(() => (pending(owner) ? 'apply' : 'directory'))
  const [request, setRequest] = useState('')
  const [search, type] = useState('')
  const [filter, select] = useState<Filters>({})
  const [chosen, choose] = useState('')
  const directory = useQuery({
    queryKey: [...methodSkillCenterKey, owner, 'directory', filter],
    queryFn: () =>
      openInstallation('connection', undefined, Object.keys(filter).length ? filter : undefined),
    enabled: tab === 'directory',
    gcTime: 0,
    retry: false,
  })
  const data = directory.data
  const items = data?.services ?? []
  const selected = items.find((s) => s.service_id === chosen) ?? (!chosen ? items[0] : undefined)
  const open = (id: string) => {
    type('')
    select({ service_id: id })
    choose(id)
    setTab('directory')
  }
  const submitSearch = (q: string, after?: string) => {
    choose('')
    select({ ...(q && { q }), ...(after && { after }) })
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {(['directory', 'mine', 'apply'] as const).map((v) => (
          <Button
            key={v}
            variant={tab === v ? 'default' : 'outline'}
            aria-pressed={v === tab}
            onClick={() => {
              setTab(v)
              setRequest('')
            }}
          >
            {t(v)}
          </Button>
        ))}
      </div>
      {tab === 'apply' ? (
        <Application
          owner={owner}
          initial={search}
          view={(id) => {
            setRequest(id)
            setTab('mine')
          }}
        />
      ) : tab === 'mine' ? (
        <MyRequests owner={owner} initial={request} open={open} />
      ) : (
        <>
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault()
              submitSearch(search.trim())
            }}
          >
            <label className="block text-sm">
              {t('find')}
              <input
                type="search"
                className={field}
                maxLength={110}
                value={search}
                onChange={(e) => type(e.target.value)}
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant="outline">
                {t('search')}
              </Button>
              {Object.keys(filter).length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    type('')
                    submitSearch('')
                  }}
                >
                  {t('all')}
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                disabled={directory.isFetching}
                onClick={() => void directory.refetch()}
              >
                {t('reload')}
              </Button>
            </div>
          </form>
          {directory.isError ? (
            <RequestFailure error={directory.error} retry={() => void directory.refetch()} />
          ) : !data || directory.isFetching ? (
            <p role="status">{c('loading')}</p>
          ) : !items.length ? (
            <p role="status">{filter.service_id ? t('unavailable') : c('noServices')}</p>
          ) : (
            <>
              {!data.runtime_enabled && (
                <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                  {c('runtimeUnavailable')}
                </p>
              )}
              <label className="block text-sm">
                {c('service')}
                <select
                  className={field}
                  value={selected?.service_id ?? ''}
                  onChange={(e) => choose(e.target.value)}
                >
                  {!selected && <option value="">{t('choose')}</option>}
                  {items.map((s) => (
                    <option key={s.service_id} value={s.service_id}>
                      {s.name} · {s.provider}
                    </option>
                  ))}
                </select>
              </label>
              {data.next_service && (
                <Button
                  variant="outline"
                  onClick={() => submitSearch(filter.q ?? '', data.next_service!)}
                >
                  {t('next')}
                </Button>
              )}
              {selected && (
                <div className="space-y-3" key={selected.service_id + ':' + selected.revision}>
                  <p className="text-sm">{selected.purpose}</p>
                  <PublicOperations service={selected} reload={() => void directory.refetch()} />
                  {selected.accounts.length > 0 && (
                    <div className={card}>
                      <p className="font-medium">{t('existing')}</p>
                      {selected.accounts.map((a) => (
                        <Link
                          key={a.id}
                          href={routes.methods(locale) + '?kind=mcp&asset=' + a.id}
                          className="block py-2 underline"
                        >
                          {a.name} · {a.account_label}
                        </Link>
                      ))}
                    </div>
                  )}
                  {form(selected)}
                </div>
              )}
            </>
          )}
        </>
      )}
    </div>
  )
}
function Application({
  owner,
  initial,
  view,
}: {
  owner: string
  initial: string
  view: (id: string) => void
}) {
  const { csrfToken } = useWorkbench()
  const t = useTranslations('mcpRequests')
  const [name, rename] = useState(initial.slice(0, 100))
  const [documentation, documentAt] = useState('')
  const [operation, remember] = useState(() => pending(owner))
  const [result, show] = useState('')
  const [issue, report] = useState<'validation' | 'safe' | 'unknownResult' | 'checking' | null>(
    operation ? 'unknownResult' : null,
  )
  const resolve = useMutation({
    retry: false,
    mutationFn: async (mode: 'submit' | 'read') => {
      if (mode === 'read' && operation) return checkReceipt(operation)
      if (!owner || pending(owner) || operation) throw new Error('pending')
      const id = crypto.randomUUID()
      sessionStorage.setItem(storageKey(owner), id)
      remember(id)
      return submitRequest(
        { operation_id: id, name: name.trim(), documentation: documentation.trim() },
        csrfToken,
      )
    },
    onSuccess: (receipt) => {
      if (pending(owner) === receipt.operation_id) sessionStorage.removeItem(storageKey(owner))
      show(receipt.request_id)
      remember(null)
      report(null)
    },
    onError: (err, mode) => {
      const id = pending(owner)
      if (!id) {
        report('safe')
        return
      }
      if (mode === 'submit' && err instanceof WorkbenchError && err.status === 422) {
        sessionStorage.removeItem(storageKey(owner))
        remember(null)
        report('validation')
        return
      }
      remember(id)
      report('unknownResult')
    },
  })
  if (result)
    return (
      <section className={card}>
        <p role="status">
          {t('submitted')} · {result}
        </p>
        <Button variant="outline" onClick={() => view(result)}>
          {t('progress')}
        </Button>
      </section>
    )
  if (operation)
    return (
      <section className={card}>
        <p role="status">{t(resolve.isPending ? 'checking' : 'unknownResult')}</p>
        <p>
          {t('operation')} · {operation}
        </p>
        <Button
          variant="outline"
          disabled={resolve.isPending}
          onClick={() => resolve.mutate('read')}
        >
          {t('checkReceipt')}
        </Button>
      </section>
    )
  return (
    <form
      className={card}
      onSubmit={(e) => {
        e.preventDefault()
        if (!resolve.isPending) resolve.mutate('submit')
      }}
    >
      <p>{t('privacy')}</p>
      <label className="block">
        {t('name')}
        <input
          className={field}
          value={name}
          onChange={(e) => rename(e.target.value)}
          required
          maxLength={100}
          autoComplete="off"
        />
      </label>
      <label className="block">
        {t('documentation')}
        <input
          className={field}
          type="url"
          value={documentation}
          onChange={(e) => documentAt(e.target.value)}
          required
          maxLength={1024}
          autoComplete="off"
        />
      </label>
      {issue && <p role="alert">{t(issue)}</p>}
      <Button type="submit" disabled={resolve.isPending || !name.trim() || !documentation.trim()}>
        {t('submit')}
      </Button>
    </form>
  )
}

function MyRequests({
  owner,
  initial,
  open,
}: {
  owner: string
  initial: string
  open: (id: string) => void
}) {
  const { csrfToken, locale } = useWorkbench()
  const t = useTranslations('mcpRequests')
  const c = useTranslations('capabilities')
  const [name, type] = useState('')
  const [state, select] = useState('')
  const [filters, search] = useState<Filters>(initial ? { request_id: initial } : {})
  const query = useQuery({
    queryKey: [...methodSkillCenterKey, owner, 'my-requests', filters],
    queryFn: () => loadRequests(filters),
    gcTime: 0,
    retry: false,
  })
  const notice = useMutation({
    mutationFn: async (item: MyRequest) => {
      const fresh = (await loadRequests({ request_id: item.request_id })).items[0]
      if (fresh?.request_id !== item.request_id) throw new Error('Request unavailable')
      await markSeen(fresh, csrfToken)
      return fresh
    },
    onSuccess: (record) => search({ request_id: record.request_id }),
    retry: false,
  })
  const next = query.data?.cursor
  return (
    <div className="space-y-3">
      <form
        className={card}
        onSubmit={(e) => {
          e.preventDefault()
          notice.reset()
          search({ ...(name.trim() && { q: name.trim() }), ...(state && { state }) })
        }}
      >
        <label className="block">
          {t('name')}
          <input
            type="search"
            className={field}
            maxLength={110}
            value={name}
            onChange={(e) => type(e.target.value)}
          />
        </label>
        <label className="block">
          {t('state')}
          <select className={field} value={state} onChange={(e) => select(e.target.value)}>
            <option value="">{t('allStates')}</option>
            {(['submitted', 'reviewing', 'accepted', 'declined'] as const).map((v) => (
              <option key={v} value={v}>
                {t(v)}
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="outline">
            {t('search')}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={query.isFetching}
            onClick={() => {
              notice.reset()
              void query.refetch()
            }}
          >
            {t('reload')}
          </Button>
          {(filters.after || filters.request_id) && (
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                select('')
                type('')
                notice.reset()
                search({})
              }}
            >
              {t('mineAll')}
            </Button>
          )}
        </div>
      </form>
      {notice.isError && <p role="alert">{t('changed')}</p>}
      {query.isError ? (
        <RequestFailure error={query.error} retry={() => void query.refetch()} />
      ) : query.isFetching || !query.data ? (
        <p role="status">{c('loading')}</p>
      ) : !query.data.items.length ? (
        <p role="status">{t('empty')}</p>
      ) : (
        <>
          {query.data.items.map((item) => (
            <article key={item.request_id} className={card}>
              <h3 className="font-medium">{item.name}</h3>
              <p>
                {t(item.state)}
                {item.availability && ' · ' + t(item.availability)}
              </p>
              <p>
                {new Date(item.submitted_at).toLocaleString(locale)} · {item.request_id}
              </p>
              <p>{item.documentation}</p>
              {item.public_reason && <p>{item.public_reason}</p>}
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  disabled={notice.isPending}
                  onClick={() => notice.mutate(item)}
                >
                  {t('progress')}
                </Button>
                {item.service_id && item.availability === 'connectable' && (
                  <Button onClick={() => open(item.service_id!)}>{t('connect')}</Button>
                )}
              </div>
            </article>
          ))}
          {next && (
            <Button
              variant="outline"
              onClick={() =>
                search({ ...filters, before: next.submitted_at, after: next.request_id })
              }
            >
              {t('next')}
            </Button>
          )}
        </>
      )}
    </div>
  )
}
