'use client'
import { useState } from 'react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useQuery } from '@tanstack/react-query'
import { RequestFailure } from '@/components/common/request-failure'
import { Button } from '@/components/ui/button'
import { ResourceLink } from './resource-link'
import { ReadApprovalControl } from '@/components/workbench/read-approval-control'
import { useWorkbench } from '@/lib/workbench/context'
import { routes } from '@/lib/workbench/routes'
import type { UsageFilters } from '@/lib/workbench/resource-history'
import {
  grantPage,
  grantKey,
  views,
  type Grant,
  type GrantFilters,
} from '@/lib/workbench/resource-grants'

type Records = (filters: UsageFilters) => void
const input = 'w-full min-w-0 rounded-md border bg-background px-3 py-2 text-base'
const action =
  'inline-flex min-h-10 items-center justify-start whitespace-normal text-left underline underline-offset-4'

function useGrants(owner: string, filters: GrantFilters) {
  const { csrfToken } = useWorkbench()
  return useQuery({
    queryKey: [...grantKey(owner), filters],
    queryFn: () => grantPage(filters, csrfToken),
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: 'always',
    refetchInterval: ({ state: { data } }) => {
      const expiry =
        data?.items
          .flatMap((g) => g.paths.map((p) => p.expires_at ?? g.expires_at))
          .filter((v): v is string => !!v && Date.parse(v) > Date.parse(data.checked_at))
          .map((v) => Date.parse(v) - Date.parse(data.checked_at)) ?? []
      return Math.max(1500, Math.min(60000, ...expiry))
    },
  })
}

function usage(item: Grant): UsageFilters | null {
  const p = item.paths[0]
  switch (item.basis) {
    case 'read':
    case 'formal':
      return { approval_id: item.grant_id, task_id: item.task_id ?? undefined, visibility: 'all' }
    case 'decision':
      return { decision_id: item.grant_id, task_id: item.task_id ?? undefined, visibility: 'all' }
    case 'registration':
      return {
        asset_id: p.asset_id ?? undefined,
        version: p.version ?? undefined,
        visibility: 'all',
      }
    case 'installation':
      return { asset_id: item.grant_id, visibility: 'all' }
    case 'platform':
      return null
  }
}

export function GrantEvidence({
  item,
  records,
  owner,
}: {
  item: Grant
  records?: Records
  owner: string
}) {
  const { locale } = useWorkbench()
  const t = useTranslations('resourceGrants')
  const [expanded, toggle] = useState(false)
  const target = usage(item)
  const time = (v: string | null) => (v ? new Date(v).toLocaleString(locale) : t('open'))
  const first = item.paths[0]
  return (
    <article className="min-w-0 space-y-2 rounded-lg border p-3 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold">
          {first.name}
          {first.account && ' · ' + first.account}
        </h3>
        <span>{t('basis.' + item.basis)}</span>
      </div>
      <p>{t('party.' + item.basis)}</p>
      {item.basis === 'installation' && (
        <p className="text-muted-foreground">{t('qualification')}</p>
      )}
      <ul className="divide-y">
        {item.paths.map((p, i) => (
          <li key={i} className="space-y-1 py-2">
            {i > 0 && (p.asset_id !== first.asset_id || p.name !== first.name) && (
              <p>
                {p.name} {p.account}
              </p>
            )}
            <p>
              <strong>{t('state.' + p.state)}</strong> · {p.step && p.step + ' · '}
              {p.entry} {p.version && ' · v' + p.version}
            </p>
            {p.purpose && <p>{p.purpose}</p>}
            {p.effect && (
              <p
                className={
                  p.effect === 'send' || p.effect === 'write'
                    ? 'font-medium text-amber-800 dark:text-amber-300'
                    : ''
                }
              >
                {t('effect.' + p.effect)} {p.destination}
              </p>
            )}
            {p.delegated && <p>{t('delegated')}</p>}
            {!!p.dependencies.length && <p>{t('missing', { names: p.dependencies.join(', ') })}</p>}
            <p>
              {t('expiry')} · {time(p.expires_at ?? item.expires_at)}
            </p>
            {p.changed_at && (
              <p>
                {t('changed')} · {time(p.changed_at)}
              </p>
            )}
            <p className="text-muted-foreground">{t(p.verified_zero ? 'zero' : 'cost')}</p>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className={action}
        aria-expanded={expanded}
        onClick={() => toggle(!expanded)}
      >
        {t('detail')}
      </button>
      {expanded && (
        <div className="space-y-2 border-t pt-3">
          <p>
            {t('id')} · {item.reference ?? item.grant_id}
          </p>
          <p>
            {t('revision')} · {item.revision}
          </p>
          {item.decided_at && (
            <p>
              {t('since')} · {time(item.decided_at)}
            </p>
          )}
          {item.session_id && (
            <p>
              {t('session')} · {item.session_id}
            </p>
          )}
          {item.task_id && (
            <p>
              {t('commission')} · {item.task_id}
            </p>
          )}
          {item.paths.map((p, i) => (
            <div key={i}>
              {!!p.fields.length && (
                <p>
                  {t('fields')} · {p.fields.join(', ')}
                </p>
              )}
              {p.context && (
                <p>
                  {p.step} · {p.context}
                </p>
              )}
              {p.asset_id && (
                <p>
                  {t('asset')} · {p.asset_id}
                </p>
              )}
            </div>
          ))}
          {records && item.basis === 'read' && item.session_id && (
            <ReadApprovalControl
              approvalId={item.grant_id}
              sessionId={item.session_id}
              owner={owner}
              revoked={first.state === 'withdrawn'}
            />
          )}
          {records &&
            item.task_id &&
            item.session_id &&
            (item.basis === 'decision' || item.basis === 'formal' || item.basis === 'read') && (
              <ResourceLink
                label={t('task')}
                owner={owner}
                target={{
                  basis: item.basis,
                  target_id: item.grant_id,
                  task_id: item.task_id,
                  session_id: item.session_id,
                  attempt_id: null,
                }}
              />
            )}
          {item.basis === 'installation' && (
            <Link
              className={action}
              href={
                routes.methods(locale) +
                '?kind=' +
                (first.account != null ? 'mcp' : 'skill') +
                '&asset=' +
                item.grant_id
              }
            >
              {t('settings')}
            </Link>
          )}
          {records && target && (
            <div>
              <Button variant="outline" onClick={() => records(target)}>
                {t('history')}
              </Button>
            </div>
          )}
        </div>
      )}
    </article>
  )
}

function Pager({
  pages,
  set,
  next,
}: {
  pages: string[]
  set: (v: string[]) => void
  next: string | null
}) {
  const t = useTranslations('resourceGrants')
  if (!pages.length && !next) return null
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        size="sm"
        variant="outline"
        disabled={!pages.length}
        onClick={() => set(pages.slice(0, -1))}
      >
        {t('previous')}
      </Button>
      <Button
        size="sm"
        variant="outline"
        disabled={!next}
        onClick={() => next && set([...pages, next])}
      >
        {t('next')}
      </Button>
    </div>
  )
}

function Results({
  openAccount,
  owner,
  filters,
  records,
}: {
  owner: string
  filters: GrantFilters
  records: Records
  openAccount?: (id: string) => void
}) {
  const t = useTranslations('resourceGrants')
  const { locale } = useWorkbench()
  const [pages, set] = useState<string[]>([])
  const query = useGrants(owner, { ...filters, cursor: pages.at(-1) })
  const data = query.data
  if (query.isError)
    return (
      <RequestFailure
        error={query.error}
        retry={() => (pages.length ? set([]) : void query.refetch())}
      />
    )
  if (!data) return <p role="status">{t('loading')}</p>
  return (
    <div className="min-w-0 space-y-3">
      {!!data.gaps.length && (
        <div className="bg-muted rounded-lg p-3 [overflow-wrap:anywhere]">
          <h3 className="font-semibold">{t('gaps')}</h3>
          {data.gaps.map(({ asset_id, ...gap }, i) => (
            <div key={asset_id ?? gap.name + i}>
              {gap.name}
              {gap.account && ' · ' + gap.account} · {t('state.' + gap.state)}
              {gap.state === 'reauth_required' && asset_id && openAccount && (
                <button type="button" className={action} onClick={() => openAccount(asset_id)}>
                  {t('openAccount')}
                </button>
              )}
              {gap.task_id && (
                <Link
                  className={action}
                  href={routes.home(locale) + '?ref=' + encodeURIComponent(gap.task_id)}
                >
                  {t('task')}
                </Link>
              )}
            </div>
          ))}
        </div>
      )}
      <p role="status">
        {t('count', { count: data.matched, pending: data.unverified })} ·{' '}
        {new Date(data.checked_at).toLocaleString(locale)}
      </p>
      {!data.items.length && <p>{t('empty')}</p>}
      {data.items.map((item) => (
        <GrantEvidence
          key={item.basis + item.grant_id}
          owner={owner}
          item={item}
          records={(target) =>
            records({
              ...target,
              asset_id: filters.asset_id ?? target.asset_id,
              version: filters.version ?? target.version,
            })
          }
        />
      ))}
      <Pager pages={pages} set={set} next={data.cursor} />
    </div>
  )
}

export function ResourceGrants({
  openAccount,
  onClear,
  owner,
  initial,
  records,
}: {
  owner: string
  initial: GrantFilters
  onClear?: () => void
  records: Records
  openAccount?: (id: string) => void
}) {
  const t = useTranslations('resourceGrants')
  const [filters, set] = useState<GrantFilters>(initial)
  const [invalid, error] = useState(false)
  const [revision, clear] = useState(0)
  return (
    <div className="min-w-0 space-y-3 text-sm">
      <p>{t('intro')}</p>
      <div className="flex flex-wrap gap-2">
        {views.map((v) => (
          <Button
            key={v}
            size="sm"
            variant={(filters.view ?? 'active') === v ? 'default' : 'outline'}
            aria-pressed={(filters.view ?? 'active') === v}
            onClick={() => set({ ...filters, view: v })}
          >
            {t('view.' + v)}
          </Button>
        ))}
      </div>
      {(filters.asset_id || filters.grant_id) && (
        <p className="[overflow-wrap:anywhere]">
          {t('limited')} · {filters.asset_id ?? filters.grant_id} {filters.version}
        </p>
      )}
      <form
        key={revision}
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault()
          const values = new FormData(event.currentTarget)
          const date = (key: string, days = 0) => {
            const raw = values.get(key)
            if (!raw) return undefined
            const value = new Date(raw + 'T00:00:00')
            value.setDate(value.getDate() + days)
            return value.toISOString()
          }
          const since = date('since'),
            until = date('until', 1)
          if (since && until && since >= until) {
            error(true)
            return
          }
          error(false)
          set({ ...filters, term: String(values.get('term') ?? '').trim(), since, until })
        }}
      >
        <input
          type="search"
          name="term"
          maxLength={160}
          aria-label={t('term')}
          placeholder={t('term')}
          className={input}
        />
        <details>
          <summary className="min-h-10 cursor-pointer py-2 underline">{t('dates')}</summary>
          <div className="grid min-w-0 gap-2 sm:grid-cols-2">
            {(['since', 'until'] as const).map((k) => (
              <label key={k} className="min-w-0">
                {t(k)}
                <input type="date" name={k} className={input} />
              </label>
            ))}
          </div>
        </details>
        {invalid && <p role="alert">{t('invalid')}</p>}
        <div className="flex flex-wrap gap-2">
          <Button type="submit">{t('apply')}</Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              error(false)
              clear(revision + 1)
              set({})
              onClear?.()
            }}
          >
            {t('clear')}
          </Button>
        </div>
      </form>
      <Results
        key={JSON.stringify(filters)}
        openAccount={openAccount}
        owner={owner}
        filters={filters}
        records={records}
      />
    </div>
  )
}

export function GrantImpact({ owner, asset }: { owner: string; asset: string }) {
  const t = useTranslations('resourceGrants')
  const [pages, set] = useState<string[]>([])
  const query = useGrants(owner, { view: 'tasks', asset_id: asset, cursor: pages.at(-1) })
  if (query.isError) return <p role="alert">{t('incomplete')}</p>
  if (!query.data) return <p role="status">{t('loading')}</p>
  return (
    <div className="space-y-1 [overflow-wrap:anywhere]">
      <p>{t('impact', { count: query.data.matched })}</p>
      {!!query.data.unverified && <p role="alert">{t('incomplete')}</p>}
      {query.data.items.map((item) => (
        <p key={item.basis + item.grant_id}>
          {item.task_id ?? item.session_id} ·{' '}
          {item.paths.map((p) => (p.step ?? p.entry) + ' · ' + t('state.' + p.state)).join(' / ')}
          {item.task_id &&
            item.session_id &&
            (item.basis === 'formal' || item.basis === 'decision' || item.basis === 'read') && (
              <ResourceLink
                owner={owner}
                label={t('task')}
                target={{
                  basis: item.basis,
                  target_id: item.grant_id,
                  session_id: item.session_id,
                  task_id: item.task_id,
                  attempt_id: null,
                }}
              />
            )}
        </p>
      ))}
      <Pager pages={pages} set={set} next={query.data.cursor} />
    </div>
  )
}
