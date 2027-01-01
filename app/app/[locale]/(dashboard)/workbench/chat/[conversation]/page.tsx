import type { Metadata } from 'next'
import { MaterialReturn } from '@/components/workbench/material-return'
import { PendingLocation } from '@/features/expert'
import { getTranslations } from 'next-intl/server'

import { ChatScreen } from '@/features/chat'
import { CostLine } from '@/features/usage'
import { ConversationEventsProvider } from '@/lib/workbench/conversation-events'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('shell')
  return { title: t('mode.chat'), robots: { index: false, follow: false } }
}

// 不属于项目的聊天。页面只把功能拼起来：对话、花费各是各的。
export default async function ChatPage({
  params,
  searchParams,
}: {
  searchParams: Promise<{ interaction?: string | string[]; material_use?: string | string[] }>
  params: Promise<{ conversation: string }>
}): Promise<React.JSX.Element> {
  const { conversation } = await params
  const { interaction, material_use } = await searchParams
  if (material_use !== undefined) return <MaterialReturn where={{ project: null, conversation }} />
  if (interaction !== undefined)
    return (
      <PendingLocation
        conversation={conversation}
        project={null}
        request={typeof interaction === 'string' ? interaction : ''}
      />
    )
  return (
    <ConversationEventsProvider conversation={conversation}>
      <ChatScreen conversation={conversation} cost={<CostLine conversation={conversation} />} />
    </ConversationEventsProvider>
  )
}
