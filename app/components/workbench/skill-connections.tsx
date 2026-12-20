'use client'

import { useTranslations } from 'next-intl'
import type { SkillDependency } from '@/lib/workbench/capabilities'

export function SkillConnections({ dependencies }: { dependencies?: SkillDependency[] }) {
  const t = useTranslations('capabilities')
  if (!dependencies?.length) return null
  const ready: SkillDependency[] = []
  const missing: SkillDependency[] = []
  for (const dependency of dependencies) {
    if (dependency.status === 'selected' || dependency.status === 'available')
      ready.push(dependency)
    else missing.push(dependency)
  }
  return (
    <div className="space-y-2 text-sm">
      {missing.length > 0 && (
        <>
          <p>{t('dependencyWhenNeeded')}</p>
          <ConnectionList dependencies={missing} />
        </>
      )}
      {ready.length > 0 && (
        <details>
          <summary className="min-h-11 cursor-pointer py-3">
            {t('dependencyAccounts', { count: ready.length })}
          </summary>
          <ConnectionList dependencies={ready} />
        </details>
      )}
    </div>
  )
}

function ConnectionList({ dependencies }: { dependencies: SkillDependency[] }) {
  const t = useTranslations('capabilities')
  return (
    <ul className="space-y-2">
      {dependencies.map((dependency, index) => (
        <li
          key={`${dependency.service_url}-${dependency.tool_name}-${index}`}
          className="rounded border p-2"
        >
          <p className="break-all">{dependency.tool_name || t('dependencyUnknownTool')}</p>
          {dependency.service_url ? (
            <p className="text-muted-foreground text-xs break-all">{dependency.service_url}</p>
          ) : null}
          <p>
            {t(`origin.${dependency.origin}`)} · {dependency.purpose || t('purposeMissing')}
          </p>
          {dependency.descriptor_digest && (
            <p className="text-muted-foreground text-xs break-all">
              {t('operationPin')} · {dependency.descriptor_digest}
            </p>
          )}
          <p>{t(`dependencyStatus.${dependency.status}`)}</p>
          {dependency.candidates.map((candidate) => (
            <p key={candidate.key} className="text-muted-foreground text-xs break-all">
              {candidate.connection_name} · {candidate.account_label} ·{' '}
              {t.has(`state.${candidate.status}`)
                ? t(`state.${candidate.status}`)
                : candidate.status}
            </p>
          ))}
        </li>
      ))}
    </ul>
  )
}
