import { useTranslations } from 'next-intl'

import type { AgentAssignment } from '@/lib/workbench/agent-dispatch'

export function AgentDetails({ assignment }: { assignment?: AgentAssignment }) {
  const t = useTranslations('agentDispatch')
  if (!assignment) return null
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
