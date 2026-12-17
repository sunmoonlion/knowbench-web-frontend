'use client'

// 设置导航在桌面左列、窄屏上方；连接与技能和既有设置共用同一布局。
// 「模型」的路由名仍是 cloud；沙箱从「模型」挪到「电脑与沙箱」。
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useState, useRef } from 'react'
import { z } from 'zod'
import { useSearchParams } from 'next/navigation'
import { WorkbenchError } from '@/lib/workbench/http'

import { ServiceProblem } from '@/components/workbench/file-tree'
import { CapabilitySettings } from './capabilities-section'

import type { Prefs, ModelPin } from '@/contracts/workbench-settings'
import { settingsFrom, taskDestination } from '@/lib/workbench/settings-return'
import { useWorkbench } from '@/lib/workbench/context'
import { routes, SETTINGS_SECTIONS, type SettingsSection } from '@/lib/workbench/routes'
import { cn } from '@/lib/utils'

import { fetchPrefs, savePrefs, readPreferenceReceipt } from '../api/client'
import { ModelConnections } from './model-connections'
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
  const returnParams = useSearchParams().getAll('returnTo')
  const back = taskDestination(locale, returnParams.length === 1 ? returnParams[0] : null)
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-6 lg:flex-row lg:gap-8 lg:px-6 lg:py-10">
        <nav aria-label={t('title')} className="w-full shrink-0 lg:w-44">
          <h1 className="px-2 text-2xl font-semibold tracking-tight">{t('title')}</h1>
          {back && (
            <a className="mt-2 block rounded-lg border px-3 py-2 text-sm" href={back}>
              {t('backToTask')}
            </a>
          )}
          <ul className="mt-4 grid grid-cols-2 gap-1 lg:block lg:space-y-1">
            {SETTINGS_SECTIONS.map((each) => (
              <li key={each}>
                <Link
                  href={settingsFrom(locale, back, each)}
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
      <ModelConnections csrfToken={csrfToken} />
      {prefs.isError && <ServiceProblem error={prefs.error} />}
      {prefs.data ? <ThreadSection csrfToken={csrfToken} initial={prefs.data} /> : null}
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

type Role = Prefs['role_models'][number]['ai_role']
type Draft = {
  basis: string
  revision: number
  policy: Prefs['approval_policy']
  changes: Partial<Record<Role, ModelPin | null>>
}

const pinKey = (p: ModelPin) => JSON.stringify([p.credential_id, p.provider, p.model])

function receiptAddress(operation?: string) {
  const url = new URL(location.href)
  if (operation) url.searchParams.set('prefs_op', operation)
  else url.searchParams.delete('prefs_op')
  window.history.replaceState(null, '', url)
}

function ThreadSection({ csrfToken, initial }: { csrfToken: string; initial: Prefs }) {
  const t = useTranslations('workbench.settings')
  const queryClient = useQueryClient()
  const duty = useTranslations('agentDispatch.role')
  const purpose = useTranslations('agentDispatch.purpose')
  const params = useSearchParams()
  const [receiptId, setReceiptId] = useState(() => z.uuid().safeParse(params.get('prefs_op')).data)
  const [draft, setDraft] = useState<Draft>()
  const sending = useRef(false)
  const edit = draft ?? {
    basis: initial.basis,
    revision: initial.revision,
    policy: initial.approval_policy,
    changes: {},
  }
  const { changes, policy } = edit
  const rows = initial.role_models.map((binding) => {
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
    const option = options.find((o) => pinKey(o) === value)
    return { binding, role, options, current, value, option, stale: !!current && !option }
  })
  const ordinary = rows.filter((row) => row.role !== 'reviewer' && row.current)
  const conflict = new Set(ordinary.map((r) => r.current?.credential_id)).size > 1
  const invalid = rows.filter((row) => row.stale)
  const changed = edit.basis !== initial.basis
  const receipt = useQuery({
    queryKey: ['wb-pref-receipt', receiptId],
    queryFn: () => readPreferenceReceipt(receiptId!),
    enabled: !!receiptId && !draft,
    retry: false,
    refetchOnWindowFocus: false,
  })
  const confirmed = receiptId && receipt.data?.operation === receiptId ? receipt.data : null
  const pending = !!receiptId && !confirmed
  const save = useMutation({
    retry: false,
    mutationFn: async (operation: string) => {
      const result = await savePrefs(
        {
          operation,
          revision: edit.revision,
          basis: edit.basis,
          ...(policy !== initial.approval_policy ? { approval_policy: policy } : {}),
          role_bindings: changes,
        },
        csrfToken,
      )
      if (result.receipt.operation !== operation) throw new Error('contract_invalid')
      return result
    },
    onSuccess: ({ preferences, receipt }) => {
      queryClient.setQueryData(['wb-prefs'], preferences)
      queryClient.setQueryData(['wb-pref-receipt', receipt.operation], receipt)
      setReceiptId(receipt.operation)
      setDraft(undefined)
    },
    onError: (error, operation) => {
      if (error instanceof WorkbenchError && [400, 403, 409, 422].includes(error.status ?? 0)) {
        receiptAddress()
        void queryClient.invalidateQueries({ queryKey: ['wb-prefs'] })
      } else setReceiptId(operation)
    },
    onSettled: () => {
      sending.current = false
    },
  })
  const busy = save.isPending || pending
  const blocked = busy || !draft || changed || conflict || invalid.length > 0
  function update(next?: Draft) {
    setDraft(next)
    setReceiptId(undefined)
    receiptAddress()
    save.reset()
  }
  async function checkReceipt() {
    const result = await receipt.refetch()
    if (result.data && result.data.operation === receiptId) {
      setDraft(undefined)
      save.reset()
      await queryClient.invalidateQueries({ queryKey: ['wb-prefs'] })
    }
  }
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
          if (blocked || sending.current) return
          sending.current = true
          const operation = crypto.randomUUID()
          receiptAddress(operation)
          save.mutate(operation)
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
            {rows.map(({ role, binding, current, options, value, stale }) => {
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
                    disabled={busy}
                    value={value}
                    onChange={(e) => {
                      const opt = options.find((o) => pinKey(o) === e.target.value)
                      update({
                        ...edit,
                        changes: {
                          ...changes,
                          [role]: opt
                            ? {
                                credential_id: opt.credential_id,
                                provider: opt.provider,
                                model: opt.model,
                              }
                            : null,
                        },
                      })
                    }}
                  >
                    <option value="">{t('followModel', { model: initial.model })}</option>
                    {stale && current && (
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
            disabled={busy}
            onChange={(e) => {
              update({ ...edit, policy: e.target.value as Prefs['approval_policy'] })
            }}
          >
            {POLICIES.map((p) => (
              <option key={p} value={p}>
                {t(`policy.${p}` as 'policy.never')}
              </option>
            ))}
          </select>
        </label>
        <p className="text-muted-foreground text-sm">{t('policyBoundary')}</p>
        {conflict && (
          <p role="alert" className="text-destructive text-sm [overflow-wrap:anywhere]">
            {t('roleConflict', {
              list: ordinary
                .map(
                  (r) =>
                    duty(r.role) +
                    ' · ' +
                    (r.option?.connection_name || r.binding.connection_name) +
                    ' (' +
                    r.current?.credential_id.slice(-6) +
                    ')',
                )
                .join(' / '),
            })}
          </p>
        )}
        {invalid.length > 0 && (
          <p role="alert" className="text-destructive text-sm">
            {invalid.map((r) => duty(r.role)).join(', ')} · {t('connectionUnavailable')}
          </p>
        )}
        {(changed || (!pending && save.isError)) && (
          <div role="alert" className="text-sm">
            {t('roleRefresh')}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={primaryButton} disabled={blocked}>
            {t('save')}
          </button>
          {draft && !busy && (
            <button
              type="button"
              className="rounded-lg border px-3 py-2"
              onClick={() => {
                update()
                void queryClient.invalidateQueries({ queryKey: ['wb-prefs'] })
              }}
            >
              {t('roleDiscard')}
            </button>
          )}
        </div>
        {confirmed && (
          <p
            role="status"
            className="text-muted-foreground text-sm [overflow-wrap:anywhere]"
            data-preference-operation={confirmed.operation}
          >
            {t('saved')} ·{' '}
            {t('roleReceipt', { revision: confirmed.revision, operation: confirmed.operation })}
          </p>
        )}
        {pending && (
          <div className="text-sm [overflow-wrap:anywhere]">
            <p role="status">
              {t('rolePending')} {receiptId}
            </p>
            <button
              type="button"
              disabled={receipt.isFetching}
              className="rounded-lg border px-3 py-2"
              onClick={() => void checkReceipt()}
            >
              {t('roleLookup')}
            </button>
          </div>
        )}
      </form>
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
