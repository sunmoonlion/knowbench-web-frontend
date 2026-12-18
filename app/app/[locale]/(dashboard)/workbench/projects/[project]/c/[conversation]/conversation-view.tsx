'use client'

import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { useWorkbench } from '@/lib/workbench/context'
import { routes } from '@/lib/workbench/routes'
import { useTranslations } from 'next-intl'

import { ChatScreen } from '@/features/chat'
import { CommissionView } from '@/features/expert'
import { CostLine } from '@/features/usage'
import { WorkScreen } from '@/features/work'
import { useConversation } from '@/lib/workbench/conversation'
import {
  ConversationEventsProvider,
  useConversationEvents,
} from '@/lib/workbench/conversation-events'

const TURNING = new Set(['wheel/handover', 'wheel/return', 'task/state'])

// 项目里的一段对话。恢复原类型，专家会话完成后仍保留委托和交付。
export function ConversationView({
  conversation,
  project,
}: {
  conversation: string
  project: string
}) {
  if (useSearchParams().has('resource'))
    return <CommissionView project={project} conversation={conversation} />
  return <Conversation project={project} conversation={conversation} />
}

function Conversation({ project, conversation }: { project: string; conversation: string }) {
  const t = useTranslations('chat')
  const tc = useTranslations('commission')
  const { locale, user } = useWorkbench()
  const explicit = useSearchParams().has('commission')
  const found = useConversation(conversation)
  if (found.isPending) return <p>{t('opening')}</p>
  if (
    !found.data ||
    found.isError ||
    found.data.project_id !== project ||
    (explicit && found.data.kind !== 'expert')
  )
    return (
      <div role="alert" className="p-4">
        <p>{t('unavailable')}</p>
        <Link href={routes.projects(locale)} className="underline">
          {tc('back')}
        </Link>
      </div>
    )
  return (
    <ConversationEventsProvider key={conversation} conversation={conversation}>
      <ProjectConversation key={user?.actorId} conversation={conversation} />
    </ConversationEventsProvider>
  )
}

function ProjectConversation({ conversation }: { conversation: string }) {
  const found = useConversation(conversation)
  const { events } = useConversationEvents()
  const client = useQueryClient()
  // 交给专家、专家交回：谁在处理变了，重新取一次这段对话
  const turns = events.filter((event) => TURNING.has(event.type)).length
  useEffect(() => {
    if (turns > 0) void client.invalidateQueries({ queryKey: ['workbench', 'conversation'] })
  }, [turns, client])

  const cost = <CostLine conversation={conversation} />
  if (found.data?.kind === 'expert' && found.data.project_id) {
    return (
      <CommissionView
        cost={cost}
        key={conversation}
        project={found.data.project_id}
        conversation={conversation}
      />
    )
  }
  if (found.data?.kind === 'chat') {
    return <ChatScreen conversation={conversation} cost={cost} />
  }
  // 还没取到是哪一种的时候先按工作页摆：项目里的对话多数是工作
  return <WorkScreen conversation={conversation} cost={cost} />
}
