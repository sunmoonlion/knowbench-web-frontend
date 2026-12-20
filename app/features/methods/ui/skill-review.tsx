'use client'

import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import type { Adoption } from '@/lib/workbench/skill-suggestions'
import { SkillPrograms, programKey, ProgramIdentity } from '@/components/workbench/skill-programs'
import { SkillSuggestions } from './skill-suggestions'
import type * as api from '@/lib/workbench/capabilities'

type Candidate = api.SkillPage['candidates'][number]
const input = 'mt-1 w-full min-w-0 rounded-lg border bg-background px-3 py-2 text-sm'
const identity = (item: api.ToolRequirement) => JSON.stringify([item.url, item.name])

type Extra = Record<string, { purpose: string; source?: Adoption }>
type Choice = api.DependencyOption | api.ProgramOption
const optionKey = (o: Choice) =>
  'source_id' in o ? programKey(o) : JSON.stringify([o.url, o.name, o.descriptor_digest])
const optionLabel = (o: Choice) =>
  ('source_id' in o
    ? [o.name, 'v' + o.version, o.entry, o.source_id, o.digest, o.contract_digest]
    : [o.service, o.name, o.url, o.descriptor_digest]
  ).join(' · ')
const sameOperation = (a: api.ToolRequirement, b: api.ToolRequirement) =>
  identity(a) === identity(b) &&
  a.descriptor_digest === b.descriptor_digest &&
  a.purpose === b.purpose

function OperationRequirements({
  declared,
  options,
}: {
  declared: api.ToolRequirement[]
  options: api.DependencyOption[]
}) {
  const c = useTranslations('capabilities')
  const t = useTranslations('skillImport')
  const ready: api.ToolRequirement[] = []
  const missing: api.ToolRequirement[] = []
  for (const item of declared) {
    const matched = options.some(
      (o) =>
        identity(o) === identity(item) &&
        (!item.descriptor_digest || item.descriptor_digest === o.descriptor_digest),
    )
    if (matched) ready.push(item)
    else missing.push(item)
  }
  const show = (r: api.ToolRequirement, available: boolean) => (
    <div
      key={identity(r)}
      className="space-y-1 rounded border p-3 text-sm [overflow-wrap:anywhere]"
    >
      <p className="font-medium">
        {r.name} · {c('origin.declared')}
      </p>
      <p>{r.purpose || c('purposeMissing')}</p>
      <p className="text-muted-foreground text-xs">{r.url}</p>
      {r.descriptor_digest && (
        <p className="text-xs">
          {c('operationPin')} · {r.descriptor_digest}
        </p>
      )}
      <p>
        {available
          ? t('known')
          : options.some((o) => identity(o) === identity(r))
            ? c('state.contract_changed')
            : t('missing')}
      </p>
    </div>
  )
  return (
    <>
      <h4 className="font-medium">{c('manageDependencies')}</h4>
      <p>{c('dependencyDeclarationHint')}</p>
      {missing.map((r) => show(r, false))}
      {!!ready.length && (
        <details>
          <summary className="min-h-11 cursor-pointer py-3">
            {c('dependencyAccounts', { count: ready.length })}
          </summary>
          {ready.map((r) => show(r, true))}
        </details>
      )}
    </>
  )
}

function ManualChoices({
  choices,
  additional,
  set,
}: {
  choices: Choice[]
  additional: Extra
  set: (value: Extra) => void
}) {
  const c = useTranslations('capabilities')
  const t = useTranslations('skillImport')
  if (!choices.length) return null
  return (
    <details>
      <summary className="min-h-11 cursor-pointer py-3">
        {t('source_id' in choices[0] ? 'addProgram' : 'addOperation', {
          count: choices.filter((o) => Object.hasOwn(additional, optionKey(o))).length,
        })}
      </summary>
      {choices.map((tool) => {
        const key = optionKey(tool)
        const checked = Object.hasOwn(additional, key)
        return (
          <div key={key} className="space-y-2 border-t py-2">
            <label className="flex min-h-11 items-start gap-2">
              <input
                type="checkbox"
                className="mt-1"
                checked={checked}
                onChange={(e) => {
                  const next = { ...additional }
                  if (e.target.checked) next[key] = { purpose: '' }
                  else delete next[key]
                  set(next)
                }}
              />
              {'source_id' in tool ? (
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {tool.name} · v{tool.version} · {tool.entry}
                  <small className="text-muted-foreground block">{tool.purpose}</small>
                </span>
              ) : (
                <span>
                  {tool.service} · {tool.name}
                  <small className="text-muted-foreground block break-all">{tool.url}</small>
                </span>
              )}
            </label>
            {'source_id' in tool && <ProgramIdentity pin={tool} />}
            {checked && (
              <label className="block">
                {t('operationPurpose', { name: tool.name })}
                <input
                  className={input}
                  required
                  maxLength={300}
                  value={additional[key].purpose}
                  onChange={(e) => set({ ...additional, [key]: { purpose: e.target.value } })}
                />
                {'descriptor_digest' in tool && (
                  <small className="text-muted-foreground block break-all">
                    {c('operationPin')} · {tool.descriptor_digest}
                  </small>
                )}
              </label>
            )}
          </div>
        )
      })}
    </details>
  )
}

export function SkillReview({
  item,
  page,
  options,
  scriptsEnabled,
  locked,
  confirm,
}: {
  item: Candidate
  page: api.SkillPage
  options: api.DependencyOption[]
  scriptsEnabled: boolean
  locked: boolean
  confirm: (body: api.SkillConfirmation) => void
}) {
  const c = useTranslations('capabilities')
  const t = useTranslations('skillImport')
  const [additional, set] = useState<Extra>({})
  const declared = item.requirements
  const choices =
    page.kind === 'platform'
      ? []
      : options.filter((o) => !declared.some((r) => identity(r) === identity(o)))
  const chosen = choices.filter((o) => Object.hasOwn(additional, optionKey(o)))
  const required = item.program_requirements ?? []
  const programs =
    page.kind === 'platform'
      ? []
      : (page.program_options ?? []).filter(
          (o) => !required.some((r) => r.source_id === o.source_id && r.version === o.version),
        )
  const picked = programs.filter((o) => Object.hasOwn(additional, optionKey(o)))
  const adoptions = [
    ...chosen.flatMap((o, index) => {
      const source = additional[optionKey(o)].source
      return source ? [{ ...source, requirement: declared.length + index }] : []
    }),
    ...picked.flatMap((o, index) => {
      const source = additional[optionKey(o)].source
      return source ? [{ ...source, program: required.length + index }] : []
    }),
  ]
  const programNeeds = [
    ...required,
    ...picked.map((o) => ({
      source_id: o.source_id,
      version: o.version,
      digest: o.digest,
      contract_digest: o.contract_digest,
      purpose: additional[optionKey(o)].purpose.trim(),
    })),
  ]
  const extra = chosen.map((o) => ({
    url: o.url,
    name: o.name,
    descriptor_digest: o.descriptor_digest,
    purpose: additional[optionKey(o)].purpose.trim(),
  }))
  const stale = extra.length + picked.length !== Object.keys(additional).length
  const invalid =
    stale ||
    programNeeds.length > 30 ||
    adoptions.length > 30 ||
    programNeeds.some((p) => !p.purpose) ||
    extra.some((o) => !o.purpose) ||
    declared.length + extra.length > 30
  const version = item.version ?? page.commit
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (locked || item.nested.length || invalid) return
        const form = new FormData(e.currentTarget)
        const missing = (key: string) => String(form.get(key) ?? '').trim()
        confirm({
          kind: page.kind,
          switch: item.comparison?.switch,
          path: item.path,
          digest: item.digest,
          ...(!item.name && { name: missing('name') }),
          ...(!item.description && { description: missing('description') }),
          ...(!version && { version: missing('version') }),
          tool_requirements: [...declared, ...extra],
          ...(programNeeds.length ? { program_requirements: programNeeds } : {}),
          ...(adoptions.length ? { adoptions } : {}),
        })
      }}
    >
      {item.comparison && (
        <SkillDifference
          current={item.comparison.current}
          candidate={{
            ...item,
            requirements: [...declared, ...extra],
            program_requirements: programNeeds,
            version: version ?? '',
          }}
        />
      )}
      <details open>
        <summary className="cursor-pointer">{c('previewInstructions')}</summary>
        <pre
          dir="auto"
          className="bg-muted my-2 max-h-60 overflow-y-auto rounded-md p-3 text-sm [overflow-wrap:anywhere] whitespace-pre-wrap"
        >
          {item.instructions
            .replace(/\r\n?/g, '\n')
            .split('\n')
            .map((text, i) => String(i + 1) + '  ' + text)
            .join('\n')}
        </pre>
      </details>
      <details>
        <summary className="cursor-pointer">
          {c('packageFiles', { count: item.files.length })}
        </summary>
        <ul className="space-y-2">
          {item.files.map((f) => (
            <li key={f.path}>
              {f.path} · {f.size} B<code className="block text-xs">{f.sha256}</code>
            </li>
          ))}
        </ul>
      </details>
      <p className="text-muted-foreground text-xs">
        {t('digest')} <code>{item.digest}</code>
      </p>
      {item.scripts.length > 0 && (
        <div className="rounded-lg border p-3">
          <p>{t('scripts')}</p>
          <ul>
            {item.scripts.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
          <p>{c(scriptsEnabled ? 'scriptsSupported' : 'scriptsNotSupported')}</p>
        </div>
      )}
      {item.nested.length > 0 ? (
        <div role="alert" className="space-y-1 rounded-lg border p-3">
          <p>{t('nested')}</p>
          {item.nested.map((path) => (
            <p key={path}>{path}</p>
          ))}
        </div>
      ) : (
        <fieldset className="min-w-0 space-y-3" disabled={locked}>
          {!item.name && (
            <label className="block">
              {t('name')}
              <input required maxLength={100} name="name" className={input} />
            </label>
          )}
          {!item.description && (
            <label className="block">
              {c('description')}
              <textarea required maxLength={1000} name="description" rows={2} className={input} />
            </label>
          )}
          {version ? (
            <p>
              {c('version')} · {version}
            </p>
          ) : (
            <label className="block">
              {c('version')}
              <input required name="version" maxLength={50} className={input} />
            </label>
          )}
          {page.kind !== 'platform' && (
            <SkillSuggestions
              item={item}
              preview={page.preview_id}
              choices={[...choices, ...programs]
                .filter((o) => !Object.hasOwn(additional, optionKey(o)))
                .map((o) => ({
                  key: optionKey(o),
                  label: optionLabel(o),
                }))}
              selected={adoptions}
              adopt={(key, purpose, source) =>
                set((old) =>
                  Object.hasOwn(old, key) ? old : { ...old, [key]: { purpose, source } },
                )
              }
            />
          )}
          <OperationRequirements declared={declared} options={options} />
          <SkillPrograms needs={required} status={item.program_status} />
          <ManualChoices choices={choices} additional={additional} set={set} />
          <ManualChoices choices={programs} additional={additional} set={set} />
          {stale && (
            <button type="button" className="min-h-11 underline" onClick={() => set({})}>
              {t('resetOperations')}
            </button>
          )}
          <p>{t('scope')}</p>
          {page.kind === 'repository' && !item.comparison && <p>{t('tracking')}</p>}
          <Button disabled={locked || invalid} type="submit">
            {locked ? c('installing') : item.comparison ? t('switch') : t('confirm')}
          </Button>
        </fieldset>
      )}
    </form>
  )
}

export function SkillDifference({
  current,
  candidate,
}: {
  current: api.Edition
  candidate: Pick<
    Candidate,
    'files' | 'requirements' | 'program_requirements' | 'scripts' | 'version' | 'description'
  >
}) {
  const t = useTranslations('skillVersions')
  const prior = current.program_requirements ?? []
  const next = candidate.program_requirements ?? []
  const changed = (a: api.ProgramNeed[], b: api.ProgramNeed[]) =>
    a.filter((p) => !b.some((o) => programKey(o) === programKey(p) && o.purpose === p.purpose))
  const before = new Map(current.files.map((f) => [f.path, f.sha256]))
  const after = new Map(candidate.files.map((f) => [f.path, f.sha256]))
  const files = [...new Set([...before.keys(), ...after.keys()])].filter(
    (k) => before.get(k) !== after.get(k),
  )
  const added = candidate.requirements.filter(
    (r) => !current.tools.some((a) => sameOperation(r, a)),
  )
  const removed = current.tools.filter(
    (r) => !candidate.requirements.some((a) => sameOperation(r, a)),
  )
  return (
    <section className="bg-muted space-y-2 rounded-lg p-3 text-sm [overflow-wrap:anywhere]">
      <h4 className="font-medium">
        {t('compare', { before: current.version, after: candidate.version || t('missing') })}
      </h4>
      <p>
        {current.description} → {candidate.description || t('missing')}
      </p>
      {current.source && (
        <p>
          {current.source.repository}/{current.source.path} · {current.source.commit}
        </p>
      )}
      {added.map((r) => (
        <p key={identity(r)}>
          {t('added')} {r.name} · {r.url}
          {r.purpose && <span className="block">{r.purpose}</span>}
          {r.descriptor_digest && <small className="block break-all">{r.descriptor_digest}</small>}
        </p>
      ))}
      {removed.map((r) => (
        <p key={identity(r)}>
          {t('removed')} {r.name} · {r.url}
          {r.purpose && <span className="block">{r.purpose}</span>}
          {r.descriptor_digest && <small className="block break-all">{r.descriptor_digest}</small>}
        </p>
      ))}
      {[
        ...changed(next, prior).map((p) => ({ p, action: t('added') })),
        ...changed(prior, next).map((p) => ({ p, action: t('removed') })),
      ].map(({ p, action }) => (
        <div key={action + programKey(p)}>
          {action} · {p.purpose}
          <ProgramIdentity pin={p} />
        </div>
      ))}
      {candidate.scripts
        .filter((k) => files.includes(k))
        .map((k) => (
          <p key={k}>
            {t('script')} {k}
          </p>
        ))}
      <p>{t('boundary')}</p>
      <details>
        <summary className="cursor-pointer">{t('files', { count: files.length })}</summary>
        {files.map((k) => (
          <p key={k}>
            {!before.has(k) ? '+' : !after.has(k) ? '−' : 'Δ'} {k}
            <small className="block font-mono">
              {before.get(k) ?? '—'} → {after.get(k) ?? '—'}
            </small>
          </p>
        ))}
      </details>
    </section>
  )
}
