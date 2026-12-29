'use client'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import type { GrantFilters, GrantLink } from '@/lib/workbench/resource-grants'
import { useState } from 'react'
import { RequestFailure } from '@/components/common/request-failure'
import { Button } from '@/components/ui/button'
import { ConnectorTerms, ProviderFee } from '@/components/workbench/connector-terms'
import { ReadApprovalControl } from '@/components/workbench/read-approval-control'
import { useWorkbench } from '@/lib/workbench/context'
import { temporaryReadFailure, readReceipt } from '@/lib/workbench/read-receipt'
import { WorkbenchError } from '@/lib/workbench/http'
import { AccountLink, BillingLinks } from './billing-links'
import { ResourceLink } from './resource-link'
import { TrialHistory } from '@/components/program-editor/shared/program-trial-receipt'
import { routes } from '@/lib/workbench/routes'
import {
  resources,
  scenes,
  statuses,
  modes,
  visibility,
  usagePage,
  usageKey,
  usageDetail,
  changeVisibility,
  type UsageFilters,
  type UsageRecord,
  type UsageDetail,
} from '@/lib/workbench/resource-history'

const input = 'block w-full min-w-0 rounded-md border bg-background px-3 py-2 text-base'
const action = 'min-h-10 whitespace-normal text-sm underline underline-offset-4'
const options = { scene: scenes, mode: modes, status: statuses, visibility }
const textFields = {
  account: 128,
  version: 80,
  purpose: 160,
  method_id: 36,
  step: 256,
  task_id: 36,
  approval_id: 36,
  decision_id: 36,
}
const uuidPattern = '[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}'

type Scope = { pinned?: boolean; owner: string; filters: UsageFilters; grants?: GrantLink }
export function ResourceHistory({
  onClear,
  owner,
  initial = {},
  grants,
}: {
  owner: string
  initial?: UsageFilters
  onClear?: () => void
  grants?: GrantLink
}) {
  const t = useTranslations('resourceHistory')
  const client = useQueryClient()
  const [filters, set] = useState<UsageFilters>(initial)
  const [version, reset] = useState(0)
  const [invalid, issue] = useState(false)
  const [opened, show] = useState(false)
  const fixedVersion =
    filters.asset_id && filters.asset_id === initial.asset_id ? initial.version : undefined
  const apply = (next: UsageFilters) => {
    set(next)
    issue(false)
    reset((v) => v + 1)
  }
  return (
    <div className="min-w-0 space-y-4 text-sm">
      <form
        key={version}
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault()
          const entries = new FormData(event.currentTarget)
          const values: Record<string, string> = {}
          entries.forEach((value, name) => {
            if (String(value).trim()) values[name] = String(value).trim()
          })
          if (values.since && values.until && values.since > values.until) {
            issue(true)
            return
          }
          for (const key of ['since', 'until'])
            if (values[key]) {
              const date = new Date(values[key] + 'T00:00:00')
              if (key === 'until') date.setDate(date.getDate() + 1)
              values[key] = date.toISOString()
            }
          apply({
            resource: filters.resource,
            asset_id: filters.asset_id,
            group: filters.group,
            ...values,
            version: fixedVersion ?? values.version,
          })
          show(false)
        }}
      >
        <div className="flex flex-wrap gap-2">
          <input
            name="term"
            type="search"
            defaultValue={filters.term}
            maxLength={160}
            placeholder={t('search')}
            aria-label={t('search')}
            className={input + ' flex-1 basis-52'}
          />
          <Button type="submit">{t('apply')}</Button>
          <Button
            type="button"
            variant="outline"
            aria-expanded={opened}
            onClick={() => show(!opened)}
          >
            {t('filter')}
          </Button>
        </div>
        <div hidden={!opened}>
          <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {Object.entries(options).map(([field, choices]) => (
              <label key={field}>
                {t('field.' + field)}
                <select
                  className={input}
                  name={field}
                  defaultValue={filters[field as keyof UsageFilters] ?? ''}
                >
                  {field !== 'visibility' && <option value="">{t('all')}</option>}
                  {choices.map((value) => (
                    <option key={value} value={value}>
                      {t(field + '.' + value)}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            {Object.entries(textFields).map(([key, len]) => (
              <label key={key}>
                {t('field.' + key)}
                <input
                  name={key}
                  readOnly={key === 'version' && !!fixedVersion}
                  defaultValue={filters[key as keyof UsageFilters]}
                  maxLength={len}
                  pattern={key.endsWith('_id') ? uuidPattern : undefined}
                  className={input}
                />
              </label>
            ))}
            {(['since', 'until'] as const).map((key) => {
              const v = filters[key]
              const day = v ? new Date(Date.parse(v) - (key === 'until' ? 1 : 0)) : null
              return (
                <label key={key}>
                  {t('field.' + key)}
                  <input
                    className={input}
                    type="date"
                    name={key}
                    defaultValue={
                      day
                        ? new Date(day.getTime() - day.getTimezoneOffset() * 60000)
                            .toISOString()
                            .slice(0, 10)
                        : ''
                    }
                  />
                </label>
              )
            })}
          </div>
          {invalid && <p role="alert">{t('invalidTime')}</p>}
          <Button className="mt-3" type="submit">
            {t('apply')}
          </Button>
        </div>
      </form>
      <div className="flex flex-wrap items-center gap-2">
        {([undefined, ...resources] as const).map((k) => (
          <Button
            key={k ?? 'all'}
            variant={filters.resource === k ? 'default' : 'outline'}
            aria-pressed={filters.resource === k}
            onClick={() => apply({ ...filters, resource: k })}
          >
            {k ? t('resource.' + k) : t('all')}
          </Button>
        ))}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {(['time', 'task'] as const).map((k) => (
            <Button
              key={k}
              variant={(filters.group ?? 'time') === k ? 'secondary' : 'ghost'}
              aria-pressed={(filters.group ?? 'time') === k}
              onClick={() => apply({ ...filters, group: k })}
            >
              {t(k)}
            </Button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-3">
        {Object.entries(filters)
          .filter(
            ([key, val]) =>
              val &&
              !['group', 'resource'].includes(key) &&
              !(key === 'visibility' && val === 'shown'),
          )
          .map(([key, val]) => (
            <span key={key} className="max-w-full break-all">
              {t('field.' + key)} · {key in options ? t(key + '.' + val) : val}
            </span>
          ))}
        <button
          className={action}
          onClick={() => {
            show(false)
            apply({})
            onClear?.()
          }}
        >
          {t('clear')}
        </button>
        <button
          className={action}
          onClick={() => void client.refetchQueries({ queryKey: usageKey(owner), type: 'active' })}
        >
          {t('refresh')}
        </button>
      </div>
      <Results key={'results-' + version} filters={filters} owner={owner} grants={grants} />
      <p className="text-muted-foreground">{t('coverage')}</p>
    </div>
  )
}

export function RunUsage({ task, owner }: { task: string; owner: string }) {
  const t = useTranslations('resourceReturn')
  const [open, set] = useState(false)
  return (
    <section className="space-y-2 px-4 text-sm">
      <button type="button" className={action} aria-expanded={open} onClick={() => set(!open)}>
        {t('history')}
      </button>
      {open && <Results pinned owner={owner} filters={{ task_id: task, visibility: 'all' }} />}
    </section>
  )
}

function Results({ owner, filters, grants, pinned, inside = false }: Scope & { inside?: boolean }) {
  const t = useTranslations('resourceHistory')
  const { csrfToken, locale } = useWorkbench()
  const [back, move] = useState<string[]>([])
  const cursor = back.at(-1)
  const args = { ...filters, cursor }
  const client = useQueryClient()
  const key = [...usageKey(owner), 'list', args]
  const query = useQuery({
    queryKey: key,
    queryFn: () => readReceipt(client, key, () => usagePage(args, csrfToken)),
    gcTime: 0,
    staleTime: 0,
    retry: false,
  })
  if (query.isError)
    return (
      <>
        <RequestFailure error={query.error} retry={() => void query.refetch()} />
        {temporaryReadFailure(query.error) && query.data && !query.isPlaceholderData && (
          <ul className="space-y-1 wrap-anywhere">
            {query.data.items.map((item) => (
              <li key={item.record_id}>
                <LastRecord record={item} checked={query.dataUpdatedAt} />
              </li>
            ))}
          </ul>
        )}
        {cursor && (
          <button className={action} onClick={() => move(back.slice(0, -1))}>
            {t('prev')}
          </button>
        )}
      </>
    )
  const page = query.data
  if (!page) return <p role="status">{t('loading')}</p>
  const group = filters.group === 'task'
  const day = (at: string) =>
    new Date(at).toLocaleDateString(locale, {
      weekday: 'short',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    })
  return (
    <section className="min-w-0 space-y-3" aria-busy={query.isFetching}>
      <p className="text-muted-foreground" role="status">
        {t('summary', { matched: page.matched, visible: page.visible })}{' '}
        {group && t('groups', { count: page.groups })}
      </p>
      {!page.items.length && (
        <p>
          {t(!page.total ? 'empty' : !page.matched ? 'noMatch' : page.visible ? 'end' : 'filtered')}
        </p>
      )}
      <ul className="space-y-2">
        {page.items.map((item, i) => (
          <li key={item.record_id}>
            {!inside && !group && (!i || day(item.at) !== day(page.items[i - 1].at)) && (
              <h3 className="mt-4 mb-2 font-semibold">{day(item.at)}</h3>
            )}
            <RecordRow
              pinned={pinned}
              grants={grants}
              item={item}
              owner={owner}
              filters={filters}
              asOf={page.as_of}
            />
          </li>
        ))}
      </ul>
      {(cursor || page.cursor) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="outline" disabled={!cursor} onClick={() => move(back.slice(0, -1))}>
            {t('prev')}
          </Button>
          <Button
            variant="outline"
            disabled={!page.cursor}
            onClick={() => {
              if (page.cursor) move([...back, page.cursor])
            }}
          >
            {t('next')}
          </Button>
        </div>
      )}
    </section>
  )
}

function RecordRow({
  pinned,
  owner,
  filters,
  grants,
  item,
  asOf,
}: Scope & { item: UsageRecord; asOf: string }) {
  const [open, toggle] = useState(false)
  const t = useTranslations('resourceHistory')
  const { locale } = useWorkbench()
  const task = filters.group === 'task' ? item.task_id : null
  const badge =
    item.status === 'succeeded'
      ? 'text-emerald-700 dark:text-emerald-300'
      : ['unknown', 'pending', 'blocked'].includes(item.status)
        ? 'text-amber-700 dark:text-amber-300'
        : 'text-foreground'
  return (
    <article className="bg-card min-w-0 space-y-2 rounded-xl border p-3 [overflow-wrap:anywhere] sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          {task && (
            <p className="text-muted-foreground">
              {t('last', { count: item.group_size })} · {task}
            </p>
          )}
          <div className="flex flex-wrap items-baseline gap-x-2">
            <strong>
              {item.name ?? t('resource.' + item.resource)}
              {item.version ? ' · ' + item.version : ''}
            </strong>
            <span>
              {['skill_read', 'method'].includes(item.action)
                ? t('labels.' + item.action)
                : item.action}
            </span>
            <span className={'font-medium ' + badge}>{t('status.' + item.status)}</span>
          </div>
        </div>
        <Button variant="outline" size="sm" aria-expanded={open} onClick={() => toggle(!open)}>
          {t(open ? 'close' : task ? 'expand' : 'detail')}
        </Button>
      </div>
      <p className="text-muted-foreground">
        {[t('scene.' + item.scene), t('mode.' + item.mode), item.account, item.step]
          .filter(Boolean)
          .join(' · ')}
      </p>
      <div className="flex flex-wrap justify-between gap-1 text-xs">
        <time dateTime={item.at}>{new Date(item.at).toLocaleString(locale)}</time>
        <span>
          {item.amount !== null ? [item.amount, item.currency].join(' ') : t('fee.' + item.fee)}
        </span>
      </div>
      {open &&
        (task ? (
          <Results
            grants={grants}
            inside
            owner={owner}
            filters={{ ...filters, as_of: asOf, group: 'time', task_id: task }}
          />
        ) : (
          <RecordDetail pinned={pinned} grants={grants} owner={owner} item={item} />
        ))}
    </article>
  )
}

function RelatedCalls({ row, owner }: { row: UsageDetail; owner: string }) {
  const t = useTranslations('resourceHistory')
  const [open, setOpen] = useState(false)
  const fromSkill = row.resource === 'skill' && row.action === 'skill_read'
  if (!fromSkill && !row.skill_read_id) return null
  const filters: UsageFilters = fromSkill
    ? { skill_read_id: row.record_id, visibility: 'all' }
    : { record_id: row.skill_read_id!, visibility: 'all' }
  return (
    <section>
      <button type="button" className={action} aria-expanded={open} onClick={() => setOpen(!open)}>
        {t(fromSkill ? 'skillCalls' : 'skillSource')}
      </button>
      {open && <Results key={row.record_id} owner={owner} filters={filters} pinned inside />}
    </section>
  )
}

function LastRecord({ record, checked }: { record: UsageRecord; checked: number }) {
  const t = useTranslations('resourceHistory')
  const { locale } = useWorkbench()
  return (
    <p role="status" className="text-sm wrap-anywhere">
      {t('lastReceipt', {
        id: record.record_id,
        state: t('status.' + record.status),
        time: new Date(checked).toLocaleString(locale),
      })}
    </p>
  )
}

function RecordDetail({
  pinned,
  owner,
  item,
  grants,
}: {
  owner: string
  item: UsageRecord
  pinned?: boolean
  grants?: GrantLink
}) {
  const t = useTranslations('resourceHistory')
  const client = useQueryClient()
  const { csrfToken, locale } = useWorkbench()
  const record = item.record_id
  const [trialOpen, openTrial] = useState(false)
  const key = [...usageKey(owner), 'receipt', record]
  const query = useQuery({
    queryKey: key,
    queryFn: () => readReceipt(client, key, () => usageDetail(record)),
    retry: false,
    staleTime: 0,
    gcTime: 0,
  })
  const mutation = useMutation({
    mutationFn: ({
      operation_id,
      revision,
      hidden,
    }: {
      operation_id: string
      revision: number
      hidden: boolean
    }) => changeVisibility(record, { operation_id, revision, hidden }, csrfToken),
    retry: false,
    onSettled: () => client.invalidateQueries({ queryKey: usageKey(owner) }),
  })
  if (query.isError)
    return (
      <>
        <RequestFailure error={query.error} retry={() => void query.refetch()} />
        {temporaryReadFailure(query.error) &&
          query.data?.record_id === record &&
          !query.isPlaceholderData && (
            <LastRecord record={query.data} checked={query.dataUpdatedAt} />
          )}
      </>
    )
  const row = query.data
  if (!row) return <p role="status">{t('loading')}</p>
  if (pinned) return <UsageEvidence row={row} />
  const trialSubject =
    row.draft ??
    (row.asset_id && row.version && row.evidence
      ? { source_id: row.asset_id, version: Number(row.version), digest: row.evidence }
      : null)
  const href = row.project_id
    ? routes.projectConversation(locale, row.project_id, row.session_id)
    : routes.chat(locale, row.session_id)
  const stale = mutation.error instanceof WorkbenchError && mutation.error.status === 409
  const uncertain =
    mutation.isError && !stale && mutation.variables && row.revision === mutation.variables.revision
  return (
    <div className="space-y-2 border-t pt-3">
      <UsageEvidence row={row} owner={owner} grants={grants} />
      <RelatedCalls row={row} owner={owner} />
      <div className="flex flex-wrap items-center gap-x-4">
        {row.scene === 'trial' ? (
          row.trial_id &&
          trialSubject && (
            <button
              type="button"
              className={action}
              aria-expanded={trialOpen}
              onClick={() => openTrial(!trialOpen)}
            >
              {t('origin')}
            </button>
          )
        ) : row.scene === 'expert' ? (
          row.task_id && (
            <ResourceLink
              owner={owner}
              label={t('origin')}
              target={{
                basis: 'usage',
                target_id: row.record_id,
                task_id: row.task_id,
                session_id: row.session_id,
                attempt_id: row.attempt_id,
              }}
            />
          )
        ) : (
          <Link className={action + ' inline-flex items-center'} href={href}>
            {t('origin')}
          </Link>
        )}
        <button
          className={action}
          disabled={mutation.isPending || query.isFetching}
          onClick={() => {
            if (uncertain && mutation.variables) mutation.mutate(mutation.variables)
            else
              mutation.mutate({
                operation_id: crypto.randomUUID(),
                revision: row.revision,
                hidden: !row.hidden,
              })
          }}
        >
          {t(uncertain ? 'retry' : row.hidden ? 'restore' : 'hide')}
        </button>
      </div>
      {trialOpen && row.trial_id && trialSubject && (
        <TrialHistory target={trialSubject} cursor={{ trial_id: row.trial_id }} />
      )}
      {stale && <p role="alert">{t('conflict')}</p>}
      {uncertain && <p role="alert">{t('uncertain')}</p>}
      <p className="text-muted-foreground text-xs">{t('private')}</p>
    </div>
  )
}

function grantForRecord(row: UsageDetail): GrantFilters {
  const asset_id = row.asset_id ?? undefined
  const version = asset_id ? (row.version ?? undefined) : undefined
  if (row.decision_id) return { basis: 'decision', grant_id: row.decision_id, asset_id, version }
  if (row.authorization_id) return { basis: 'formal', grant_id: row.authorization_id, asset_id }
  if (row.approval_id) return { basis: 'read', grant_id: row.approval_id, asset_id, version }
  // The account stays the same across connection refreshes. Program editions share a source ID.
  return { asset_id, version: row.resource === 'program' ? version : undefined }
}

export function UsageEvidence({
  row,
  owner,
  grants,
}: {
  row: UsageDetail
  owner?: string
  grants?: GrantLink
}) {
  const t = useTranslations('resourceHistory')
  return (
    <>
      {' '}
      {row.approval && row.version ? (
        <ConnectorTerms approval={row.approval} revision={row.version} />
      ) : row.provider_fee ? (
        <ProviderFee reviewedZero={row.provider_fee === 'no_increment'} />
      ) : null}
      {row.resource === 'skill' && row.action === 'skill_read' && (
        <p>{t(row.status === 'used' ? 'usedEvidence' : 'readEvidence')}</p>
      )}
      {row.cancel_pending && <p role="status">{t('cancelPending')}</p>}
      {row.delivery && <p>{t('delivery.' + row.delivery)}</p>}
      {row.purpose && (
        <p>
          {t('field.purpose')} · {row.purpose}
        </p>
      )}
      <p>{t('scope')}</p>
      <details>
        <summary className={action + ' cursor-pointer py-2'}>{t('basis')}</summary>
        <dl className="space-y-1">
          <Line label="authority" value={t('authority.' + row.authority)} />
          <Line
            label="authorization"
            value={row.decision_id ?? row.authorization_id ?? row.approval_id}
          />
          <Line label="revision" value={row.authorization_revision} />
          <Line label="decision" value={t('decision.' + row.decision)} />
          <Line label="native" value={t('native.' + row.native)} />
          <Line label="nativePermission" value={row.native_permission_id} />
          <Line label="current" value={t('current.' + row.current)} />
        </dl>
        {grants && (row.decision_id || row.authorization_id || row.approval_id || row.asset_id) && (
          <button className={action} onClick={() => grants(grantForRecord(row))}>
            {t('grants')}
          </button>
        )}
        {owner && row.approval_id && (
          <ReadApprovalControl
            owner={owner}
            sessionId={row.session_id}
            approvalId={row.approval_id}
            revoked={row.read_withdrawn}
          />
        )}
      </details>
      <Execution row={row} />
      <details>
        <summary className={action + ' cursor-pointer py-2'}>{t('checkCosts')}</summary>
        {row.billing_receipts.some((entry) => entry.kind === 'conversation') && (
          <p>{t('turnCosts')}</p>
        )}
        {row.billing_receipts.length > 0 && <BillingLinks receipts={row.billing_receipts} />}
        {row.billing_pending && <p role="status">{t('billingPending')}</p>}
        {row.pending_script_currency && (
          <AccountLink
            currency={row.pending_script_currency}
            reference={row.record_id}
            label={t('checkProgramCharge')}
          />
        )}
      </details>
    </>
  )
}

function Line({ label, value }: { label: string; value: string | number | null | undefined }) {
  const t = useTranslations('resourceHistory')
  if (value === null || value === undefined || value === '') return null
  return (
    <div className="flex flex-wrap gap-x-2">
      <dt className="text-muted-foreground">{t('field.' + label)}</dt>
      <dd className="min-w-0 break-all">{value}</dd>
    </div>
  )
}

function Execution({ row }: { row: UsageDetail }) {
  const t = useTranslations('resourceHistory')
  return (
    <details>
      <summary className={action + ' cursor-pointer py-2'}>{t('execution')}</summary>
      <dl className="space-y-1">
        <Line label="record" value={row.record_id} />
        <Line label="scene" value={t('scene.' + row.scene)} />
        <Line label="mode" value={t('mode.' + row.mode)} />
        {row.trial_id ? (
          <Line label="trial" value={row.trial_id} />
        ) : (
          <Line label="session" value={row.session_id} />
        )}
        <Line label="task_id" value={row.task_id} />
        <Line label="step" value={row.step} />
        <Line label="attempt" value={row.attempt_id} />
        <Line label="asset_id" value={row.asset_id} />
        <Line label="version" value={row.version} />
        <Line label="environment" value={row.environment_id} />
        <Line label="method_id" value={row.method_id} />
        <Line label="methodVersion" value={row.reference?.version} />
        <Line label="methodDigest" value={row.reference?.digest} />
        <Line label="digest" value={row.evidence} />
        <Line label="arguments" value={row.approval?.arguments_digest} />
        <Line label="model" value={row.model} />
        <Line label="turn" value={row.turn_id} />
        <Line label="role" value={row.role} />
        <Line label="duration" value={row.duration_ms} />
        <Line label="inputs" value={row.input_count} />
        <Line label="outputs" value={row.output_count} />
        <Line label="meters" value={row.cost_receipts.join(' · ')} />
      </dl>
    </details>
  )
}
