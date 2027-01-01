import type { Metadata } from 'next'
import { MaterialReturn } from '@/components/workbench/material-return'
import { PendingLocation } from '@/features/expert'
import { getTranslations } from 'next-intl/server'

import { ConversationView } from './conversation-view'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('shell')
  return { title: t('mode.work'), robots: { index: false, follow: false } }
}

// 项目里的对话：聊天或工作。
export default async function ProjectConversationPage({
  params,
  searchParams,
}: {
  searchParams: Promise<{ interaction?: string | string[]; material_use?: string | string[] }>
  params: Promise<{ project: string; conversation: string }>
}): Promise<React.JSX.Element> {
  const { project, conversation } = await params
  const { interaction, material_use } = await searchParams
  if (material_use !== undefined)
    return <MaterialReturn where={{ project: project, conversation }} />
  if (interaction !== undefined)
    return (
      <PendingLocation
        conversation={conversation}
        project={project}
        request={typeof interaction === 'string' ? interaction : ''}
      />
    )
  return <ConversationView conversation={conversation} project={project} />
}
