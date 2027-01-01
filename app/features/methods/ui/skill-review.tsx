'use client'

import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import type { Adoption } from '@/lib/workbench/skill-suggestions'
import {
  SkillPrograms,
  programKey,
  programUseKey,
  ProgramIdentity,
} from '@/components/workbench/skill-programs'
import { SkillSuggestions } from './skill-suggestions'
import type * as api from '@/lib/workbench/capabilities'
import { operationIdentity, reviewedOption } from '@/lib/workbench/skill-changes'
import { SpecialtyPicker } from '@/components/common/specialty-picker'
import { classificationIssue, selection, type Assignment } from '@/contracts/specialty'
import { useSpecialties } from './resource-specialties'
import { SkillDifference } from './skill-difference'

type Candidate = api.SkillPage['candidates'][number]
const input = 'mt-1 w-full min-w-0 rounded-lg border bg-background px-3 py-2 text-sm'

type Added = { purpose: string; source?: Adoption; trigger?: string | null }
type Extra = Record<string, Added[]>
type Choice = api.DependencyOption | api.ProgramOption
const optionKey = (o: Choice) =>
  'source_id' in o ? programKey(o) : JSON.stringify([o.url, o.name, o.descriptor_digest])
const optionLabel = (o: Choice) =>
  ('source_id' in o
    ? [o.name, 'v' + o.version, o.entry, o.source_id, o.digest, o.contract_digest]
    : [o.service, o.name, o.url, o.descriptor_digest]
  ).join(' · ')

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
    const matched = reviewedOption(item, options)
    if (matched) ready.push(item)
    else missing.push(item)
  }
  const show = (r: api.ToolRequirement, available: boolean) => (
    <div
      key={operationIdentity(r)}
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
          : options.some((o) => operationIdentity(o) === operationIdentity(r))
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
                  if (e.target.checked) next[key] = [{ purpose: '' }]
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
            {additional[key]?.map((row, index, rows) => {
              const program = 'source_id' in tool
              const update = (change: Partial<Added>) =>
                set({
                  ...additional,
                  [key]: rows.map((r, i) =>
                    i === index ? { purpose: r.purpose, trigger: r.trigger, ...change } : r,
                  ),
                })
              return (
                <fieldset key={index} className="min-w-0 space-y-2">
                  <label className="block">
                    {program
                      ? t('programPurpose', { name: tool.name })
                      : t('operationPurpose', { name: tool.name })}
                    <input
                      className={input}
                      required
                      maxLength={300}
                      value={row.purpose}
                      onChange={(e) => update({ purpose: e.target.value })}
                    />
                  </label>
                  {program ? (
                    <>
                      <label className="flex min-h-11 items-center gap-2">
                        <input
                          type="checkbox"
                          checked={row.trigger != null}
                          onChange={(e) => update({ trigger: e.target.checked ? '' : null })}
                        />
                        {t('conditionalUse')}
                      </label>
                      {row.trigger != null ? (
                        <label className="block">
                          {t('trigger')}
                          <input
                            className={input}
                            required
                            maxLength={300}
                            value={row.trigger}
                            onChange={(e) => update({ trigger: e.target.value })}
                          />
                        </label>
                      ) : (
                        <p>{c('useRequired')}</p>
                      )}
                      {rows.length > 1 && (
                        <button
                          type="button"
                          className="min-h-11 underline"
                          onClick={() =>
                            set({ ...additional, [key]: rows.filter((_, i) => i !== index) })
                          }
                        >
                          {t('removeUse')}
                        </button>
                      )}
                    </>
                  ) : (
                    <small className="text-muted-foreground block break-all">
                      {c('operationPin')} · {tool.descriptor_digest}
                    </small>
                  )}
                </fieldset>
              )
            })}
            {checked && 'source_id' in tool && additional[key].length < 30 && (
              <button
                type="button"
                className="min-h-11 underline"
                onClick={() => set({ ...additional, [key]: [...additional[key], { purpose: '' }] })}
              >
                {t('anotherUse')}
              </button>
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
  assignment,
  choose,
  confirm,
}: {
  item: Candidate
  page: api.SkillPage
  options: api.DependencyOption[]
  scriptsEnabled: boolean
  locked: boolean
  assignment: Assignment
  choose: (next: Assignment) => void
  confirm: (body: api.SkillConfirmation) => void
}) {
  const c = useTranslations('capabilities')
  const t = useTranslations('skillImport')
  const labels = useTranslations('resourceSpecialties')
  const vocabulary = useSpecialties(item.nested.length === 0)
  const v = vocabulary.isError ? undefined : vocabulary.data
  const { classification_revision, service_industries, specialties } = assignment
  const hasChoice = !!(service_industries.length || specialties.length)
  const [additional, set] = useState<Extra>({})
  const [newVersion, setNewVersion] = useState('')
  const [description, setDescription] = useState('')
  const declared = item.requirements
  const choices =
    page.kind === 'platform'
      ? []
      : options.filter((o) => !declared.some((r) => operationIdentity(r) === operationIdentity(o)))
  const chosen = choices.filter((o) => Object.hasOwn(additional, optionKey(o)))
  const required = item.program_requirements ?? []
  const programs = page.kind === 'platform' ? [] : (page.program_options ?? [])
  const picked = programs.filter((o) => Object.hasOwn(additional, optionKey(o)))
  const uses = picked.flatMap((o) => additional[optionKey(o)].map((use) => ({ o, use })))
  const adoptions = [
    ...chosen.flatMap((o, index) => {
      const source = additional[optionKey(o)][0].source
      return source ? [{ ...source, requirement: declared.length + index }] : []
    }),
    ...uses.flatMap(({ use }, index) =>
      use.source ? [{ ...use.source, program: required.length + index }] : [],
    ),
  ]
  const programNeeds = [
    ...required,
    ...uses.map(({ o, use }) => ({
      source_id: o.source_id,
      version: o.version,
      digest: o.digest,
      contract_digest: o.contract_digest,
      entry: o.entry,
      purpose: use.purpose.trim(),
      trigger: use.trigger?.trim() ?? null,
    })),
  ]
  const duplicate = new Set(programNeeds.map(programUseKey)).size !== programNeeds.length
  const extra = chosen.map((o) => ({
    url: o.url,
    name: o.name,
    descriptor_digest: o.descriptor_digest,
    purpose: additional[optionKey(o)][0].purpose.trim(),
  }))
  const stale = extra.length + picked.length !== Object.keys(additional).length
  const invalid =
    (hasChoice && (!classification_revision || !v || !!classificationIssue(assignment, v, true))) ||
    stale ||
    programNeeds.length > 30 ||
    adoptions.length > 30 ||
    duplicate ||
    programNeeds.some((p) => !p.purpose || p.trigger === '') ||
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
          ...(hasChoice && classification_revision
            ? { classification: { classification_revision, service_industries, specialties } }
            : {}),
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
          options={options}
          candidate={{
            ...item,
            requirements: [...declared, ...extra],
            program_requirements: programNeeds,
            version: version ?? newVersion.trim(),
            description: item.description ?? description.trim(),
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
              <textarea
                required
                maxLength={1000}
                name="description"
                rows={2}
                className={input}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>
          )}
          {version ? (
            <p>
              {c('version')} · {version}
            </p>
          ) : (
            <label className="block">
              {c('version')}
              <input
                required
                name="version"
                maxLength={50}
                className={input}
                value={newVersion}
                onChange={(e) => setNewVersion(e.target.value)}
              />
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
                  Object.hasOwn(old, key) ? old : { ...old, [key]: [{ purpose, source }] },
                )
              }
            />
          )}
          <div className="min-w-0 space-y-2 rounded-lg border p-3">
            <p className="font-medium">{t('classify')}</p>
            <p>{t('privateScope')}</p>
            {v ? (
              <SpecialtyPicker
                vocabulary={v}
                value={assignment}
                set={(patch) => choose({ ...assignment, ...patch })}
              />
            ) : (
              vocabulary.isError && <p role="alert">{labels('unavailable')}</p>
            )}
            {hasChoice && (
              <Button type="button" variant="outline" onClick={() => choose(selection(null))}>
                {t('omit')}
              </Button>
            )}
            {(vocabulary.isError ||
              (v && hasChoice && classificationIssue(assignment, v, true))) && (
              <Button type="button" variant="outline" onClick={() => void vocabulary.refetch()}>
                {labels('reload')}
              </Button>
            )}
          </div>
          <OperationRequirements declared={declared} options={options} />
          <SkillPrograms needs={required} status={item.program_status} />
          <ManualChoices choices={choices} additional={additional} set={set} />
          <ManualChoices choices={programs} additional={additional} set={set} />
          {duplicate && <p role="alert">{t('duplicateUse')}</p>}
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
