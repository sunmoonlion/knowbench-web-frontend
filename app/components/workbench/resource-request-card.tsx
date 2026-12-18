'use client'
import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { usePathname } from 'next/navigation'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { useWorkbench } from '@/lib/workbench/context'
import { routes } from '@/lib/workbench/routes'
import type {
  ResourceDecision,
  ResourceAction,
  ResourceChoice,
  ResourceGroup,
} from '@/lib/workbench/resource-permissions'
import {
  ResourceDelegationSelection,
  authorityReferenceKey,
  delegationSelectionValid,
} from './resource-delegation-selection'

type Props = {
  group: ResourceGroup
  shown?: number | null
  disabled: boolean
  submit: (d: ResourceDecision) => void
}
type Path = ResourceGroup['paths'][number]
const outputs = (items: Path[]) =>
  items
    .map((p) => (p.delivery.length ? p.title + ' · ' + p.delivery.join(', ') : p.title))
    .join(' / ')
const waiting = (p: Path) => p.actions.includes('refuse')
const values = (a: string[], k: string) => (a.includes(k) ? a.filter((x) => x !== k) : [...a, k])

export function ResourceRequestCard(props: Props) {
  const { group: g, shown } = props
  const { locale } = useWorkbench()
  const pathname = usePathname()
  const t = useTranslations('taskResources')
  const c = useTranslations('capabilities')
  const [seen, review] = useState(g)
  const [closed, close] = useState<string | null>(null)
  const changed = seen.revision !== g.revision
  const blocked = g.paths.filter(waiting)
  const unavailable = g.paths.some(
    (p) => p.status === 'unavailable' || (waiting(p) && !p.actions.includes('grant')),
  )
  const selectedStep = g.paths.some((p) => p.index + 1 === shown)
  const highlight = selectedStep ? ' border-primary' : ''
  const reveal = closed !== g.revision
  const name = (p: Path) => p.title + ' · ' + p.step_id
  return (
    <article
      className={'min-w-0 space-y-3 rounded-lg border p-3' + highlight}
      id={'resource-' + g.request_id}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-medium">{g.paths.map((p) => p.title).join(' / ')}</h4>
        <Button
          variant="outline"
          aria-expanded={reveal}
          onClick={() => close(reveal ? g.revision : null)}
        >
          {t(reveal ? 'later' : 'open')}
        </Button>
      </div>
      {reveal && (
        <>
          {changed && (
            <div role="alert" className="space-y-2 rounded border p-3">
              <p>{t('changed')}</p>
              <p>
                {t('before', {
                  steps: seen.paths.map(name).join(' / '),
                  destination: seen.requirements
                    .map((r) => r.data_transfer.destination)
                    .join(' / '),
                })}
              </p>
              <Button variant="outline" onClick={() => review(g)}>
                {t('review')}
              </Button>
            </div>
          )}
          {g.requirements.map((r) => (
            <div key={r.requirement_id} className="space-y-1">
              <p className="font-medium">
                {c('methodPermissionPurpose', { purpose: r.data_transfer.purpose })}
              </p>
              <p>
                {c('methodPermissionOperation', {
                  capability: r.capability_ref,
                  version: r.version,
                  operations: r.operations.join(', '),
                })}
              </p>
              {r.resources.map((item) => (
                <p key={item.resource_role}>
                  {c('methodPermissionResources', {
                    role: item.resource_role,
                    values: item.values.join(', '),
                  })}
                </p>
              ))}
              <p>
                {c('methodPermissionTransfer', {
                  destination: r.data_transfer.destination,
                  fields: r.data_transfer.argument_fields.join(', '),
                })}
              </p>
            </div>
          ))}
          {Object.entries(g.skills).map(([key, version]) => (
            <p key={key}>
              {c('skills')} · {key} · {version}
            </p>
          ))}
          {g.options.map((o) => (
            <p key={o.key}>
              {[o.account, o.name, 'r' + o.revision].filter(Boolean).join(' · ')}
              {o.available ? null : ' · ' + t('status.unavailable')}
            </p>
          ))}
          {g.paths.map((p) => (
            <div key={p.context} className="space-y-1 border-t pt-2">
              <p className="font-medium">
                {p.index + 1}. {p.title} · {t(p.completed ? 'finished' : 'status.' + p.status)}{' '}
                {p.current ? ' · ' + t('current') : ''}
              </p>
              {p.delivery.length > 0 && <p>{t('deliver', { items: p.delivery.join(' · ') })}</p>}
              {p.depends_on.length > 0 && (
                <p>{t('depends', { items: p.depends_on.join(' · ') })}</p>
              )}
              {p.selected &&
                g.options
                  .filter(
                    (o) => p.selected?.tools.includes(o.key) || p.selected?.skills.includes(o.key),
                  )
                  .map((o) => (
                    <p key={o.key}>
                      {t('bound', { name: o.account || o.name })}{' '}
                      {p.selected?.delegations[o.key]?.record_id}
                    </p>
                  ))}
              {p.expires_at && (
                <p>{t('until', { date: new Date(p.expires_at).toLocaleString(locale) })}</p>
              )}
              {Object.entries(p.calls).map(([state, count]) => (
                <p key={state}>
                  {t('calls', {
                    state: t.has('call.' + state) ? t('call.' + state) : state,
                    count,
                  })}
                </p>
              ))}
              {!!(p.calls.unknown || p.calls.pending_dispatch || p.calls.dispatching) && (
                <p>{t('inFlight')}</p>
              )}
            </div>
          ))}
          {blocked.length > 0 && (
            <p className="bg-muted rounded-md p-3">{t('impact', { items: outputs(blocked) })}</p>
          )}
          {g.paths.some((p) => p.status === 'refused') && <p>{t('shortfall')}</p>}
          {unavailable && <p>{t('unavailable')}</p>}
          {!g.fixed && g.paths.some((p) => p.actions.length || p.status === 'unavailable') && (
            <div className="flex flex-wrap gap-3">
              {(['connections', 'skills'] as const).map((tab) => (
                <Link
                  className="py-2 underline"
                  key={tab}
                  href={
                    routes.methods(locale) +
                    '?kind=' +
                    (tab === 'connections' ? 'mcp' : 'skill') +
                    '&returnTo=' +
                    encodeURIComponent(pathname)
                  }
                >
                  {c(tab)}
                </Link>
              ))}
            </div>
          )}
          {g.paths.some((p) => p.actions.length > 0) && !changed && (
            <Decision key={g.revision} {...props} />
          )}
          <details>
            <summary className="text-muted-foreground cursor-pointer py-1">{t('request')}</summary>
            <p className="text-xs">{g.request_id}</p>
          </details>
        </>
      )}
    </article>
  )
}

function Decision({ group: g, submit, disabled }: Props) {
  const t = useTranslations('taskResources')
  const { locale } = useWorkbench()
  const [intent, setIntent] = useState<{ action: ResourceAction; previous: string | null } | null>(
    null,
  )
  const [contexts, setContexts] = useState<string[]>([])
  const [choice, setChoice] = useState<ResourceChoice>(
    g.suggested ?? { tools: [], skills: [], delegations: {} },
  )
  const [until, setUntil] = useState('')
  const [invalid, setInvalid] = useState(false)
  const available = (action: ResourceAction, previous: string | null) =>
    g.paths.filter(
      (p) =>
        p.actions.includes(action) && (action !== 'reconsider' || p.last_decision === previous),
    )
  const action = intent?.action ?? 'grant'
  const previous = intent?.previous ?? null
  const eligible = available(action, previous)
  const paths = eligible.filter((p) => contexts.includes(p.context))
  const granting = action === 'grant' || action === 'reconsider'
  const options = (paths[0]?.delegation_options ?? []).filter((o) =>
    paths.every((p) =>
      p.delegation_options.some(
        (d) =>
          d.tool_key === o.tool_key &&
          authorityReferenceKey(d.authority) === authorityReferenceKey(o.authority),
      ),
    ),
  )
  const [max] = useState(g.deadline)
  const deadline = Math.min(
    Date.parse(max),
    ...paths.flatMap((p) =>
      p.delegation_options
        .filter(
          (o) =>
            choice.delegations[o.tool_key] &&
            authorityReferenceKey(o.authority) ===
              authorityReferenceKey(choice.delegations[o.tool_key]),
        )
        .map((o) => Date.parse(o.expires_at)),
    ),
  )
  const end = until ? Date.parse(until) : deadline
  const covered = g.options.filter(
    (o) => choice.tools.includes(o.key) || choice.skills.includes(o.key),
  )
  const enough =
    g.fixed ||
    (Object.keys(g.skills).length === choice.skills.length &&
      g.requirements.every((r) => covered.some((o) => o.requirement_id === r.requirement_id)) &&
      new Set(covered.filter((o) => o.kind === 'tool').map((o) => o.requirement_id)).size ===
        choice.tools.length)
  const remaining = g.paths.filter((p) => waiting(p) && !contexts.includes(p.context))
  const start = (action: ResourceAction, previous: string | null = null) => {
    setIntent({ action, previous })
    setContexts(available(action, previous).map((p) => p.context))
    setUntil('')
    setInvalid(false)
    setChoice(g.suggested ?? { tools: [], skills: [], delegations: {} })
  }
  const submitDecision = (now: number) => {
    if (!paths.length || disabled) return
    if (
      granting &&
      (!enough ||
        !delegationSelectionValid(options, choice.delegations, choice.tools) ||
        !Number.isFinite(end) ||
        end > Date.parse(g.deadline) ||
        end > deadline ||
        end <= now)
    ) {
      setInvalid(true)
      return
    }
    submit({
      action,
      previous,
      operation_id: crypto.randomUUID(),
      request_id: g.request_id,
      revision: g.revision,
      contexts: paths.map((p) => p.context),
      choice: granting && !g.fixed ? choice : null,
      expires_at: granting ? new Date(end).toISOString() : null,
    })
    setIntent(null)
  }
  const reopen = new Set(
    g.paths.filter((p) => p.actions.includes('reconsider')).map((p) => p.last_decision),
  )
  if (!intent)
    return (
      <div className="flex flex-wrap gap-2">
        {(['grant', 'refuse', 'withdraw'] as const).map(
          (a) =>
            available(a, null).length > 0 && (
              <Button
                disabled={disabled}
                key={a}
                variant={a === 'grant' ? 'default' : 'outline'}
                onClick={() => start(a)}
              >
                {t('action.' + a)}
              </Button>
            ),
        )}
        {[...reopen].map((id) => (
          <Button key={id} disabled={disabled} onClick={() => start('reconsider', id)}>
            {t('action.reconsider')} ·{' '}
            {available('reconsider', id)
              .map((p) => p.title)
              .join(' / ')}
          </Button>
        ))}
      </div>
    )
  return (
    <fieldset className="bg-muted/40 min-w-0 space-y-3 rounded-lg p-3" disabled={disabled}>
      <legend className="px-1 font-medium">{t('action.' + action)}</legend>
      <p>{t('explain.' + action)}</p>
      <p>{t('affected', { items: outputs(paths) || '—' })}</p>
      {remaining.length > 0 && <p>{t('remaining', { items: outputs(remaining) })}</p>}
      {previous && (
        <p>
          {t('previous')} {previous}
        </p>
      )}
      {granting && (
        <>
          {covered.map((o) => (
            <p key={o.key}>
              {[o.account, o.name].filter(Boolean).join(' · ')} ·{' '}
              {choice.delegations[o.key]?.record_id ?? t('direct')}
            </p>
          ))}
          <p>
            {t('until', {
              date: Number.isFinite(end) ? new Date(end).toLocaleString(locale) : '—',
            })}
          </p>
          {!enough && <p>{t('choose')}</p>}
        </>
      )}
      <details>
        <summary className="cursor-pointer py-2 font-medium">{t('advanced')}</summary>
        {eligible.map((p) => (
          <label key={p.context} className="flex items-start gap-2 py-3">
            <input
              type="checkbox"
              checked={contexts.includes(p.context)}
              onChange={() => setContexts(values(contexts, p.context))}
            />
            {p.title}
          </label>
        ))}
        {granting && (
          <>
            {g.options.map((o) => (
              <label key={o.key} className="flex items-start gap-2 py-3">
                <input
                  type="checkbox"
                  checked={covered.includes(o)}
                  disabled={!o.available}
                  onChange={() => {
                    const field = o.kind === 'tool' ? 'tools' : 'skills'
                    const delegations = { ...choice.delegations }
                    delete delegations[o.key]
                    setChoice({ ...choice, [field]: values(choice[field], o.key), delegations })
                  }}
                />
                {[o.account, o.name].filter(Boolean).join(' · ')}
              </label>
            ))}
            {(options.length > 0 || Object.keys(choice.delegations).length > 0) && (
              <ResourceDelegationSelection
                options={options}
                tools={choice.tools}
                availableTools={g.options.map((o) => ({ ...o, connection_name: o.account }))}
                selected={choice.delegations}
                disabled={disabled}
                onChange={(delegations) => setChoice({ ...choice, delegations })}
              />
            )}
            <label className="block py-2">
              {t('shorter', { date: new Date(deadline).toLocaleString(locale) })}
              <input
                className="bg-background mt-2 block min-h-11 w-full min-w-0 rounded border p-2"
                type="datetime-local"
                value={until}
                onChange={(e) => setUntil(e.target.value)}
              />
            </label>
          </>
        )}
      </details>
      {invalid && <p role="alert">{t('check')}</p>}
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={disabled || !paths.length || (granting && !enough)}
          onClick={() => submitDecision(Date.now())}
        >
          {t('confirm.' + action)}
        </Button>
        <Button variant="outline" onClick={() => setIntent(null)}>
          {t('back')}
        </Button>
      </div>
    </fieldset>
  )
}
