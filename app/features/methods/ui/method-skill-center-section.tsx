'use client'

import Link from 'next/link'
import { ResourceGrants, GrantImpact } from '@/components/workbench/resource-grants'
import { grantKey, type GrantFilters, type GrantLink } from '@/lib/workbench/resource-grants'
import { ResourceHistory } from '@/components/workbench/resource-history'
import { type UsageFilters, usageKey } from '@/lib/workbench/resource-history'
import { PlanningMethods } from '@/components/workbench/planning-methods'
import { MethodSkillCenterSources } from './method-skill-center-sources'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { CrossAppLink } from '@/components/common/cross-app-link'
import { RequestFailure } from '@/components/common/request-failure'
import { Button } from '@/components/ui/button'
import { assetAction } from '@/lib/workbench/capabilities'
import { useWorkbench } from '@/lib/workbench/context'
import { routes } from '@/lib/workbench/routes'
import {
  methodSkillCenterInstallation,
  methodSkillCenterInventory,
  methodSkillCenterKey,
  planningDeclaration,
  type RegisteredMethod,
  type MethodSkillCenterAsset,
} from '@/lib/workbench/method-skill-center'

const panel = 'space-y-3 rounded-xl border p-4'

function EntryList({ asset }: { asset: MethodSkillCenterAsset }) {
  const actor = useWorkbench().user?.actorId
  const t = useTranslations('methodSkillCenter')
  const client = useQueryClient()
  const query = useQuery({
    queryKey: [...methodSkillCenterKey, actor, asset.asset_id, asset.revision],
    queryFn: () => methodSkillCenterInstallation(asset.asset_id),
  })
  if (query.isError)
    return <RequestFailure error={query.error} retry={() => void query.refetch()} />
  if (!query.data) return <p>{t('loading')}</p>
  if (query.data.asset_id !== asset.asset_id || query.data.revision !== asset.revision) {
    return (
      <div role="status">
        {t('installationChanged')}{' '}
        <Button
          variant="outline"
          size="sm"
          onClick={() => void client.invalidateQueries({ queryKey: methodSkillCenterKey })}
        >
          {t('refresh')}
        </Button>
      </div>
    )
  }
  return (
    <ul className="space-y-1 text-sm">
      {query.data.entries.map((e) => (
        <li key={e.kind + e.entry}>
          <code className="break-all">{e.entry}</code> · {e.kind}
        </li>
      ))}
      {!query.data.entries.length && <li>{t('emptyEntries')}</li>}
    </ul>
  )
}

function FiveElementDrawer({ reference }: { reference: RegisteredMethod['reference'] }) {
  const t = useTranslations('methodSkillCenter')
  const { csrfToken, user } = useWorkbench()
  const [open, setOpen] = useState(false)
  const query = useQuery({
    queryKey: [...methodSkillCenterKey, user?.actorId, 'declaration', reference],
    queryFn: () => planningDeclaration(reference, csrfToken),
    enabled: open,
    retry: false,
  })
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer text-sm">{t('candidateDeclaration')}</summary>
      {open &&
        (query.isError ? (
          <RequestFailure error={query.error} retry={() => void query.refetch()} />
        ) : !query.data || query.isFetching ? (
          <p className="mt-2 text-sm">{t('loading')}</p>
        ) : (
          <dl className="mt-2 space-y-1 text-sm">
            <dt className="font-medium">{t('candidatePurpose')}</dt>
            <dd className="text-muted-foreground">{query.data.purpose}</dd>
            {query.data.applies_when.length > 0 ? (
              <>
                <dt className="font-medium">{t('candidateApplies')}</dt>
                <dd className="text-muted-foreground">{query.data.applies_when.join(' · ')}</dd>
              </>
            ) : null}
            {query.data.excludes.length > 0 ? (
              <>
                <dt className="font-medium">{t('candidateExcludes')}</dt>
                <dd className="text-muted-foreground">{query.data.excludes.join(' · ')}</dd>
              </>
            ) : null}
            <dt className="font-medium">{t('candidatePromises')}</dt>
            <dd>
              <ul className="space-y-1">
                {Object.entries(query.data.promises).map(([id, text]) => (
                  <li key={id}>
                    <strong>{text}</strong>
                    {query.data.outputs[id]?.length ? (
                      <span className="text-muted-foreground">
                        {' '}
                        · {t('promiseDeliverables')}：{query.data.outputs[id].join(', ')}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ul>
            </dd>
          </dl>
        ))}
    </details>
  )
}

function Installation({
  asset,
  methods,
  records,
  grants,
}: {
  grants: GrantLink
  records: (scope: UsageFilters) => void
  asset: MethodSkillCenterAsset
  methods: RegisteredMethod[]
}) {
  const t = useTranslations('methodSkillCenter'),
    c = useTranslations('capabilities')
  const { csrfToken, locale, user } = useWorkbench()
  const client = useQueryClient()
  const [expanded, setExpanded] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const action = useMutation({
    mutationFn: (revision: number) =>
      assetAction(
        asset.asset_id,
        revision,
        asset.status === 'active' ? 'disable' : 'enable',
        csrfToken,
      ),
    onSettled: async () => {
      setConfirm(false)
      await Promise.all(
        [
          methodSkillCenterKey,
          usageKey(user?.actorId ?? ''),
          grantKey(user?.actorId ?? ''),
          ['capability-catalog'],
          ['capability-selection'],
        ].map((queryKey) => client.invalidateQueries({ queryKey })),
      )
    },
  })
  return (
    <article className={panel}>
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold">{asset.name}</h3>
        <span className="text-sm">{c(`state.${asset.status}`)}</span>
      </header>
      <p className="text-muted-foreground text-sm">
        {asset.account_label || t(asset.kind)} · {c('revision', { revision: asset.revision })}
      </p>
      {methods.length > 0 && (
        <div className="text-sm">
          <strong>{t('derived')}</strong>
          <ul>
            {methods.map((m) => (
              <li key={m.reference.method_id + m.reference.version}>
                {m.title} · v{m.reference.version}
              </li>
            ))}
          </ul>
        </div>
      )}
      <button
        className="text-sm underline"
        onClick={() => setExpanded(!expanded)}
        aria-expanded={expanded}
      >
        {t('entries')}
      </button>
      {expanded && (
        <>
          <EntryList asset={asset} />
          <Button variant="outline" onClick={() => grants({ asset_id: asset.asset_id })}>
            {t('tabs.grants')}
          </Button>
          <Button variant="outline" onClick={() => records({ asset_id: asset.asset_id })}>
            {t('tabs.usage')}
          </Button>
        </>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Link
          className="text-sm underline"
          href={
            routes.settings(locale, asset.kind === 'connection' ? 'connections' : 'skills') +
            '#installation-' +
            asset.asset_id
          }
        >
          {t('manage')}
        </Link>
        {(asset.status === 'active' || asset.status === 'disabled') && !confirm && (
          <Button
            size="sm"
            variant="outline"
            disabled={action.isPending}
            onClick={() =>
              asset.status === 'active' ? setConfirm(true) : action.mutate(asset.revision)
            }
          >
            {c(asset.status === 'active' ? 'disable' : 'enable')}
          </Button>
        )}
      </div>
      {confirm && (
        <div className="bg-muted rounded-md p-3 text-sm" role="group">
          <p>{t('impact', { count: methods.length, name: asset.name })}</p>
          {user?.actorId && <GrantImpact owner={user.actorId} asset={asset.asset_id} />}
          <div className="mt-2 flex gap-2">
            <Button
              size="sm"
              disabled={action.isPending}
              onClick={() => action.mutate(asset.revision)}
            >
              {c('disable')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={action.isPending}
              onClick={() => setConfirm(false)}
            >
              {t('cancel')}
            </Button>
          </div>
        </div>
      )}
      {action.isError && (
        <RequestFailure
          error={action.error}
          retry={() => void client.invalidateQueries({ queryKey: methodSkillCenterKey })}
        />
      )}
    </article>
  )
}

export function MethodSkillCenterSection() {
  const { user } = useWorkbench()
  return <Center key={user?.actorId} owner={user?.actorId} />
}

function Center({ owner }: { owner?: string }) {
  const t = useTranslations('methodSkillCenter')
  const { locale } = useWorkbench()
  const [tab, setTab] = useState<'formal' | 'installed' | 'usage' | 'grants'>('formal')
  const [scope, limit] = useState<UsageFilters>({})
  const [grantScope, setGrantScope] = useState<GrantFilters>({})
  function grants(next: GrantFilters) {
    setGrantScope({ view: 'all', ...next })
    setTab('grants')
    setTerm('')
  }
  function records(next: UsageFilters) {
    limit(next)
    setTab('usage')
    setTerm('')
  }
  const [term, setTerm] = useState('')
  const [showPlanningSearch, setShowPlanningSearch] = useState(false)
  const [selectedVariantByParent, setSelectedVariantByParent] = useState<Record<string, string>>({})
  const query = useQuery({
    queryKey: [...methodSkillCenterKey, owner],
    queryFn: methodSkillCenterInventory,
  })
  const client = useQueryClient()
  const data = query.data
  const parentRefKeys = new Set(
    (data?.formal ?? [])
      .filter((m) => !m.variant)
      .map((m) => `${m.reference.method_id}:${m.reference.version}:${m.reference.digest}`),
  )
  const variantsForParent = (ref: RegisteredMethod['reference']) =>
    (data?.formal ?? [])
      .filter(
        (v) =>
          v.variant &&
          v.variant.variant_of.method_id === ref.method_id &&
          v.variant.variant_of.version === ref.version &&
          v.variant.variant_of.digest === ref.digest,
      )
      .sort((a, b) => {
        const ak = a.variant?.variant_kind === 'direct' ? 0 : 1
        const bk = b.variant?.variant_kind === 'direct' ? 0 : 1
        return ak - bk || (a.variant?.label ?? '').localeCompare(b.variant?.label ?? '')
      })
  const matches = (...parts: (string | null)[]) =>
    parts.join(' ').toLowerCase().includes(term.trim().toLowerCase())
  const methods = data?.formal.filter((m) => {
    if (
      m.variant &&
      parentRefKeys.has(
        `${m.variant.variant_of.method_id}:${m.variant.variant_of.version}:${m.variant.variant_of.digest}`,
      )
    ) {
      return false
    }
    const childLabels = variantsForParent(m.reference).map((v) => v.variant?.label ?? v.title)
    return matches(
      m.title,
      m.reference.method_id,
      m.source_entry,
      t('methodKind.' + m.method_kind),
      t('runnerRoute.' + m.runner_route),
      ...childLabels,
    )
  })
  return (
    <section className="space-y-4">
      <header className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">{t('title')}</h1>
          <p className="text-muted-foreground mt-1 text-sm">{t('lead')}</p>
        </div>
        <Button
          size="sm"
          variant="outline"
          disabled={query.isFetching}
          onClick={() => {
            void client.invalidateQueries({ queryKey: methodSkillCenterKey })
            if (owner) {
              void client.invalidateQueries({ queryKey: grantKey(owner) })
              void client.invalidateQueries({ queryKey: usageKey(owner) })
            }
          }}
        >
          {t('refresh')}
        </Button>
      </header>
      <div className="flex flex-wrap gap-2">
        {(['formal', 'installed', 'grants', 'usage'] as const).map((k) => (
          <Button
            key={k}
            size="sm"
            variant={tab === k ? 'default' : 'outline'}
            aria-pressed={tab === k}
            onClick={() => {
              limit({})
              setGrantScope({})
              setTab(k)
              setTerm('')
            }}
          >
            {t(`tabs.${k}`)}
          </Button>
        ))}
      </div>
      {(tab === 'installed' || tab === 'formal') && (
        <input
          type="search"
          aria-label={t('search')}
          placeholder={t('search')}
          className="bg-background w-full rounded-lg border px-3 py-2 text-sm"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
        />
      )}
      {tab === 'grants' && owner && (
        <ResourceGrants
          key={JSON.stringify(grantScope)}
          owner={owner}
          initial={grantScope}
          records={records}
        />
      )}
      {tab === 'usage' && owner && (
        <ResourceHistory
          key={JSON.stringify(scope)}
          owner={owner}
          initial={scope}
          grants={grants}
        />
      )}
      {query.isError ? (
        <RequestFailure error={query.error} retry={() => void query.refetch()} />
      ) : !data ? (
        <p>{t('loading')}</p>
      ) : (
        <>
          {tab === 'installed' && (
            <div className="space-y-6">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-base font-semibold">{t('connectorsAndSkillsHeading')}</h2>
                  <div className="flex gap-4 text-sm underline">
                    <Link href={routes.settings(locale, 'connections')}>{t('connections')}</Link>
                    <Link href={routes.settings(locale, 'skills')}>{t('skills')}</Link>
                  </div>
                </div>
                {data.installed
                  .filter((a) => matches(a.name, a.account_label, a.asset_id))
                  .map((a) => (
                    <Installation
                      key={a.asset_id + ':' + a.revision}
                      asset={a}
                      grants={grants}
                      records={records}
                      methods={data.formal.filter((m) => m.source_asset_id === a.asset_id)}
                    />
                  ))}
                {!data.installed.some((a) => matches(a.name, a.account_label, a.asset_id)) && (
                  <p className="text-muted-foreground text-sm">{t('empty')}</p>
                )}
              </div>

              <div className="space-y-3 border-t pt-4">
                <h2 className="text-base font-semibold">{t('sources')}</h2>
                <MethodSkillCenterSources grants={grants} records={records} />
              </div>
            </div>
          )}

          {tab === 'formal' && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
                <div className="flex flex-wrap gap-4 underline">
                  <CrossAppLink to="knowmart.knowbots">{t('browseMoreInMarket')}</CrossAppLink>
                  <CrossAppLink to="knowlab.studio">{t('lab')}</CrossAppLink>
                  <CrossAppLink to="knowmart.shop">{t('shop')}</CrossAppLink>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-expanded={showPlanningSearch}
                  onClick={() => setShowPlanningSearch(!showPlanningSearch)}
                >
                  {t('planning')}
                </Button>
              </div>
              {showPlanningSearch ? (
                <div className="rounded-xl border p-4">
                  <PlanningMethods />
                </div>
              ) : null}
              <p className="text-muted-foreground text-sm">{t('qualification')}</p>
              {methods?.map((m) => {
                const asset = data.installed.find((a) => a.asset_id === m.source_asset_id)
                const parentKey = `${m.reference.method_id}:${m.reference.version}`
                const variants = variantsForParent(m.reference)
                const activeVariant =
                  variants.find(
                    (v) =>
                      `${v.reference.method_id}:${v.reference.version}` ===
                      selectedVariantByParent[parentKey],
                  ) ?? variants[0]
                return (
                  <article
                    className={panel}
                    key={m.reference.method_id + ':' + m.reference.version}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-semibold">
                        {m.title} · v{m.reference.version}
                      </h3>
                      <div className="flex flex-wrap items-center gap-3 text-sm">
                        {m.method_kind === 'expert' ? (
                          <Link
                            className="font-medium underline"
                            href={
                              routes.home(locale) +
                              '?' +
                              new URLSearchParams({
                                mode: 'expert',
                                formalReference: JSON.stringify(m.reference),
                              })
                            }
                          >
                            {t('askVersion')}
                          </Link>
                        ) : activeVariant ? (
                          <Link
                            className="font-medium underline"
                            href={
                              routes.home(locale) +
                              '?' +
                              new URLSearchParams({
                                mode: 'expert',
                                formalReference: JSON.stringify(activeVariant.reference),
                              })
                            }
                          >
                            {t('askWithIntakeMode', {
                              mode:
                                activeVariant.variant?.label ??
                                t(
                                  activeVariant.variant?.variant_kind === 'direct'
                                    ? 'intakeModeDirect'
                                    : 'intakeModeSupply',
                                ),
                            })}
                          </Link>
                        ) : null}
                        <CrossAppLink
                          to="knowlab.methods"
                          values={{
                            method_id: m.reference.method_id,
                            version: String(m.reference.version),
                          }}
                          className="text-xs underline"
                        >
                          {t('reviseInKnowLab')}
                        </CrossAppLink>
                      </div>
                    </div>
                    {variants.length > 0 && (
                      <div className="bg-muted/40 space-y-2 rounded-lg border p-3 text-sm">
                        <div className="font-medium">{t('intakeModesTitle')}</div>
                        <div className="flex flex-wrap gap-2">
                          {variants.map((v) => {
                            const vKey = `${v.reference.method_id}:${v.reference.version}`
                            const selected = activeVariant
                              ? `${activeVariant.reference.method_id}:${activeVariant.reference.version}` ===
                                vKey
                              : false
                            return (
                              <Button
                                key={vKey}
                                type="button"
                                size="sm"
                                variant={selected ? 'default' : 'outline'}
                                aria-pressed={selected}
                                onClick={() =>
                                  setSelectedVariantByParent((prev) => ({
                                    ...prev,
                                    [parentKey]: vKey,
                                  }))
                                }
                              >
                                {v.variant?.label ||
                                  t(
                                    v.variant?.variant_kind === 'direct'
                                      ? 'intakeModeDirect'
                                      : 'intakeModeSupply',
                                  )}
                              </Button>
                            )
                          })}
                        </div>
                        {activeVariant && <FiveElementDrawer reference={activeVariant.reference} />}
                      </div>
                    )}
                    <p className="text-sm">
                      {t('methodKind.' + m.method_kind)} · {t('runnerRoute.' + m.runner_route)}
                    </p>
                    <p className="text-muted-foreground text-sm">
                      {t('declaredCallers', {
                        callers: m.allowed_callers.map((c) => t('caller.' + c)).join(' / '),
                      })}
                    </p>
                    {m.source_kind && (
                      <p className="text-sm">
                        {t('source')} · {asset?.name || m.source_kind} · {m.source_entry}{' '}
                        {m.source_revision !== null && t('revision', { n: m.source_revision })}
                      </p>
                    )}
                    {asset &&
                      (asset.status !== 'active' || asset.revision !== m.source_revision) && (
                        <p className="text-sm text-amber-800 dark:text-amber-200">
                          {t('sourceChanged')}
                        </p>
                      )}
                    <FiveElementDrawer reference={m.reference} />
                    {m.dependencies.length > 0 && (
                      <div className="text-sm">
                        <strong>{t('dependencies')}</strong>
                        <ul>
                          {m.dependencies.map((r) => (
                            <li className="break-all" key={r.method_id + r.version}>
                              {data.formal.find(
                                (f) =>
                                  f.reference.method_id === r.method_id &&
                                  f.reference.version === r.version &&
                                  f.reference.digest === r.digest,
                              )?.title || r.method_id}{' '}
                              · v{r.version}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    <details>
                      <summary className="text-muted-foreground cursor-pointer text-xs">
                        {t('identity')}
                      </summary>
                      <dl className="mt-2 space-y-1 font-mono text-xs break-all">
                        <dt>ID</dt>
                        <dd>{m.reference.method_id}</dd>
                        <dt>{t('digest')}</dt>
                        <dd>{m.reference.digest}</dd>
                        {m.source_digest && (
                          <>
                            <dt>{t('sourceDigest')}</dt>
                            <dd>{m.source_digest}</dd>
                          </>
                        )}
                      </dl>
                    </details>
                  </article>
                )
              })}
              {!methods?.length && <p>{t('empty')}</p>}
            </>
          )}

          {tab === 'installed' && (
            <div className="space-y-6">
              <details className="rounded-xl border p-4">
                <summary className="cursor-pointer text-sm font-medium">
                  {t('protocolDiagnostics')}
                </summary>
                <div className="mt-3 space-y-3">
                  {data.native.map((a) => (
                    <article className={panel} key={a.name}>
                      <h3 className="font-semibold">
                        {t.has('actions.' + a.name) ? t('actions.' + a.name) : a.name}
                      </h3>
                      {a.request && (
                        <p className="text-sm break-all">
                          {t(a.interaction === 'question' ? 'question' : 'approval')} ·{' '}
                          <code>{a.request}</code>
                        </p>
                      )}
                      {a.item_type && (
                        <p className="text-sm">
                          {t('observe')} · <code>{a.item_type}</code>
                        </p>
                      )}
                    </article>
                  ))}
                </div>
              </details>
            </div>
          )}
        </>
      )}
    </section>
  )
}
