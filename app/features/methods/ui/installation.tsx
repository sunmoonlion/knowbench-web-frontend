'use client'

import {
  ConnectionResults,
  useConnectionOperation,
  type ConnectionOperation,
  type OpenAccount,
} from './connection-results'
import { ServiceDirectory } from './service-requests'
import { ConnectionRefresh } from './connection-refresh'
import { ConnectionOperations } from './connection-operations'
import { ConnectionDefaults } from './connection-defaults'
import { useCheckResult } from './maintenance'
import {
  matchQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { RequestFailure } from '@/components/common/request-failure'
import { ConnectionChanges } from '@/components/workbench/connection-changes'
import type { ChangeReceipt } from '@/lib/workbench/connection-changes'
import { GrantImpact } from '@/components/workbench/resource-grants'
import { useWorkbench } from '@/lib/workbench/context'
import { routes } from '@/lib/workbench/routes'
import * as api from '@/lib/workbench/capabilities'
import { methodSkillCenterKey } from '@/lib/workbench/method-skill-center'
import { SkillSourceInstaller, SkillDependencies, toolRequirements } from './skill-source-installer'
import { SkillConnections } from '@/components/workbench/skill-connections'

function installationKey(
  owner: string | undefined,
  kind: api.Asset['kind'],
  pin?: api.InstallationPin,
) {
  return [
    ...methodSkillCenterKey,
    owner,
    'form',
    kind,
    pin && { id: pin.id, revision: pin.revision },
  ]
}

// The action returns a new revision. A refetch of the closing form would
// request the obsolete revision while the resource list is being refreshed.
function refreshAfterChange(client: QueryClient, owner: string | undefined, asset: api.Asset) {
  const previous = installationKey(owner, asset.kind, asset)
  return client.invalidateQueries({
    queryKey: methodSkillCenterKey,
    predicate: (query) => !matchQuery({ queryKey: previous, exact: true }, query),
  })
}

const input = 'mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm'
const card = 'rounded-xl border p-5 space-y-3'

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
  const { user } = useWorkbench()
  const query = useQuery({
    queryKey: [...methodSkillCenterKey, user?.actorId, 'installed-skill-instructions', id],
    queryFn: () => api.installedInstructions(id),
    gcTime: 0,
  })
  if (query.isError)
    return <RequestFailure error={query.error} retry={() => void query.refetch()} />
  if (query.isPending) return <p>{t('loading')}</p>
  return <pre className="mt-2 max-h-72 overflow-auto text-sm whitespace-pre-wrap">{query.data}</pre>
}

export function Installation({
  connected,
  kind,
  pin,
  done,
  refreshed,
  connectionChanged,
  handoff,
}: {
  connected?: OpenAccount
  connectionChanged?: (result: ChangeReceipt) => void
  refreshed?: (receipt: api.RefreshReceipt) => void
  kind: 'connection' | 'skill'
  pin?: api.InstallationPin
  done: () => void
  handoff: string | null
}) {
  const t = useTranslations('capabilities')
  const unavailable = useTranslations('mcpRequests')
  const { csrfToken, locale, user } = useWorkbench()
  const query = useQuery({
    enabled: kind === 'skill' || Boolean(pin),
    queryKey: installationKey(user?.actorId, kind, pin),
    queryFn: () => api.openInstallation(kind, pin),
    retry: false,
    gcTime: 0,
  })
  const client = useQueryClient()
  const [installSource, setInstallSource] = useState<'repository' | 'file'>('repository')
  const op = useConnectionOperation(handoff)
  const go: OpenAccount = (id) => (connected && !handoff ? connected(id) : done())
  const [renewing, setRenewing] = useState<string | null>(null)
  const [change, setChange] = useState<{
    asset: api.Asset
    action: 'disable' | 'remove'
    owner: string | undefined
  } | null>(null)
  const disconnecting = change?.owner === user?.actorId ? change?.asset : null
  const checkResult = useCheckResult(handoff)
  const authorize = useMutation({
    onError: checkResult,
    mutationFn: (asset: api.Asset) =>
      op.run((operation) =>
        api.authorizeConnection(
          operation,
          query.data!.authorization!.basis_digest,
          {
            service_id: asset.detail.service_id!,
            service_revision: asset.detail.service_revision!,
          },
          asset.name,
          locale,
          csrfToken,
          handoff,
          asset,
        ),
      ),
  })
  async function afterChange(asset: api.Asset) {
    setChange(null)
    done()
    await Promise.all([
      ...['resource-grants', 'resource-history', 'resource-permissions', 'resource-return'].map(
        (name) => client.invalidateQueries({ queryKey: ['workbench', name, user?.actorId] }),
      ),
      refreshAfterChange(client, user?.actorId, asset),
    ])
    await client.invalidateQueries({ queryKey: ['capability-selection'] })
  }
  const action = useMutation({
    mutationFn: ({ asset, action }: { asset: api.Asset; action: api.SkillAction }) =>
      api.skillAction(asset.id, asset.revision, action, csrfToken),
    onSuccess: (_, { asset }) => afterChange(asset),
  })
  if (kind === 'connection' && !pin)
    return (
      <div className="min-w-0 [overflow-wrap:anywhere]">
        <ConnectionResults op={op} open={connected} />
        <ServiceDirectory
          key={user?.actorId}
          form={(service) => (
            <ConnectionForm handoff={handoff} service={service} done={done} op={op} go={go} />
          )}
        />
      </div>
    )
  if (query.isError)
    return <RequestFailure error={query.error} retry={() => void query.refetch()} />
  if (!query.data) return <p>{t('loading')}</p>
  const asset = query.data.asset
  return (
    <div className="min-w-0 space-y-4 [overflow-wrap:anywhere]">
      {kind === 'connection' && !query.data.runtime_enabled ? (
        <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          {t('runtimeUnavailable')}
        </p>
      ) : null}
      {!pin ? (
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
              handoff={handoff}
              options={query.data.requirements}
              scriptsEnabled={query.data.script_execution_enabled}
              done={done}
            />
          ) : (
            <SkillForm handoff={handoff} options={query.data.requirements} done={done} />
          )}
        </div>
      ) : null}
      {authorize.isError ? (
        <RequestFailure
          error={authorize.error}
          retry={handoff ? checkResult : () => void query.refetch()}
        />
      ) : null}
      {action.isError ? (
        <RequestFailure error={action.error} retry={() => void query.refetch()} />
      ) : null}
      {asset && (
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
          {kind === 'connection' && <ConnectionResults op={op} open={connected} />}
          {asset.detail.auth === 'bearer' && asset.status !== 'disconnected' && (
            <p className="text-muted-foreground text-sm break-all">
              {t(asset.detail.bearer_verified ? 'verifiedBearer' : 'unverifiedBearer')}
            </p>
          )}
          {asset.detail.oauth ? (
            <p className="text-sm break-all">
              {t('verifiedIdentity', {
                account: asset.detail.oauth.account_id,
                scopes: asset.detail.oauth.scopes.join(', ') || '—',
              })}
            </p>
          ) : null}
          {kind === 'connection' &&
            asset.status === 'disconnected' &&
            !query.data.connection_change && (
              <div className="bg-muted space-y-2 rounded-lg p-3 text-sm" role="status">
                <p>{t('localRemoved')}</p>
                {asset.detail.auth === 'oauth' && (
                  <p>
                    {t(
                      asset.detail.revocation === 'provider_revoked'
                        ? 'revokedAtProvider'
                        : 'revokeAtProvider',
                    )}
                  </p>
                )}
                {asset.detail.auth === 'bearer' && <p>{t('revokeBearer')}</p>}
                <p>{t('newIdentity')}</p>
              </div>
            )}
          {kind === 'skill' &&
          asset.detail.files?.some((file) => /\.(py|sh|js|mjs|cjs)$/.test(file.path)) ? (
            <p className="text-sm">
              {t(query.data.script_execution_enabled ? 'scriptsSupported' : 'scriptsNotSupported')}
            </p>
          ) : null}
          {kind === 'connection' ? (
            <>
              <ConnectionDefaults
                active={asset.status === 'active'}
                id={asset.id}
                revision={asset.revision}
                key={asset.id}
              />
              <ConnectionRefresh
                key={user?.actorId + '-' + asset.id}
                asset={asset}
                latest={query.data.refresh}
                affected={query.data.affected_sessions}
                finished={async (receipt) => {
                  refreshed?.(receipt)
                  done()
                  await Promise.all([
                    refreshAfterChange(client, user?.actorId, asset),
                    client.invalidateQueries({ queryKey: ['capability-selection'] }),
                  ])
                }}
              />
              <ConnectionOperations
                asset={asset}
                evidence={query.data.operation_evidence}
                added={query.data.refresh?.changes
                  .filter((c) => c.kind === 'added')
                  .map((c) => c.name)}
              />
            </>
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
              <Link className="text-sm underline" href={routes.methods(locale) + '?kind=mcp'}>
                {t('manageDependencies')}
              </Link>
            </>
          )}
          {asset.detail.service_unavailable && <p role="status">{unavailable('unavailable')}</p>}
          {kind === 'connection' ? (
            <ConnectionChanges
              key={user?.actorId + '-' + asset.id}
              account={asset}
              unavailable={asset.detail.service_unavailable}
              latest={query.data.connection_change}
              finished={async (receipt) => {
                connectionChanged?.(receipt)
                await afterChange(asset)
              }}
            />
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={
                  action.isPending ||
                  asset.detail.service_unavailable ||
                  !['active', 'disabled'].includes(asset.status)
                }
                onClick={() =>
                  asset.status === 'active'
                    ? setChange({ asset, action: 'disable', owner: user?.actorId })
                    : action.mutate({ asset, action: 'enable' })
                }
              >
                {t(asset.status === 'active' ? 'disable' : 'enable')}
              </Button>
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
            </div>
          )}
          {asset.detail.oauth &&
            query.data.authorization &&
            asset.status !== 'disconnected' &&
            asset.status !== 'disabled' && <Terms terms={query.data.authorization} />}
          {kind === 'connection' &&
          ((asset.detail.oauth && query.data.authorization) || asset.detail.bearer_verified) &&
          asset.status !== 'disconnected' &&
          asset.status !== 'disabled' ? (
            <Button
              size="sm"
              variant="outline"
              disabled={
                authorize.isPending ||
                op.busy ||
                !!op.waiting ||
                Boolean(
                  asset.detail.service_unavailable ||
                  !asset.detail.service_id ||
                  !asset.detail.service_revision,
                )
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
          {renewing === asset.id &&
          asset.detail.bearer_verified &&
          asset.status !== 'disabled' &&
          asset.status !== 'disconnected' &&
          !asset.detail.service_unavailable ? (
            <RenewForm handoff={handoff} asset={asset} op={op} go={go} />
          ) : null}
          {change && disconnecting?.id === asset.id && disconnecting.revision === asset.revision ? (
            <div role="alert" className="rounded-lg border p-3">
              <p className="mb-3 text-sm">
                {change.action === 'disable' ? asset.name : t('uninstallWarning')}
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
                {t(change.action === 'disable' ? 'disable' : 'confirmUninstall')}
              </Button>{' '}
              <Button variant="outline" onClick={() => setChange(null)}>
                {t('cancel')}
              </Button>
            </div>
          ) : null}
        </section>
      )}
    </div>
  )
}

function ConnectionForm({
  op,
  go,
  handoff,
  service,
  done,
}: {
  handoff: string | null
  service: api.ConnectionService
  op: ConnectionOperation
  go: OpenAccount
  done: () => void
}) {
  const t = useTranslations('capabilities'),
    { csrfToken, locale } = useWorkbench(),
    client = useQueryClient()
  const [name, setName] = useState(''),
    [account, setAccount] = useState(''),
    [token, setToken] = useState('')
  const cloud = service.execution === 'cloud_browser'
  const provider = service.authentication.includes('oauth')
  const [auth, setAuth] = useState<'none' | 'bearer'>(
    service.authentication.includes('none') ? 'none' : 'bearer',
  )
  const verify = auth === 'bearer' && service.verifies_bearer
  const binding = { service_id: service.service_id, service_revision: service.revision }
  const checkResult = useCheckResult(handoff)
  const save = useMutation({
    onError: () => {
      setToken('')
      checkResult()
    },
    mutationFn: async () => {
      if (provider)
        return op.run((id) =>
          api.authorizeConnection(
            id,
            service.authorization!.basis_digest,
            binding,
            name,
            locale,
            csrfToken,
            handoff,
          ),
        )
      return op.run((operation_id) =>
        api.createConnection(
          {
            operation_id,
            name,
            ...(!verify && !cloud ? { account_label: account.trim() } : {}),
            ...binding,
            auth,
            ...(auth === 'bearer' ? { token } : {}),
          },
          csrfToken,
          handoff,
        ),
      )
    },
    onSuccess: async (result) => {
      setToken('')
      await client.invalidateQueries({ queryKey: methodSkillCenterKey })
      if (result) go(result.id)
      else done()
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
      {!provider && service.authentication.length > 1 && (
        <fieldset className="space-y-1" disabled={save.isPending}>
          <legend className="text-sm">{t('chooseAuth')}</legend>
          <div className="flex flex-wrap gap-x-5">
            {(['none', 'bearer'] as const).map((item) => (
              <label key={item} className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="connection-auth"
                  value={item}
                  checked={item === auth}
                  onChange={() => {
                    setAuth(item)
                    setToken('')
                  }}
                />
                {t(item === 'none' ? 'authNone' : 'authToken')}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {!provider && !verify && !cloud && (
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
      {!provider && auth === 'bearer' && (
        <label className="block text-sm">
          {t('token')}
          <input
            type="password"
            autoComplete="off"
            className={input}
            required
            value={token}
            maxLength={4096}
            onChange={(e) => setToken(e.target.value)}
          />
        </label>
      )}
      {provider && service.authorization && <Terms terms={service.authorization} />}
      <p className="text-muted-foreground text-sm">
        {t(
          provider
            ? 'oauthHint'
            : auth === 'none'
              ? cloud
                ? 'browserHint'
                : 'anonymousHint'
              : verify
                ? 'verifyHint'
                : 'connectionHint',
        )}
      </p>
      {save.isError && !op.waiting ? (
        <RequestFailure
          error={save.error}
          retry={
            handoff
              ? checkResult
              : () => void client.invalidateQueries({ queryKey: methodSkillCenterKey })
          }
        />
      ) : null}
      <Button
        type="submit"
        disabled={save.isPending || op.busy || !!op.waiting || (provider && !service.authorization)}
      >
        {t(save.isPending ? 'checking' : provider ? 'authorizeNow' : 'connect')}
      </Button>
    </form>
  )
}

function SkillForm({
  done,
  options,
  handoff,
}: {
  handoff: string | null
  done: () => void
  options: api.DependencyOption[]
}) {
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
    tool_requirements: toolRequirements(options, dependencies),
    ...(archive ? { archive_base64: archive } : { content }),
  })
  const checkResult = useCheckResult(handoff)
  const save = useMutation({
    onError: checkResult,
    mutationFn: (body: ReturnType<typeof submission>) =>
      'archive_base64' in body
        ? api.createSkillPackage(body, csrfToken, handoff)
        : api.createSkill(body, csrfToken, handoff),
    onSuccess: async () => {
      await Promise.all([client.invalidateQueries({ queryKey: methodSkillCenterKey })])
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
        options={options}
        value={dependencies}
        onChange={setDependencies}
        disabled={save.isPending}
      />
      <p className="text-muted-foreground text-sm">{t('skillHint')}</p>
      {error ? <p role="alert">{error}</p> : null}
      {save.isError ? (
        <RequestFailure
          error={save.error}
          retry={
            handoff
              ? checkResult
              : () => void client.invalidateQueries({ queryKey: methodSkillCenterKey })
          }
        />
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

function RenewForm({
  asset,
  op,
  go,
  handoff,
}: {
  handoff: string | null
  asset: api.Asset
  op: ConnectionOperation
  go: OpenAccount
}) {
  const t = useTranslations('capabilities'),
    { csrfToken, user } = useWorkbench(),
    client = useQueryClient()
  const [token, setToken] = useState('')
  const checkResult = useCheckResult(handoff)
  const save = useMutation({
    onError: () => {
      setToken('')
      checkResult()
    },
    mutationFn: () =>
      op.run((operation) =>
        api.renewConnection(operation, asset.id, asset.revision, token, csrfToken, handoff),
      ),
    onSuccess: async () => {
      setToken('')
      go(asset.id)
      await refreshAfterChange(client, user?.actorId, asset)
      await client.invalidateQueries({ queryKey: ['capability-selection'] })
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
          required
          className={input}
          value={token}
          onChange={(e) => setToken(e.target.value)}
        />
      </label>
      {save.isError && !op.waiting ? (
        <RequestFailure
          error={save.error}
          retry={
            handoff
              ? checkResult
              : () => void client.invalidateQueries({ queryKey: methodSkillCenterKey })
          }
        />
      ) : null}
      <Button type="submit" disabled={save.isPending || op.busy || !!op.waiting}>
        {t(save.isPending ? 'checking' : 'connect')}
      </Button>
    </form>
  )
}

function Terms({ terms }: { terms: api.AuthorizationTerms }) {
  const t = useTranslations('connectionResults')
  const extra = terms.scopes.filter((scope) => !terms.required.includes(scope))
  return (
    <div className="space-y-2 rounded-md border p-3 text-sm [overflow-wrap:anywhere]">
      <p>{t('provider', { id: terms.provider_id })}</p>
      <p>{t('requested', { scopes: terms.scopes.join(', ') })}</p>
      <p>{t('required', { scopes: terms.required.join(', ') || t('emptyScopes') })}</p>
      {extra.length > 0 && <p>{t('inseparable', { scopes: extra.join(', ') })}</p>}
    </div>
  )
}
