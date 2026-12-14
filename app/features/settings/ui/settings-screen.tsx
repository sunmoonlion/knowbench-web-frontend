'use client'

// 设置导航在桌面左列、窄屏上方；连接与技能和既有设置共用同一布局。
// 「模型」的路由名仍是 cloud；沙箱从「模型」挪到「电脑与沙箱」。
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useRef, useState } from 'react'

import { ServiceProblem } from '@/components/workbench/file-tree'
import { pinKey, reviewerKey, type ReviewerPin } from '@/lib/workbench/reviewer'
import { CapabilitySettings } from './capabilities-section'

import type { Prefs } from '@/contracts/workbench-settings'
import { useWorkbench } from '@/lib/workbench/context'
import { routes, SETTINGS_SECTIONS, type SettingsSection } from '@/lib/workbench/routes'
import { cn } from '@/lib/utils'

import {
  addCredential,
  fetchPrefs,
  listCredentials,
  revokeCredential,
  savePrefs,
} from '../api/client'
import { AgentSetup } from './agent-setup'
import { LinkStatus } from './link-status'
import { LocalAgentSettings } from './local-agent-settings'
import { MachinesScreen } from './machines-screen'
import { PreferencesSection } from './preferences-section'

const POLICIES: Prefs['approval_policy'][] = ['untrusted', 'on-request', 'never']
const input = 'bg-background mt-1 w-full rounded-lg border px-3 py-2 font-normal'
const primaryButton =
  'bg-primary text-primary-foreground rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-50'

export function SettingsScreen({ section }: { section: SettingsSection }) {
  const t = useTranslations('settings')
  const { csrfToken, locale } = useWorkbench()
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-6 lg:flex-row lg:gap-8 lg:px-6 lg:py-10">
        <nav aria-label={t('title')} className="w-full shrink-0 lg:w-44">
          <h1 className="px-2 text-2xl font-semibold tracking-tight">{t('title')}</h1>
          <ul className="mt-4 grid grid-cols-2 gap-1 lg:block lg:space-y-1">
            {SETTINGS_SECTIONS.map((each) => (
              <li key={each}>
                <Link
                  href={routes.settings(locale, each)}
                  aria-current={each === section ? 'page' : undefined}
                  className={cn(
                    'hover:bg-foreground/5 block rounded-md px-2 py-1.5 text-sm',
                    each === section && 'bg-foreground/[0.07] font-medium',
                  )}
                >
                  {t(`nav.${each}`)}
                  <span className="text-muted-foreground block text-xs font-normal">
                    {t(`navHint.${each}`)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="min-w-0 flex-1 space-y-6">
          {section === 'connections' ? <CapabilitySettings kind="connection" /> : null}
          {section === 'skills' ? <CapabilitySettings kind="skill" /> : null}
          {section === 'preferences' ? <PreferencesSection /> : null}
          {section === 'cloud' ? <CloudSection csrfToken={csrfToken} /> : null}
          {section === 'computer' ? <ComputerSection csrfToken={csrfToken} /> : null}
        </div>
      </div>
    </div>
  )
}

// ---------------- 模型 ----------------
function CloudSection({ csrfToken }: { csrfToken: string }) {
  const t = useTranslations('settings.cloud')
  const { locale } = useWorkbench()
  const prefs = useQuery({ queryKey: ['wb-prefs'], queryFn: () => fetchPrefs() })
  return (
    <>
      <header>
        <h2 className="text-xl font-semibold tracking-tight">{t('title')}</h2>
        <p className="text-muted-foreground mt-1 text-sm">{t('lead')}</p>
      </header>
      <KeysSection csrfToken={csrfToken} />
      {prefs.isError && <ServiceProblem error={prefs.error} />}
      {prefs.data ? (
        <ThreadSection
          key={`${prefs.data.model ?? ''}|${prefs.data.approval_policy}`}
          csrfToken={csrfToken}
          initial={prefs.data}
        />
      ) : null}
      <section className="flex items-center justify-between rounded-xl border p-5">
        <div>
          <h3 className="text-base font-semibold">{t('memory')}</h3>
          <p className="text-muted-foreground mt-1 text-sm">{t('memoryHint')}</p>
        </div>
        <Link href={routes.memory(locale)} className="rounded-lg border px-3 py-1.5 text-sm">
          {t('memoryOpen')}
        </Link>
      </section>
    </>
  )
}

function ThreadSection({ csrfToken, initial }: { csrfToken: string; initial: Prefs }) {
  const t = useTranslations('workbench.settings')
  const queryClient = useQueryClient()
  const duty = useTranslations('agentDispatch.role')
  const purpose = useTranslations('agentDispatch.purpose')
  const [policy, setPolicy] = useState<Prefs['approval_policy']>(initial.approval_policy)
  const [changes, setChanges] = useState<Record<string, ReviewerPin | null>>({})
  const save = useMutation({
    mutationFn: () =>
      savePrefs(
        {
          ...(policy !== initial.approval_policy ? { approval_policy: policy } : {}),
          role_bindings: changes,
        },
        csrfToken,
      ),
    onSuccess: (data) => {
      queryClient.setQueryData(['wb-prefs'], data)
      setChanges({})
      void queryClient.invalidateQueries({ queryKey: reviewerKey })
    },
  })
  return (
    <section className="rounded-xl border p-5" aria-labelledby="settings-thread">
      <h3 id="settings-thread" className="text-base font-semibold">
        {t('thread')}
      </h3>
      <p className="text-muted-foreground mt-1 text-sm">{t('threadHint')}</p>
      <form
        className="mt-4 space-y-3"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate()
        }}
      >
        <div className="flex items-center justify-between gap-3 text-sm">
          <span>{t('model')}</span>
          <strong className="break-all">{initial.model}</strong>
        </div>
        <details className="rounded-lg border px-3 py-2 text-sm">
          <summary className="cursor-pointer font-medium">{t('advanced')}</summary>
          <h4 className="mt-3 font-medium">{t('roleModels')}</h4>
          <p className="text-muted-foreground mt-1">{t('roleHint')}</p>
          <div className="mt-3 divide-y">
            {initial.role_models.map((binding) => {
              const role = binding.ai_role
              const options = initial.model_options.filter((o) =>
                role === 'reviewer' ? o.review : o.sandbox,
              )
              const current =
                role in changes
                  ? changes[role]
                  : binding.credential_id
                    ? {
                        credential_id: binding.credential_id,
                        provider: binding.provider,
                        model: binding.model,
                      }
                    : null
              const value = current ? pinKey(current) : ''
              const stale = current && !options.some((o) => pinKey(o) === value)
              return (
                <label
                  key={role}
                  className="grid min-w-0 items-center gap-2 py-2 md:grid-cols-[minmax(8rem,1fr)_minmax(0,2fr)]"
                >
                  <span>
                    <span>{duty(role)}</span>
                    <small className="text-muted-foreground block">{purpose(role)}</small>
                  </span>
                  <select
                    aria-label={duty(role)}
                    className={cn(input, 'max-w-full min-w-0')}
                    disabled={save.isPending}
                    value={value}
                    onChange={(e) => {
                      const opt = options.find((o) => pinKey(o) === e.target.value)
                      setChanges((prev) => ({
                        ...prev,
                        [role]: opt
                          ? {
                              credential_id: opt.credential_id,
                              provider: opt.provider,
                              model: opt.model,
                            }
                          : null,
                      }))
                      save.reset()
                    }}
                  >
                    <option value="">{t('followModel', { model: initial.model })}</option>
                    {stale && (
                      <option value={value} disabled>
                        {current.model} · {binding.connection_name} · {t('connectionUnavailable')}
                      </option>
                    )}
                    {options.map((o) => (
                      <option key={pinKey(o)} value={pinKey(o)}>
                        {o.model} · {o.connection_name}
                        {options.some(
                          (other) =>
                            other.model === o.model &&
                            other.connection_name === o.connection_name &&
                            other.credential_id !== o.credential_id,
                        )
                          ? ' · ' + o.credential_id.slice(-6)
                          : ''}
                      </option>
                    ))}
                  </select>
                </label>
              )
            })}
          </div>
        </details>
        <label className="block text-sm font-medium">
          {t('approvalPolicy')}
          <select
            className={input}
            value={policy}
            disabled={save.isPending}
            onChange={(e) => {
              setPolicy(e.target.value as Prefs['approval_policy'])
              save.reset()
            }}
          >
            {POLICIES.map((p) => (
              <option key={p} value={p}>
                {t(`policy.${p}` as 'policy.never')}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className={primaryButton} disabled={save.isPending}>
          {t('save')}
        </button>
        {save.isSuccess ? (
          <span className="text-muted-foreground ml-3 text-xs">{t('saved')}</span>
        ) : null}
      </form>
    </section>
  )
}

function KeysSection({ csrfToken }: { csrfToken: string }) {
  const t = useTranslations('workbench.settings')
  const s = useTranslations('settings')
  const queryClient = useQueryClient()
  const creds = useQuery({ queryKey: ['wb-credentials'], queryFn: () => listCredentials() })
  const [provider, setProvider] = useState('kimi')
  const [name, setName] = useState('')
  const [modelNames, setModelNames] = useState('kimi-k3')
  const models = [...new Set(modelNames.split(/[,，\s]+/).filter(Boolean))]
  const [apiKey, setApiKey] = useState('')
  const inputRevision = useRef(0)
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['wb-credentials'] }),
      queryClient.invalidateQueries({ queryKey: ['wb-prefs'] }),
      queryClient.invalidateQueries({ queryKey: reviewerKey }),
    ])
  const [baseUrl, setBaseUrl] = useState('')
  const add = useMutation({
    mutationFn: async (revision: number) => {
      await addCredential(
        {
          provider: provider.trim(),
          connection_name: name.trim() || undefined,
          model_names: models,
          api_key: apiKey,
          base_url: baseUrl.trim() || null,
        },
        csrfToken,
      )
      return revision
    },
    onSuccess: (revision) => {
      if (inputRevision.current === revision) setApiKey('')
      void refresh()
    },
  })
  const revoke = useMutation({
    mutationFn: (id: string) => revokeCredential(id, csrfToken),
    onSuccess: refresh,
  })

  return (
    <section className="rounded-xl border p-5" aria-labelledby="settings-keys">
      <h3 id="settings-keys" className="text-base font-semibold">
        {t('keys')}
      </h3>
      <p className="text-muted-foreground mt-1 text-sm">{t('keysHint')}</p>
      <form
        className="mt-4 space-y-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (apiKey.length >= 8 && models.length) add.mutate(inputRevision.current)
        }}
      >
        <label className="block text-sm font-medium">
          {t('connectionName')}
          <input
            className={input}
            maxLength={64}
            placeholder={t('connectionExample')}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="block text-sm font-medium">
          {t('provider')}
          <input className={input} value={provider} onChange={(e) => setProvider(e.target.value)} />
        </label>
        <label className="block text-sm font-medium">
          {t('modelNames')}
          <input
            className={input}
            required
            value={modelNames}
            onChange={(e) => setModelNames(e.target.value)}
          />
        </label>
        <label className="block text-sm font-medium">
          {t('apiKey')}
          <input
            className={input}
            type="password"
            autoComplete="off"
            value={apiKey}
            onChange={(e) => {
              inputRevision.current++
              setApiKey(e.target.value)
            }}
          />
        </label>
        <label className="block text-sm font-medium">
          {s('baseUrl')}
          <input
            className={input}
            type="url"
            inputMode="url"
            placeholder="https://"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
          />
          <span className="text-muted-foreground block text-xs font-normal">
            {s('baseUrlHint')}
          </span>
        </label>
        <button
          type="submit"
          className={primaryButton}
          disabled={add.isPending || apiKey.length < 8 || !models.length}
        >
          {t('submitKey')}
        </button>
        {add.error ? (
          <p role="alert" className="text-destructive text-xs">
            {t('error', { code: (add.error as Error).message })}
          </p>
        ) : null}
      </form>
      {creds.isError && <ServiceProblem error={creds.error} />}
      {revoke.isError && <ServiceProblem error={revoke.error} />}
      <ul className="mt-4 divide-y text-sm">
        {(creds.data ?? []).map((c) => (
          <li
            key={c.id}
            className="flex items-center justify-between py-2"
            data-credential-status={c.status}
          >
            <span className="min-w-0 truncate">
              {c.connection_name || c.provider} · {c.model_names?.join('、')} · ****{c.hint} ·{' '}
              {c.status === 'active' ? t('active') : t('revoked')}
              {c.base_url ? (
                <span className="text-muted-foreground font-mono text-xs"> · {c.base_url}</span>
              ) : null}
            </span>
            {c.status === 'active' ? (
              <button
                type="button"
                className="rounded-lg border px-3 py-1 text-xs"
                onClick={() => revoke.mutate(c.id)}
                disabled={revoke.isPending}
              >
                {t('revoke')}
              </button>
            ) : null}
          </li>
        ))}
        {creds.data && creds.data.length === 0 ? (
          <li className="text-muted-foreground py-2">{t('noKeys')}</li>
        ) : null}
      </ul>
    </section>
  )
}

// ---------------- 电脑与沙箱（页面标题：电脑、link、沙箱与令牌）----------------
function ComputerSection({ csrfToken }: { csrfToken: string }) {
  return (
    <>
      <MachinesScreen embedded />
      <LinkStatus />
      <AgentSetup csrfToken={csrfToken} />
      <LocalAgentSettings />
    </>
  )
}
