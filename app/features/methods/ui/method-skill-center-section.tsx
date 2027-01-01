'use client'

import {
  ClassificationNotice,
  UnitClassification,
  useResourceEdits,
  type ShowClassification,
} from './resource-specialties'
import { SpecialtySearch } from '@/components/common/specialty-search'
import { useSpecialties } from '@/components/program-editor/shared/entry-specialties'
import { ChangeResult } from '@/components/workbench/connection-changes'
import type { ChangeReceipt } from '@/lib/workbench/connection-changes'
import { RefreshResult } from './connection-refresh'
import type { RefreshReceipt, SkillImportResult } from '@/lib/workbench/capabilities'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { AuthorizationResult } from './connection-results'
import { Maintenance, ConfirmVersion } from './maintenance'
import { handoffKey } from '@/lib/workbench/resource-handoffs'
import { useSearchParams } from 'next/navigation'
import { useRef, useState } from 'react'
import { z } from 'zod'

import { RequestFailure } from '@/components/common/request-failure'
import { Button } from '@/components/ui/button'
import { ResourceGrants } from '@/components/workbench/resource-grants'
import { ResourceHistory } from '@/components/workbench/resource-history'
import { useWorkbench } from '@/lib/workbench/context'
import { useHydrated } from '@/lib/common/use-hydrated'
import { WorkbenchError } from '@/lib/workbench/http'
import { grantKey, type GrantFilters } from '@/lib/workbench/resource-grants'
import { usageKey, type UsageFilters } from '@/lib/workbench/resource-history'
import {
  methodSkillCenterKey,
  resourcePages,
  searchResources,
  type Resource,
  type ResourceFilters,
  type ResourceKind,
} from '@/lib/workbench/method-skill-center'
import { SkillDiscovery } from './skill-discovery'
import { LinkInventory } from './link-inventory'
import { Installation } from './installation'
import { SkillNotice } from './skill-decisions'
import type { DecisionReceipt } from '@/lib/workbench/skill-changes'
import { Program } from './method-skill-center-sources'

const kinds = ['mcp', 'skill', 'program'] as const
type Tab = 'resources' | 'grants' | 'usage'
type Panel = { kind: ResourceKind; item?: Resource; account?: string }

export function MethodSkillCenterSection() {
  const { user } = useWorkbench()
  const params = useSearchParams()
  const ready = useHydrated()
  const t = useTranslations('capabilities')
  if (!ready) return <p role="status">{t('loading')}</p>
  const refs = params.getAll('handoff')
  if (refs.length)
    return (
      <Maintenance
        authorization={(op, ref) => <AuthorizationResult operation={op} handoff={ref} />}
        key={user?.actorId + '-' + refs.join(',')}
        reference={refs.length === 1 ? refs[0] : ''}
      >
        {(r) => <Center owner={user?.actorId} kind={r.kind} handoff={r.reference} />}
      </Maintenance>
    )
  const kind = kinds.find((k) => k === params.get('kind')) ?? null
  const id = z.uuid().safeParse(params.get('asset')).data
  return (
    <Center
      key={JSON.stringify([user?.actorId, kind, id])}
      owner={user?.actorId}
      kind={kind}
      id={id}
    />
  )
}

function Center({
  owner,
  kind,
  id,
  handoff = null,
}: {
  handoff?: string | null
  owner?: string
  kind: ResourceKind | null
  id?: string
}) {
  const t = useTranslations('methodSkillCenter')
  const tags = useTranslations('resourceSpecialties')
  const c = useTranslations('capabilities')
  const callers = useTranslations('directRegistry.callers')
  function versionLabel(item: Resource) {
    if (item.kind === 'program' && item.version_count) {
      return [
        t('programVersions', { count: item.version_count, version: item.revision! }),
        item.program_callers && callers(item.program_callers),
        item.recommended_version && t('recommended', { version: item.recommended_version }),
      ]
        .filter(Boolean)
        .join(' · ')
    }
    return item.account ?? (item.version ? 'v' + item.version : t('builtin'))
  }
  const { locale, csrfToken } = useWorkbench()
  const params = useSearchParams()
  const client = useQueryClient()
  const [tab, setTab] = useState<Tab>('resources')
  const [filters, filter] = useState<ResourceFilters>({
    kind,
    view: 'sources',
    groups: null,
    term: '',
    attention: false,
    page: 1,
    asset_id: id,
  })
  const [term, type] = useState('')
  const operation =
    !handoff && kind === 'mcp' ? z.uuid().safeParse(params.get('operation')).data : undefined
  const [panel, open] = useState<Panel | null>(
    operation && id ? { kind: 'mcp', account: id } : null,
  )
  const [scope, setScope] = useState<UsageFilters>({})
  const [grantScope, setGrants] = useState<GrantFilters>({})
  const [saved, report] = useState('')
  const [skillResult, setSkillResult] = useState<DecisionReceipt | null>(null)
  const [connectionResult, connectionChanged] = useState<ChangeReceipt | null>(null)
  const [receipt, refreshed] = useState<RefreshReceipt | null>(null)
  const trigger = useRef<HTMLElement | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const detail = useRef<HTMLElement>(null)
  const query = useQuery({
    queryKey: [...resourcePages(owner, locale), filters],
    queryFn: () => searchResources(filters, locale, csrfToken),
    retry: false,
    gcTime: 0,
  })
  const row = panel?.account
    ? query.data?.items.find((item) => item.id === panel.account && item.kind === 'mcp')
    : panel?.item
  const vocab = useSpecialties(
    !handoff && tab === 'resources' && (!!query.data?.items.length || !!filters.groups),
  )
  const edits = useResourceEdits(query.error, query.isFetching ? undefined : query.data, () => {
    filter((prev) => ({ ...prev, page: 1, revision: undefined }))
    void client.invalidateQueries({ queryKey: resourcePages(owner, locale) })
    if (panel)
      void client.invalidateQueries({
        queryKey:
          panel.kind === 'program'
            ? [...methodSkillCenterKey, 'sources', owner, 'versions']
            : [...methodSkillCenterKey, owner, 'form'],
      })
  })
  const data = query.isError || edits.forbidden ? undefined : query.data
  const vocabulary = vocab.isError ? undefined : vocab.data
  const classify: ShowClassification | undefined =
    !handoff && row
      ? (unit) =>
          unit && (
            <UnitClassification
              key={unit.definition}
              item={{ id: row.id, kind: row.kind, unit }}
              v={vocabulary}
              edits={edits}
            />
          )
      : undefined
  function skillChanged(saved: DecisionReceipt) {
    setSkillResult(saved)
    filter((current) => ({
      ...current,
      asset_id:
        current.asset_id === saved.previous_id
          ? saved.action === 'remove'
            ? undefined
            : saved.asset_id
          : current.asset_id,
      revision: undefined,
      page: 1,
    }))
  }
  function imported({ id, operation_id, classification }: SkillImportResult) {
    type('')
    change({
      kind: 'skill',
      view: 'sources',
      groups: null,
      asset_id: id,
      attention: false,
      term: '',
    })
    report(
      [t('imported'), classification?.paths.join(' · '), operation_id].filter(Boolean).join(' · '),
    )
    requestAnimationFrame(() => heading.current?.focus())
  }
  function openAccount(id: string) {
    setTab('resources')
    type('')
    change({ kind: 'mcp', view: 'sources', groups: null, asset_id: id, attention: false, term: '' })
    open({ kind: 'mcp', account: id })
    requestAnimationFrame(() => detail.current?.focus())
  }
  const current = row && data?.items.find((r) => r.kind === row.kind && r.id === row.id)
  const missing = row && (!current || current.revision !== row.revision)
  const pin = row?.revision ? { id: row.id, revision: row.revision } : undefined
  function show(next: Panel, button: HTMLElement) {
    trigger.current = button
    report('')
    refreshed(null)
    connectionChanged(null)
    setSkillResult(null)
    open(next)
    requestAnimationFrame(() => detail.current?.focus())
  }
  function close() {
    if (handoff) void client.invalidateQueries({ queryKey: handoffKey(owner, handoff) })
    open(null)
    requestAnimationFrame(() => {
      const button = trigger.current
      ;(button?.isConnected ? button : heading.current)?.focus()
    })
  }
  function change(next: Partial<ResourceFilters>) {
    filter({
      ...filters,
      term: term.trim(),
      page: 1,
      revision: undefined,
      ...next,
    })
    open(null)
    report('')
    refreshed(null)
    connectionChanged(null)
    setSkillResult(null)
  }
  function refresh() {
    if (edits.forbidden) {
      open(null)
      report('')
      refreshed(null)
      connectionChanged(null)
      setSkillResult(null)
      void query.refetch().then((result) => {
        if (result.isSuccess) {
          edits.lookup.reset()
          edits.save.reset()
        }
      })
      return
    }
    if (handoff) void client.invalidateQueries({ queryKey: handoffKey(owner, handoff) })
    void client.invalidateQueries({ queryKey: methodSkillCenterKey })
    if (owner) {
      void client.invalidateQueries({ queryKey: grantKey(owner) })
      void client.invalidateQueries({ queryKey: usageKey(owner) })
    }
  }
  function grants(next: GrantFilters) {
    setGrants({ view: 'all', ...next })
    setScope(next.asset_id ? { asset_id: next.asset_id, version: next.version } : {})
    setTab('grants')
  }
  function records(next: UsageFilters) {
    setScope(next)
    setGrants(next.asset_id ? { view: 'all', asset_id: next.asset_id, version: next.version } : {})
    setTab('usage')
  }
  function clear() {
    setGrants({})
    setScope({})
  }
  const visibleScope = tab === 'grants' ? grantScope : scope
  const only = visibleScope.asset_id
  const selected = filters.kind ? [filters.kind] : kinds
  const header = (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 ref={heading} tabIndex={-1} className="text-xl font-semibold">
        {t('title')}
      </h1>
      <Button variant="outline" size="sm" onClick={refresh} disabled={query.isFetching}>
        {t('refresh')}
      </Button>
    </header>
  )
  if (edits.forbidden)
    return (
      <section className="min-w-0 space-y-4 wrap-anywhere">
        {header}
        <ClassificationNotice edits={edits} />
      </section>
    )
  return (
    <section className="min-w-0 space-y-4 [overflow-wrap:anywhere]">
      {header}
      {operation && <AuthorizationResult operation={operation} handoff={null} open={openAccount} />}
      <div className="flex flex-wrap gap-2">
        {(['resources', 'grants', 'usage'] as const).map((k) => (
          <Button
            key={k}
            size="sm"
            variant={tab === k ? 'default' : 'outline'}
            aria-pressed={tab === k}
            onClick={() => setTab(k)}
          >
            {t('tabs.' + k)}
          </Button>
        ))}
      </div>
      {tab !== 'resources' && only && (
        <Button variant="outline" size="sm" onClick={clear}>
          {t('only', {
            name: row?.id === only ? row.name : only,
            version: visibleScope.version ?? '',
          })}{' '}
          ×
        </Button>
      )}
      {tab === 'grants' && owner && (
        <ResourceGrants
          key={JSON.stringify(grantScope)}
          owner={owner}
          initial={grantScope}
          openAccount={handoff ? undefined : openAccount}
          records={records}
          onClear={clear}
        />
      )}
      {tab === 'usage' && owner && (
        <ResourceHistory
          key={JSON.stringify(scope)}
          owner={owner}
          initial={scope}
          grants={grants}
          onClear={clear}
        />
      )}
      <div hidden={tab !== 'resources'}>
        <div
          className={
            panel
              ? 'grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(20rem,0.88fr)]'
              : 'min-w-0'
          }
        >
          <div className={'min-w-0 space-y-3 ' + (panel ? 'hidden xl:block' : '')}>
            {!handoff && (
              <>
                <div className="flex flex-wrap gap-2">
                  {(['sources', 'units'] as const).map((view) => (
                    <Button
                      key={view}
                      className="min-h-11"
                      aria-pressed={view === filters.view}
                      variant={view === filters.view ? 'default' : 'outline'}
                      onClick={() => change({ view })}
                    >
                      {tags(view)}
                    </Button>
                  ))}
                </div>
                <SpecialtySearch
                  v={vocabulary}
                  groups={filters.groups}
                  apply={(groups) => change({ groups })}
                  reload={() => void vocab.refetch()}
                />
                {!panel && <ClassificationNotice edits={edits} />}
              </>
            )}
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                change({})
              }}
            >
              <input
                type="search"
                maxLength={160}
                aria-label={t('search')}
                placeholder={t('search')}
                value={term}
                onChange={(e) => type(e.target.value)}
                className="bg-background min-h-10 min-w-0 flex-1 rounded-lg border px-3 text-sm"
              />
              <Button type="submit">{t('find')}</Button>
              <label className="flex min-h-10 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={filters.attention}
                  onChange={(e) => change({ attention: e.target.checked })}
                />
                {t('attention')}
              </label>
            </form>
            <div className="flex flex-wrap gap-2">
              {!handoff &&
                ([null, ...kinds] as const).map((k) => (
                  <Button
                    key={k ?? 'all'}
                    size="sm"
                    variant={filters.kind === k ? 'default' : 'outline'}
                    aria-pressed={filters.kind === k}
                    onClick={() =>
                      change({
                        kind: k,
                        asset_id: k && filters.kind !== k ? undefined : filters.asset_id,
                      })
                    }
                  >
                    {t('kind.' + (k ?? 'all'))}
                  </Button>
                ))}
            </div>
            {!handoff && tab === 'resources' && filters.kind === 'mcp' && <LinkInventory />}
            <div className="flex flex-wrap gap-2">
              {selected.map((k) => (
                <Button
                  key={k}
                  variant="outline"
                  size="sm"
                  onClick={(e) => show({ kind: k }, e.currentTarget)}
                >
                  {t('add.' + k)}
                </Button>
              ))}
            </div>
            {!handoff && filters.kind === 'skill' && <SkillDiscovery key={owner} />}
            <SkillNotice
              key={owner + '-' + String(!!panel)}
              saved={skillResult}
              finished={skillChanged}
            />
            {connectionResult && <ChangeResult receipt={connectionResult} />}
            {receipt && <RefreshResult receipt={receipt} />}
            {saved && <p role="status">{saved}</p>}
            {filters.asset_id && (
              <Button size="sm" variant="outline" onClick={() => change({ asset_id: undefined })}>
                {t('showAll')} ×
              </Button>
            )}
            {query.isError ? (
              query.error instanceof WorkbenchError && query.error.status === 409 ? (
                <div role="alert">
                  {t('changed')} <Button onClick={() => change({})}>{t('restart')}</Button>
                </div>
              ) : (
                <RequestFailure error={query.error} retry={() => void query.refetch()} />
              )
            ) : !data ? (
              <p role="status">{t('loading')}</p>
            ) : (
              <>
                <p className="text-muted-foreground text-xs">
                  {t('count', {
                    count: data.total,
                    page: filters.page,
                    time: new Date(data.checked_at).toLocaleTimeString(locale),
                  })}
                </p>
                {!handoff && (
                  <p className="text-sm" role="status">
                    {tags('counts', {
                      sources: data.source_count,
                      units: data.unit_count - data.skill_count,
                      skills: data.skill_count,
                    })}
                  </p>
                )}
                {!data.items.length && (
                  <p role="status">
                    {t(
                      filters.asset_id
                        ? 'missing'
                        : filters.term ||
                            filters.attention ||
                            filters.groups ||
                            filters.view === 'units'
                          ? 'noMatch'
                          : 'empty',
                    )}
                  </p>
                )}
                <ul className="divide-y">
                  {data.items.map((item) => (
                    <li
                      className="min-w-0"
                      key={item.kind + item.id + (item.unit?.definition ?? '')}
                    >
                      <button
                        type="button"
                        onClick={(e) =>
                          !item.unit && filters.groups
                            ? change({ view: 'units', asset_id: item.id, kind: item.kind })
                            : show({ kind: item.kind, item }, e.currentTarget)
                        }
                        className="hover:bg-muted flex w-full flex-wrap items-center justify-between gap-3 py-3 text-left text-sm"
                      >
                        <span className="min-w-0 flex-1 space-y-1">
                          <span className="block font-semibold">
                            {item.name}
                            {!item.unit && item.suggested && ' · ' + tags('suggested')}
                          </span>
                          <span className="text-muted-foreground block">
                            {t('kind.' + item.kind)} · {versionLabel(item)}
                          </span>
                          {item.has_update && (
                            <span className="block text-amber-700">{t('updateAvailable')}</span>
                          )}
                          {item.origin && (
                            <span className="text-muted-foreground block text-xs [overflow-wrap:anywhere]">
                              {item.origin}
                            </span>
                          )}
                          {!item.unit && item.purpose && (
                            <span className="line-clamp-2">{item.purpose}</span>
                          )}
                        </span>
                        <span
                          className={
                            item.attention ? 'font-medium text-amber-700' : 'text-muted-foreground'
                          }
                        >
                          {item.unit
                            ? tags('source')
                            : filters.groups
                              ? tags('matches')
                              : t('state.' + item.status)}{' '}
                          ›
                        </span>
                      </button>
                      {item.unit ? (
                        <UnitClassification item={item} v={vocabulary} edits={edits} />
                      ) : (
                        !handoff &&
                        !filters.groups &&
                        item.status !== 'task' && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="mb-2"
                            onClick={() =>
                              change({ view: 'units', asset_id: item.id, kind: item.kind })
                            }
                          >
                            {tags('matches')}
                          </Button>
                        )
                      )}
                    </li>
                  ))}
                </ul>
                <div className="flex flex-wrap gap-2">
                  {[filters.page - 1, filters.page + 1]
                    .filter((n) => n > 0 && (n - 1) * 20 < data.total)
                    .map((n) => (
                      <Button
                        key={n}
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          change({
                            term: filters.term,
                            asset_id: filters.asset_id,
                            page: n,
                            revision: data.revision,
                          })
                        }
                      >
                        {t(n < filters.page ? 'previousPage' : 'nextPage')}
                      </Button>
                    ))}
                </div>
              </>
            )}
          </div>
          {panel && (
            <aside
              tabIndex={-1}
              ref={detail}
              className="min-w-0 space-y-3 rounded-xl border p-3"
              key={panel.kind + row?.id + row?.revision + (row?.unit?.definition ?? '')}
            >
              <Button size="sm" variant="outline" onClick={close}>
                {t('back')}
              </Button>
              {!handoff && <ClassificationNotice edits={edits} asset={row?.id ?? null} />}
              <h2 className="font-semibold">{row?.name ?? t('add.' + panel.kind)}</h2>
              {panel.account && !row && query.isPending ? (
                <p role="status">{c('loading')}</p>
              ) : missing || (panel.account && !row) ? (
                <p role="alert">{t('changed')}</p>
              ) : (
                <>
                  {row && (
                    <div className="space-y-2 text-sm">
                      <p>
                        {t('kind.' + row.kind)} · {versionLabel(current ?? row)} ·{' '}
                        {t('state.' + (current?.status ?? row.status))}
                      </p>
                      <p>{row.unit?.purpose ?? row.purpose}</p>
                      {row.revision && (
                        <div className="flex flex-wrap gap-2">
                          {handoff && pin && current?.status === 'active' && (
                            <ConfirmVersion reference={handoff} pin={pin} />
                          )}
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => grants({ asset_id: row.id })}
                          >
                            {t('tabs.grants')}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => records({ asset_id: row.id })}
                          >
                            {t('tabs.usage')}
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                  {row?.status === 'task' ? (
                    <p>{t('builtinScope')}</p>
                  ) : panel.kind === 'program' ? (
                    <Program
                      key={owner}
                      pin={pin}
                      initialVersion={row?.unit?.revision}
                      classify={classify}
                      grants={grants}
                      records={records}
                      close={close}
                      saved={(source, receipt) => {
                        close()
                        type('')
                        const next: ResourceFilters = {
                          page: 1,
                          term: '',
                          kind: 'program',
                          view: 'sources',
                          groups: null,
                          asset_id: source.source_id,
                          attention: false,
                        }
                        filter(next)
                        // Refresh only the destination list. The old detail is pinned to the previous revision.
                        void client.invalidateQueries({
                          queryKey: [...resourcePages(owner, locale), next],
                          exact: true,
                        })
                        report(
                          [
                            t('saved', { name: source.name + ' · v' + source.version }),
                            ...Object.entries(receipt?.classifications ?? {}).map(([key, a]) =>
                              [key, ...a.paths, a.operation].join(' · '),
                            ),
                            receipt?.operation_id,
                          ]
                            .filter(Boolean)
                            .join(' · '),
                        )
                      }}
                    />
                  ) : (
                    <Installation
                      imported={handoff ? undefined : imported}
                      connected={handoff ? undefined : openAccount}
                      refreshed={refreshed}
                      connectionChanged={connectionChanged}
                      skillChanged={skillChanged}
                      kind={panel.kind === 'skill' ? 'skill' : 'connection'}
                      pin={pin}
                      operationName={row?.unit?.entry}
                      classify={classify}
                      done={close}
                      handoff={handoff}
                    />
                  )}
                </>
              )}
            </aside>
          )}
        </div>
      </div>
    </section>
  )
}
