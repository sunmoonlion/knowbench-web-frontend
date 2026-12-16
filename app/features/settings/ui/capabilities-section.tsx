'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { RequestFailure } from '@/components/common/request-failure'
import { GrantImpact } from '@/components/workbench/resource-grants'
import { useWorkbench } from '@/lib/workbench/context'
import { routes } from '@/lib/workbench/routes'
import * as api from '@/lib/workbench/capabilities'
import { methodSkillCenterKey } from '@/lib/workbench/method-skill-center'
import { SkillSourceInstaller, SkillDependencies, toolRequirements } from './skill-source-installer'
import { SkillConnections } from '@/components/workbench/skill-connections'

const input = 'mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm'
const card = 'rounded-xl border p-5 space-y-3'
const queryKey = ['capability-catalog']

function InstalledInstructions({ id }: { id: string }) {
  const t = useTranslations('capabilities')
  const [open, setOpen] = useState(false)
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer text-sm">{t('instructions')}</summary>
      {open ? <InstructionText id={id} /> : null}
    </details>
  )
}

function InstructionText({ id }: { id: string }) {
  const t = useTranslations('capabilities')
  const query = useQuery({
    queryKey: ['installed-skill-instructions', id],
    queryFn: () => api.installedInstructions(id),
    gcTime: 0,
  })
  if (query.isError)
    return <RequestFailure error={query.error} retry={() => void query.refetch()} />
  if (query.isPending) return <p>{t('loading')}</p>
  return <pre className="mt-2 max-h-72 overflow-auto text-sm whitespace-pre-wrap">{query.data}</pre>
}

export function CapabilitySettings({ kind }: { kind: 'connection' | 'skill' }) {
  const t = useTranslations('capabilities')
  const history = useTranslations('externalHistory')
  const { csrfToken, locale, user } = useWorkbench()
  const params = useSearchParams()
  const target = params.get('returnTo') ?? ''
  const returnTo =
    /^\/(zh-CN|en)\/workbench\/(chat\/[a-zA-Z0-9-]+|projects\/[a-zA-Z0-9-]+\/c\/[a-zA-Z0-9-]+)$/.test(
      target,
    )
      ? target
      : null
  const query = useQuery({ queryKey, queryFn: api.catalog })
  const client = useQueryClient()
  const [creating, setCreating] = useState(false)
  const [installSource, setInstallSource] = useState<'repository' | 'file'>('repository')
  const [renewing, setRenewing] = useState<string | null>(null)
  const [change, setChange] = useState<{
    asset: api.Asset
    action: 'disable' | 'disconnect' | 'remove'
    owner: string | undefined
  } | null>(null)
  const disconnecting = change?.owner === user?.actorId ? change?.asset : null
  const authorize = useMutation({
    mutationFn: (asset: api.Asset) =>
      api.authorizeConnection(
        asset.detail.oauth!.provider_id,
        asset.name,
        locale,
        csrfToken,
        returnTo,
        asset,
      ),
  })
  const action = useMutation({
    mutationFn: ({ asset, action }: { asset: api.Asset; action: string }) =>
      api.assetAction(asset.id, asset.revision, action, csrfToken),
    onSuccess: async () => {
      setChange(null)
      await Promise.all([
        ...['resource-grants', 'resource-history', 'resource-permissions', 'resource-return'].map(
          (name) => client.invalidateQueries({ queryKey: ['workbench', name, user?.actorId] }),
        ),
        client.invalidateQueries({ queryKey }),
        client.invalidateQueries({ queryKey: methodSkillCenterKey }),
      ])
      await client.invalidateQueries({ queryKey: ['capability-selection'] })
    },
  })
  if (query.isError)
    return <RequestFailure error={query.error} retry={() => void query.refetch()} />
  if (!query.data) return <p>{t('loading')}</p>
  const assets = query.data.assets.filter(
    (a) => a.kind === kind && a.detail.oauth?.protocol !== 'a2a',
  )
  const retired =
    kind === 'connection' && query.data.assets.some((a) => a.detail.oauth?.protocol === 'a2a')
  return (
    <div className="space-y-5">
      {kind === 'connection' && params.get('authorization') === 'incomplete' && (
        <p role="status">{t('authorizationIncomplete')}</p>
      )}
      {returnTo ? (
        <Link className="text-sm underline" href={returnTo}>
          {t('returnToConversation')}
        </Link>
      ) : null}
      <header className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">
            {t(kind === 'connection' ? 'connections' : 'skills')}
          </h2>
          <p className="text-muted-foreground mt-2 text-sm">
            {t(kind === 'connection' ? 'connectionsLead' : 'skillsLead')}
          </p>
        </div>
        <Button onClick={() => setCreating(!creating)}>
          {t(creating ? 'close' : kind === 'skill' ? 'installSkill' : 'add')}
        </Button>
      </header>
      {kind === 'connection' && !query.data.runtime_enabled ? (
        <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          {t('runtimeUnavailable')}
        </p>
      ) : null}
      {retired ? (
        <p className="text-sm">
          {history('retired')}{' '}
          <Link className="underline" href={routes.agents(locale) + '?tab=external'}>
            {history('title')}
          </Link>
        </p>
      ) : null}
      {creating ? (
        kind === 'connection' ? (
          <ConnectionForm
            returnTo={returnTo}
            services={query.data.services.filter((service) => service.protocol !== 'a2a')}
            done={() => setCreating(false)}
          />
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <Button
                variant={installSource === 'repository' ? 'default' : 'outline'}
                aria-pressed={installSource === 'repository'}
                onClick={() => setInstallSource('repository')}
              >
                {t('fromRepository')}
              </Button>
              <Button
                variant={installSource === 'file' ? 'default' : 'outline'}
                aria-pressed={installSource === 'file'}
                onClick={() => setInstallSource('file')}
              >
                {t('fromFile')}
              </Button>
            </div>
            {installSource === 'repository' ? (
              <SkillSourceInstaller
                assets={query.data.assets}
                scriptsEnabled={query.data.script_execution_enabled}
                done={() => setCreating(false)}
              />
            ) : (
              <SkillForm assets={query.data.assets} done={() => setCreating(false)} />
            )}
          </div>
        )
      ) : null}
      {authorize.isError ? (
        <RequestFailure
          error={authorize.error}
          retry={() => authorize.mutate(authorize.variables)}
        />
      ) : null}
      {action.isError ? (
        <RequestFailure error={action.error} retry={() => void query.refetch()} />
      ) : null}
      {!assets.length ? <p className={card}>{t('empty')}</p> : null}
      {assets.map((asset) => (
        <section id={`installation-${asset.id}`} key={asset.id} className={card}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-medium">{asset.name}</h3>
            <span className="bg-muted rounded-full px-2 py-1 text-xs">
              {kind === 'skill' && asset.status === 'disconnected'
                ? t('uninstalled')
                : t.has(`state.${asset.status}`)
                  ? t(`state.${asset.status}`)
                  : asset.status}
            </span>
          </div>
          <p className="text-muted-foreground text-sm break-all">
            {kind === 'connection'
              ? `${asset.detail.account_label} · ${asset.detail.url}`
              : `${asset.detail.version} · ${asset.detail.description}`}
          </p>
          <p className="text-muted-foreground text-xs">
            {t('revision', { revision: asset.revision })}
            {asset.detail.checked_at ? ` · ${t('checked')} ${asset.detail.checked_at}` : ''}
          </p>
          {asset.detail.source ? (
            <p className="text-muted-foreground text-xs break-all">
              {t('installedFrom')} {asset.detail.source.repository} · {asset.detail.source.path}
            </p>
          ) : null}
          {asset.detail.oauth ? (
            <p className="text-sm break-all">
              {t('verifiedIdentity', {
                account: asset.detail.oauth.account_id,
                scopes: asset.detail.oauth.scopes.join(', ') || '—',
              })}
            </p>
          ) : null}
          {asset.detail.revocation ? (
            <p className="text-sm">
              {t(
                asset.detail.revocation === 'provider_revoked'
                  ? 'revokedAtProvider'
                  : 'revokeAtProvider',
              )}
            </p>
          ) : null}
          {kind === 'skill' &&
          asset.detail.files?.some((file) => /\.(py|sh|js|mjs|cjs)$/.test(file.path)) ? (
            <p className="text-sm">
              {t(query.data.script_execution_enabled ? 'scriptsSupported' : 'scriptsNotSupported')}
            </p>
          ) : null}
          {kind === 'connection' ? (
            <details>
              <summary className="cursor-pointer text-sm">
                {t('toolsCount', { count: asset.detail.tools?.length ?? 0 })}
              </summary>
              <ul className="mt-3 space-y-3">
                {asset.detail.tools?.map((tool) => (
                  <li key={tool.name}>
                    <strong className="text-sm">{tool.name}</strong>
                    <p className="text-muted-foreground text-sm">{tool.description}</p>
                    <details>
                      <summary className="text-xs">{t('parameters')}</summary>
                      <pre className="max-h-48 overflow-auto text-xs whitespace-pre-wrap">
                        {JSON.stringify(tool.inputSchema, null, 2)}
                      </pre>
                    </details>
                  </li>
                ))}
              </ul>
            </details>
          ) : (
            <>
              <p className="text-sm">
                {t('dependenciesCount', {
                  count:
                    (asset.detail.dependencies?.length ?? 0) +
                    (asset.detail.tool_requirements?.length ?? 0),
                })}
              </p>
              <SkillConnections dependencies={asset.detail.dependency_status} />
              {asset.detail.files?.length ? (
                <details>
                  <summary className="cursor-pointer text-sm">
                    {t('packageFiles', { count: asset.detail.files.length })}
                  </summary>
                  <ul className="mt-2 max-h-48 overflow-auto text-xs break-all">
                    {asset.detail.files.map((file) => (
                      <li key={file.path}>
                        {file.path} · {file.size} B
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
              {asset.status !== 'disconnected' ? <InstalledInstructions id={asset.id} /> : null}
              <Link className="text-sm underline" href={routes.settings(locale, 'connections')}>
                {t('manageDependencies')}
              </Link>
            </>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={action.isPending || !['active', 'disabled'].includes(asset.status)}
              onClick={() =>
                asset.status === 'active'
                  ? setChange({ asset, action: 'disable', owner: user?.actorId })
                  : action.mutate({ asset, action: 'enable' })
              }
            >
              {t(asset.status === 'active' ? 'disable' : 'enable')}
            </Button>
            {kind === 'connection' ? (
              <Button
                size="sm"
                variant="outline"
                disabled={action.isPending || asset.status !== 'active'}
                onClick={() =>
                  action.mutate({
                    asset,
                    action: asset.default_selected ? 'default_off' : 'default_on',
                  })
                }
              >
                {t(asset.default_selected ? 'removeDefault' : 'makeDefault')}
              </Button>
            ) : null}
            {kind === 'skill' ? (
              <Button
                size="sm"
                variant="outline"
                disabled={action.isPending || asset.status === 'disconnected'}
                onClick={() =>
                  setChange({
                    asset,
                    action: 'remove',
                    owner: user?.actorId,
                  })
                }
              >
                {t('uninstall')}
              </Button>
            ) : null}
            {kind === 'connection' ? (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={action.isPending || asset.status !== 'active'}
                  onClick={() => action.mutate({ asset, action: 'refresh' })}
                >
                  {t('refreshTools')}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={action.isPending || asset.status === 'disconnected'}
                  onClick={() =>
                    setChange({
                      asset,
                      action: 'disconnect',
                      owner: user?.actorId,
                    })
                  }
                >
                  {t('disconnect')}
                </Button>
              </>
            ) : null}
          </div>
          {kind === 'connection' ? (
            <Button
              size="sm"
              variant="outline"
              disabled={
                authorize.isPending ||
                Boolean(asset.detail.oauth && asset.status === 'disconnected')
              }
              onClick={() =>
                asset.detail.oauth
                  ? authorize.mutate(asset)
                  : setRenewing(renewing === asset.id ? null : asset.id)
              }
            >
              {t(asset.detail.oauth ? 'reauthorizeAccount' : 'renew')}
            </Button>
          ) : null}
          {renewing === asset.id ? (
            <RenewForm asset={asset} done={() => setRenewing(null)} />
          ) : null}
          {change && disconnecting?.id === asset.id && disconnecting.revision === asset.revision ? (
            <div role="alert" className="rounded-lg border p-3">
              <p className="mb-3 text-sm">
                {change.action === 'disable'
                  ? asset.name
                  : t(kind === 'skill' ? 'uninstallWarning' : 'disconnectWarning')}
              </p>
              {user?.actorId && <GrantImpact owner={user.actorId} asset={asset.id} />}
              <Button
                disabled={action.isPending}
                onClick={() =>
                  action.mutate({
                    asset: disconnecting,
                    action: change.action,
                  })
                }
              >
                {t(
                  change.action === 'disable'
                    ? 'disable'
                    : kind === 'skill'
                      ? 'confirmUninstall'
                      : 'confirmDisconnect',
                )}
              </Button>{' '}
              <Button variant="outline" onClick={() => setChange(null)}>
                {t('cancel')}
              </Button>
            </div>
          ) : null}
        </section>
      ))}
      <p className="text-muted-foreground text-sm">{t('defaultHint')}</p>
    </div>
  )
}

function ConnectionForm({
  returnTo,
  services,
  done,
}: {
  returnTo: string | null
  services: api.ConnectionService[]
  done: () => void
}) {
  const t = useTranslations('capabilities'),
    { csrfToken, locale } = useWorkbench(),
    client = useQueryClient()
  const [name, setName] = useState(''),
    [account, setAccount] = useState(''),
    [url, setUrl] = useState(services[0]?.url ?? ''),
    [token, setToken] = useState('')
  const [requestId] = useState(() => crypto.randomUUID())
  const provider = services.find((service) => service.url === url)?.provider_id
  const save = useMutation({
    mutationFn: async () => {
      if (provider) return api.authorizeConnection(provider, name, locale, csrfToken, returnTo)
      await api.createConnection(
        { request_id: requestId, name, account_label: account, url, ...(token ? { token } : {}) },
        csrfToken,
      )
    },
    onSuccess: async () => {
      setToken('')
      await Promise.all([
        client.invalidateQueries({ queryKey }),
        client.invalidateQueries({ queryKey: methodSkillCenterKey }),
      ])
      done()
    },
  })
  return (
    <form
      className={card}
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate()
      }}
    >
      <h3 className="font-medium">{t('addConnection')}</h3>
      <label className="block text-sm">
        {t('name')}
        <input
          className={input}
          value={name}
          maxLength={100}
          required
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      {!provider && (
        <label className="block text-sm">
          {t('account')}
          <input
            className={input}
            value={account}
            maxLength={100}
            required
            onChange={(e) => setAccount(e.target.value)}
          />
        </label>
      )}
      <label className="block text-sm">
        {t('service')}
        <select
          className={input}
          value={url}
          required
          onChange={(e) => {
            setUrl(e.target.value)
            setAccount('')
            setToken('')
          }}
        >
          {services.map((s) => (
            <option key={s.url} value={s.url}>
              {s.url}
            </option>
          ))}
        </select>
      </label>
      {!services.length ? (
        <p role="status" className="text-sm">
          {t('noServices')}
        </p>
      ) : null}
      {!provider && (
        <label className="block text-sm">
          {t('token')}
          <input
            type="password"
            autoComplete="off"
            className={input}
            value={token}
            maxLength={4096}
            onChange={(e) => setToken(e.target.value)}
          />
        </label>
      )}
      <p className="text-muted-foreground text-sm">
        {t(provider ? 'oauthHint' : 'connectionHint')}
      </p>
      {save.isError ? <RequestFailure error={save.error} retry={() => save.mutate()} /> : null}
      <Button type="submit" disabled={save.isPending || !url}>
        {t(save.isPending ? 'checking' : 'connect')}
      </Button>
    </form>
  )
}

function SkillForm({ done, assets }: { done: () => void; assets: api.Asset[] }) {
  const t = useTranslations('capabilities'),
    { csrfToken } = useWorkbench(),
    client = useQueryClient()
  const [name, setName] = useState(''),
    [description, setDescription] = useState(''),
    [version, setVersion] = useState('1'),
    [content, setContent] = useState(''),
    [error, setError] = useState('')
  const [dependencies, setDependencies] = useState<string[]>([])
  const [archive, setArchive] = useState('')
  const [filename, setFilename] = useState('')
  const [reading, setReading] = useState(false)
  const [requestId] = useState(() => crypto.randomUUID())
  const submission = () => ({
    request_id: requestId,
    name,
    description,
    version,
    tool_requirements: toolRequirements(assets, dependencies),
    ...(archive ? { archive_base64: archive } : { content }),
  })
  const save = useMutation({
    mutationFn: (body: ReturnType<typeof submission>) =>
      'archive_base64' in body
        ? api.createSkillPackage(body, csrfToken)
        : api.createSkill(body, csrfToken),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey }),
        client.invalidateQueries({ queryKey: methodSkillCenterKey }),
      ])
      done()
    },
  })
  return (
    <form
      className={card}
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate(submission())
      }}
    >
      <h3 className="font-medium">{t('addSkill')}</h3>
      <label className="block text-sm">
        {t('skillName')}
        <input
          className={input}
          required
          pattern="[a-zA-Z0-9][a-zA-Z0-9_-]*"
          maxLength={64}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label className="block text-sm">
        {t('description')}
        <input
          className={input}
          required
          maxLength={1000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
      <label className="block text-sm">
        {t('version')}
        <input
          className={input}
          required
          maxLength={50}
          value={version}
          onChange={(e) => setVersion(e.target.value)}
        />
      </label>
      <label className="block text-sm">
        {t('importFile')}
        <input
          type="file"
          accept=".md,.zip,text/markdown,application/zip"
          disabled={reading || save.isPending}
          className={input}
          onChange={async (e) => {
            const file = e.target.files?.[0]
            if (!file) return
            setReading(true)
            try {
              const upload = await api.readSkillUpload(file)
              setContent(upload.content)
              setArchive(upload.archive)
              setFilename(file.name)
              setError('')
            } catch {
              setError(t('fileError'))
            } finally {
              setReading(false)
            }
          }}
        />
      </label>
      {archive ? (
        <p role="status" className="text-sm">
          {t('packageReady', { filename })}
        </p>
      ) : (
        <label className="block text-sm">
          {t('instructions')}
          <textarea
            className={input}
            rows={10}
            required
            value={content}
            maxLength={64000}
            disabled={reading || save.isPending}
            onChange={(e) => {
              setContent(e.target.value)
              setError('')
            }}
          />
        </label>
      )}
      <SkillDependencies
        assets={assets}
        value={dependencies}
        onChange={setDependencies}
        disabled={save.isPending}
      />
      <p className="text-muted-foreground text-sm">{t('skillHint')}</p>
      {error ? <p role="alert">{error}</p> : null}
      {save.isError ? (
        <RequestFailure error={save.error} retry={() => save.mutate(submission())} />
      ) : null}
      <Button
        type="submit"
        disabled={save.isPending || reading || (!archive && !content.trim()) || !!error}
      >
        {t(save.isPending ? 'saving' : 'import')}
      </Button>
    </form>
  )
}

function RenewForm({ asset, done }: { asset: api.Asset; done: () => void }) {
  const t = useTranslations('capabilities'),
    { csrfToken } = useWorkbench(),
    client = useQueryClient()
  const [token, setToken] = useState('')
  const save = useMutation({
    mutationFn: () => api.renewConnection(asset.id, asset.revision, token, csrfToken),
    onSuccess: async () => {
      setToken('')
      await Promise.all([
        client.invalidateQueries({ queryKey }),
        client.invalidateQueries({ queryKey: methodSkillCenterKey }),
      ])
      await client.invalidateQueries({ queryKey: ['capability-selection'] })
      done()
    },
  })
  return (
    <form
      className="space-y-3 rounded border p-3"
      onSubmit={(e) => {
        e.preventDefault()
        save.mutate()
      }}
    >
      <p>{t('renewHint')}</p>
      <label>
        {t('token')}
        <input
          type="password"
          autoComplete="off"
          maxLength={4096}
          className={input}
          value={token}
          onChange={(e) => setToken(e.target.value)}
        />
      </label>
      {save.isError ? <RequestFailure error={save.error} retry={() => save.mutate()} /> : null}
      <Button type="submit" disabled={save.isPending}>
        {t(save.isPending ? 'checking' : 'connect')}
      </Button>
    </form>
  )
}
