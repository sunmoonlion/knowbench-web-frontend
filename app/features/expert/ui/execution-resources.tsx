import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import type { ExecutionStep, ExecutionScope } from '../api/formal-expert-preparation'

const id = z.string().regex(/^sha256:[a-f0-9]{64}$/)
const limit = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('run') }),
  z.object({ kind: z.literal('minutes'), value: z.string() }),
  z.object({ kind: z.literal('until'), value: z.string() }),
])
const selection = z.object({ ids: z.array(id), limits: z.record(id, limit) })
type Selection = z.infer<typeof selection>
type Limit = z.infer<typeof limit>
const empty: Selection = { ids: [], limits: {} }
const run: Limit = { kind: 'run' }

function terms(scope_id: string, value: Limit): ExecutionScope | null {
  if (value.kind === 'run') return { scope_id }
  if (value.kind === 'minutes') {
    const minutes = Number(value.value)
    return Number.isInteger(minutes) && minutes > 0 && minutes <= 1440
      ? { scope_id, minutes }
      : null
  }
  const until = new Date(value.value)
  return Number.isFinite(until.getTime()) ? { scope_id, until: until.toISOString() } : null
}

export function useExecutionResources(key: string | null) {
  const [manual, setManual] = useState<Selection | null>(null)
  const [updated, setUpdated] = useState(false)
  const [editing, updateEditing] = useState<Selection | null>(null)
  const [storageError, setStorageError] = useState(false)
  const storage = key && 'resources:' + key
  function store(saved: Selection | null, pending: Selection | null) {
    if (!storage) return
    try {
      if (saved || pending)
        sessionStorage.setItem(
          storage,
          JSON.stringify({
            saved,
            pending,
            zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          }),
        )
      else sessionStorage.removeItem(storage)
      setStorageError(false)
    } catch {
      setStorageError(true)
    }
  }
  function setEditing(next: Selection | null) {
    updateEditing(next)
    store(manual, next)
  }
  function restore(steps: ExecutionStep[]) {
    updateEditing(null)
    setUpdated(false)
    if (!storage || storageError) {
      setManual(empty)
      return
    }
    try {
      const raw = sessionStorage.getItem(storage)
      if (!raw) {
        setManual(null)
        return
      }
      const data = z
        .object({ saved: selection.nullable(), pending: selection.nullable(), zone: z.string() })
        .parse(JSON.parse(raw))
      if (data.zone !== Intl.DateTimeFormat().resolvedOptions().timeZone)
        throw new Error('Review local deadlines again')
      const current = new Set(steps.map((s) => s.resource_id))
      function align(previous: Selection | null) {
        if (!previous) return null
        const ids = previous.ids.filter((k) => current.has(k))
        if (
          ids.length !== previous.ids.length ||
          steps.some((s) => !(s.resource_id in previous.limits))
        )
          setUpdated(true)
        return { ...previous, ids }
      }
      setManual(align(data.saved))
      updateEditing(align(data.pending))
    } catch {
      setManual(empty)
      setStorageError(true)
    }
  }
  function apply(steps: ExecutionStep[]) {
    if (!editing) return
    const limits = { ...editing.limits }
    for (const step of steps) limits[step.resource_id] ??= run
    const next = { ...editing, limits }
    setManual(next)
    updateEditing(null)
    setUpdated(false)
    store(next, null)
  }
  function clear() {
    if (storage)
      try {
        sessionStorage.removeItem(storage)
      } catch {
        /* A completed task cannot be submitted again. */
      }
  }
  function values(steps: ExecutionStep[]) {
    return steps.flatMap(({ resource_id: k }) => {
      if (manual && !manual.ids.includes(k)) return []
      const scope = terms(k, manual?.limits[k] ?? run)
      return scope ? [scope] : []
    })
  }
  return { manual, editing, setEditing, updated, storageError, apply, restore, clear, values }
}

export function ResourceSummary({
  steps,
  hours,
  locked,
  draft,
}: {
  steps: ExecutionStep[]
  hours: number
  locked: boolean
  draft: ReturnType<typeof useExecutionResources>
}) {
  const t = useTranslations('formalIntake')
  const { manual, editing, setEditing } = draft
  const selected = editing ?? manual
  const ids = steps.map((s) => s.resource_id)
  const missing = steps.filter((s) => selected && !selected.ids.includes(s.resource_id))
  const invalid = editing?.ids.some((k) => !terms(k, editing.limits[k] ?? run))
  function change(k: string, value: Limit) {
    if (editing) setEditing({ ...editing, limits: { ...editing.limits, [k]: value } })
  }
  return (
    <fieldset
      disabled={locked}
      className="min-w-0 space-y-2 rounded-lg border p-3 text-sm [overflow-wrap:anywhere]"
    >
      <legend className="px-1 font-medium">{t('resourcesTitle')}</legend>
      <p>{t('resourcesNeeded', { count: steps.length, hours })}</p>
      {draft.updated && <p role="status">{t('resourcesChanged')}</p>}
      {draft.storageError && <p role="alert">{t('resourcesNotStored')}</p>}
      <ul className="space-y-2">
        {steps.map((s) => {
          const k = s.resource_id
          const active = !selected || selected.ids.includes(k)
          const value = selected?.limits[k] ?? run
          return (
            <li key={k} className="bg-muted/40 rounded-md p-2">
              <strong>{s.title}</strong> · {s.path.join(' / ')}
              <div>
                {[
                  s.account,
                  s.quote?.model,
                  s.quote?.destination,
                  s.material && s.material.material_id + ' v' + s.material.version_no,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </div>
              {s.permissions.map((p, i) => (
                <div key={i}>
                  {[p.purpose, p.fields.join(', '), p.destination].filter(Boolean).join(' · ')}
                </div>
              ))}
              <div className="font-medium">
                {!active
                  ? t('resourceMissing')
                  : value.kind === 'run'
                    ? t('resourceRun')
                    : value.kind === 'minutes'
                      ? t('resourceDuration', { minutes: value.value })
                      : t('resourceUntil', { until: value.value.replace('T', ' ') })}
              </div>
            </li>
          )
        })}
      </ul>
      {missing.length > 0 && (
        <p role="alert">
          {t('resourcesIncomplete', { steps: missing.map((s) => s.path.join(' / ')).join(', ') })}
        </p>
      )}
      <details>
        <summary className="cursor-pointer py-2 font-medium">{t('resourcesAdvanced')}</summary>
        <p>{t('resourcesFixed')}</p>
        {editing ? (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setEditing({ ...editing, ids })}
              >
                {t('resourcesAll')}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setEditing({ ...editing, ids: [] })}
              >
                {t('resourcesNone')}
              </Button>
            </div>
            {steps.map((s) => {
              const k = s.resource_id
              const checked = editing.ids.includes(k)
              const value = editing.limits[k] ?? run
              return (
                <div key={k} className="space-y-1 border-t pt-2">
                  <label className="flex items-center gap-2 py-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setEditing({
                          ...editing,
                          ids: e.target.checked
                            ? [...editing.ids, k]
                            : editing.ids.filter((id) => id !== k),
                        })
                      }
                    />
                    {s.title} · {s.path.join(' / ')}
                  </label>
                  <label className="block">
                    {t('resourceTerm')}
                    <select
                      className="bg-background block w-full rounded-md border p-2"
                      value={value.kind}
                      disabled={!checked}
                      onChange={(e) =>
                        change(
                          k,
                          e.target.value === 'minutes'
                            ? { kind: 'minutes', value: '' }
                            : e.target.value === 'until'
                              ? { kind: 'until', value: '' }
                              : run,
                        )
                      }
                    >
                      <option value="run">{t('resourceRun')}</option>
                      <option value="minutes">{t('resourceMinutes')}</option>
                      <option value="until">{t('resourceTime')}</option>
                    </select>
                  </label>
                  {value.kind !== 'run' && (
                    <label className="block">
                      {t(value.kind === 'minutes' ? 'resourceMinutes' : 'resourceTime')}
                      <input
                        type={value.kind === 'minutes' ? 'number' : 'datetime-local'}
                        {...(value.kind === 'minutes' ? { min: 1, max: hours * 60 } : {})}
                        value={value.value}
                        disabled={!checked}
                        className="block w-full min-w-0 rounded-md border p-2"
                        onChange={(e) => change(k, { ...value, value: e.target.value })}
                      />
                    </label>
                  )}
                </div>
              )
            })}
            {invalid && <p role="alert">{t('resourceInvalid')}</p>}
            <div className="flex flex-wrap gap-2">
              <Button type="button" disabled={invalid} onClick={() => draft.apply(steps)}>
                {t('resourcesKeep')}
              </Button>
              <Button type="button" variant="outline" onClick={() => setEditing(null)}>
                {t('resourcesCancel')}
              </Button>
            </div>
          </div>
        ) : (
          <Button type="button" variant="outline" onClick={() => setEditing(manual ?? empty)}>
            {t('resourcesEdit')}
          </Button>
        )}
      </details>
      {editing && <p role="status">{t('resourcesEditing')}</p>}
    </fieldset>
  )
}
