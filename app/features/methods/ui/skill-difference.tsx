'use client'

import { useTranslations } from 'next-intl'
import { OperationResources } from '@/components/workbench/operation-caption'
import { LookupTerms } from '@/components/workbench/lookup-evidence'
import { programUseKey, ProgramUse, ProgramIdentity } from '@/components/workbench/skill-programs'
import type * as api from '@/lib/workbench/capabilities'
import { operationIdentity, reviewedOption } from '@/lib/workbench/skill-changes'

type Candidate = api.SkillPage['candidates'][number]
const sameOperation = (a: api.ToolRequirement, b: api.ToolRequirement) =>
  operationIdentity(a) === operationIdentity(b) &&
  a.descriptor_digest === b.descriptor_digest &&
  a.purpose === b.purpose

function Transfer({
  need,
  options,
}: {
  need: api.ToolRequirement
  options: api.DependencyOption[]
}) {
  const t = useTranslations('skillVersions')
  const op = reviewedOption(need, options)
  if (!op)
    return <p className="font-medium text-amber-800 dark:text-amber-300">{t('termsMissing')}</p>
  const fields = op.argument_fields
  return (
    <div className="space-y-1">
      <p className="font-medium">{t('permission.' + op.effect)}</p>
      <LookupTerms scope={op.local ?? op.browser} />
      {fields.length > 0 && <p>{t('transferFields', { fields: fields.join(', ') })}</p>}
      {op.open_arguments && <p>{t('moreFields')}</p>}
      {!op.open_arguments && fields.length === 0 && <p>{t('noFields')}</p>}
      <OperationResources op={op} />
      {!need.descriptor_digest && <p>{t('unpinned')}</p>}
    </div>
  )
}

export function SkillDifference({
  current,
  candidate,
  options,
}: {
  options: api.DependencyOption[]
  current: api.Edition
  candidate: Pick<Candidate, 'files' | 'requirements' | 'scripts' | 'version' | 'description'> & {
    program_requirements?: (api.ProgramNeed | api.EditionProgram)[]
  }
}) {
  const t = useTranslations('skillVersions')
  const prior = current.program_requirements ?? []
  const next = candidate.program_requirements ?? []
  const changed = (
    a: (api.ProgramNeed | api.EditionProgram)[],
    b: (api.ProgramNeed | api.EditionProgram)[],
  ) => a.filter((p) => !b.some((o) => programUseKey(o) === programUseKey(p)))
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
  const scripts = candidate.scripts.filter((path) => files.includes(path))
  const newPrograms = changed(next, prior)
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
        <div key={operationIdentity(r)} className="bg-background space-y-1 rounded-lg border p-3">
          <p>
            {t('added')} · <strong>{r.name}</strong>
          </p>
          {r.purpose && <p>{r.purpose}</p>}
          <p>{t('destination', { service: r.url })}</p>
          <Transfer need={r} options={options} />
          {r.descriptor_digest && <small className="block break-all">{r.descriptor_digest}</small>}
        </div>
      ))}
      {removed.map((r) => (
        <p key={operationIdentity(r)}>
          {t('removed')} {r.name} · {r.url}
          {r.purpose && <span className="block">{r.purpose}</span>}
          {r.descriptor_digest && <small className="block break-all">{r.descriptor_digest}</small>}
        </p>
      ))}
      {[
        ...newPrograms.map((p) => ({ p, action: t('program') })),
        ...changed(prior, next).map((p) => ({ p, action: t('removed') })),
      ].map(({ p, action }) => (
        <div key={action + programUseKey(p)}>
          {action}
          <ProgramUse use={p} />
          <ProgramIdentity pin={p} />
        </div>
      ))}
      {scripts.map((path) => (
        <p key={path}>
          {t('script')} · {path}
        </p>
      ))}
      {(scripts.length > 0 || newPrograms.length > 0) && <p>{t('programAccess')}</p>}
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
