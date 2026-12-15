import { useTranslations } from 'next-intl'

import type { AttemptDispatch } from '@/lib/workbench/agent-dispatch'

export function AgentDetails({ assignment }: { assignment?: AttemptDispatch }) {
  const t = useTranslations('agentDispatch')
  if (!assignment) return null
  if (assignment.ai_role === 'not_required')
    return <p className="text-muted-foreground text-xs leading-5">{t('program')}</p>
  return (
    <details className="text-muted-foreground text-xs leading-5">
      <summary className="hover:text-foreground cursor-pointer">{t('details')}</summary>
      <p>
        {t('description', {
          version: assignment.definition_version,
          role: t(`role.${assignment.ai_role}`),
          roleVersion: assignment.role_version,
        })}
      </p>
      <p>{t(assignment.human_role === 'session_owner' ? 'owner' : 'automatic')}</p>
      {assignment.role_phase && <p>{t(`phase.${assignment.role_phase}`)}</p>}
    </details>
  )
}
