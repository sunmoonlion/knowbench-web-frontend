'use client'

import { FolderIcon } from 'lucide-react'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'

import { CapabilityPanel } from '@/components/workbench/capability-panel'

import { Composer } from '@/components/workbench/composer'
import { ConversationTitle } from '@/components/workbench/conversation-title'
import { ProjectPicker } from '@/components/workbench/project-picker'
import { WorkSidePanel } from '@/components/workbench/side-panel'
import { Button } from '@/components/ui/button'
import { Marker, MarkerContent } from '@/components/ui/marker'
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from '@/components/ui/message-scroller'
import { useOperationCards } from '@/components/workbench/operation-needs'
import { useConversationEvents } from '@/lib/workbench/conversation-events'
import { useWorkbench } from '@/lib/workbench/context'
import { WorkbenchError } from '@/lib/workbench/http'
import { useProjects } from '@/lib/workbench/queries'
import { routes } from '@/lib/workbench/routes'

import { useWaitingTurn } from '@/lib/workbench/turn-requests'
import { turnControl } from '@/lib/workbench/turn-control'
import { useConversation, useConversationActions } from '@/lib/workbench/conversation'
import { running, thread } from '../model/thread'
import { Turn } from './turn'
import { WorkReviewDialog } from './work-review-dialog'

type Asking = 'project' | 'work' | 'expert' | null

// 聊天页：一问一答。气泡对话；过程收成一行；模型在答的时候可以随时停。
// `cost` 是页面放进输入框下面的东西（花费那行小字）：聊天这个功能不认识别的功能。
export function ChatScreen({
  conversation: id,
  cost,
}: {
  conversation: string
  cost?: React.ReactNode
}) {
  const t = useTranslations('chat')
  const tc = useTranslations('conversation')
  const router = useRouter()
  const { locale } = useWorkbench()
  const { events, state } = useConversationEvents()
  const { cards, panel } = useOperationCards(id, events)
  const conversation = useConversation(id)
  const projects = useProjects()
  const act = useConversationActions(id)
  const control = turnControl(events)
  const waitingTurn = useWaitingTurn(
    id,
    control?.target.request_id ?? '',
    control?.waitingCommand ?? '',
  )
  const dispatchLabel = useTranslations('agentDispatch')
  const stoppedRequest =
    act.stop.data?.request_id === control?.target.request_id && act.stop.isSuccess
  const verifying =
    control?.verify ||
    waitingTurn?.status === 'verification_required' ||
    (stoppedRequest && act.stop.data?.status === 'verification_required')
  const [asking, setAsking] = useState<Asking>(null)

  const [target, setTarget] = useState<string | null>(null)
  const turns = thread(events)
  const live = running(turns)
  const session = conversation.data
  const project = session?.project_id
    ? (projects.data ?? []).find((each) => each.id === session.project_id)
    : undefined
  const failed = [act.say, act.stop, act.rename, act.putInProject].find(
    (each) => each.isError,
  )?.error
  const problem = failed
    ? tc.has(`problem.${(failed as WorkbenchError).code}`)
      ? tc(`problem.${(failed as WorkbenchError).code}`)
      : tc('problem.other')
    : null

  useEffect(() => {
    if (session?.kind === 'work' && session.project_id)
      router.replace(routes.projectConversation(locale, session.project_id, id))
  }, [session, router, locale, id])

  async function picked(projectId: string) {
    const why = asking
    setAsking(null)
    try {
      if (why === 'project') {
        await act.putInProject.mutateAsync(projectId)
        router.replace(routes.projectConversation(locale, projectId, id))
      } else if (why === 'work') setTarget(projectId)
      else if (why === 'expert') {
        router.push(routes.askExpert(locale, projectId, id))
      }
    } catch {
      // 原因显示在输入框上面
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b px-4">
        <ConversationTitle title={session?.title} onRename={(title) => act.rename.mutate(title)} />
        {session ? (
          project ? (
            <Link
              href={routes.project(locale, project.id)}
              className="text-muted-foreground flex min-w-0 items-center gap-1 text-[13px] hover:underline"
            >
              <FolderIcon className="size-3.5" />
              <span className="truncate">{project.title}</span>
            </Link>
          ) : session.project_id === null ? (
            <span className="flex shrink-0 items-center gap-2">
              <span className="text-muted-foreground text-[13px]">{t('noProject')}</span>
              <Button variant="outline" size="xs" onClick={() => setAsking('project')}>
                {t('putInProject')}
              </Button>
            </span>
          ) : null
        ) : null}
        <div className="flex-1" />
        {state === 'offline' ? (
          <span className="text-[13px] text-amber-600">{tc('stream.offline')}</span>
        ) : null}
      </header>

      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <MessageScrollerProvider autoScroll defaultScrollPosition="end">
            <MessageScroller className="flex-1">
              <MessageScrollerViewport>
                <MessageScrollerContent className="mx-auto w-full max-w-3xl px-4 py-6">
                  {turns.length === 0 ? (
                    <Marker className="justify-center">
                      <MarkerContent>
                        {state === 'connecting' ? tc('stream.connecting') : t('empty')}
                      </MarkerContent>
                    </Marker>
                  ) : null}
                  {turns.map((turn, index) => (
                    // 正在答的那一轮顶到上面，回答往下长；都答完了就停在最后
                    <MessageScrollerItem
                      key={turn.key}
                      scrollAnchor={live !== null && index === turns.length - 1}
                    >
                      <Turn turn={turn} operationCards={cards(turn.key)} />
                      {turn.delegations.map(({ project, task }) => (
                        <Link
                          key={task}
                          className="my-2 block text-sm underline"
                          href={
                            routes.askExpert(locale, project, id) +
                            '&formalMatch=' +
                            encodeURIComponent(task)
                          }
                        >
                          {t('linkedExpert', { number: task.slice(0, 8) })}
                        </Link>
                      ))}
                    </MessageScrollerItem>
                  ))}
                </MessageScrollerContent>
              </MessageScrollerViewport>
              <MessageScrollerButton aria-label={t('toEnd')} />
            </MessageScroller>
          </MessageScrollerProvider>

          {waitingTurn?.status === 'version_hold' && !stoppedRequest && (
            <p role="status" className="rounded-lg border px-3 py-2 text-sm">
              {dispatchLabel('waitingVersion')}
            </p>
          )}
          <CapabilityPanel ref={panel} sessionId={id} enableFormalInvocations />
          <Composer
            conversationId={id}
            projectId={session?.project_id}
            revision={session?.state_version}
            busy={live !== null}
            sending={act.say.isPending}
            stopping={!control || control.stopping || act.stop.isPending || stoppedRequest}
            stopCheck={Boolean(!control || verifying)}
            problem={problem}
            onSend={(text, modelChoice, resources) =>
              act.say.mutateAsync({ text, modelChoice, resources })
            }
            onStop={() => {
              if (control) act.stop.mutate(control.target)
            }}
            placeholder={t('placeholder')}
            footer={cost}
          >
            <Button
              variant="outline"
              size="sm"
              disabled={live !== null || act.say.isPending || session?.kind !== 'chat'}
              onClick={() =>
                session?.project_id ? setTarget(session.project_id) : setAsking('work')
              }
            >
              {t('intoWork')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={live !== null || act.say.isPending || session?.kind !== 'chat'}
              onClick={() =>
                session?.project_id
                  ? router.push(routes.askExpert(locale, session.project_id, id))
                  : setAsking('expert')
              }
            >
              {tc('askExpert')}
            </Button>
          </Composer>
        </div>
        {session?.project_id ? (
          // 聊天归属不能充当文件读取许可，历史目录也不传给 Link。
          <WorkSidePanel
            files={[]}
            directory={null}
            live={false}
            fileNotice={
              <div className="space-y-3 p-4 text-sm">
                <p>{t('fileNotice')}</p>
                {project && (
                  <Link className="underline" href={routes.project(locale, project.id)}>
                    {t('openProject')}
                  </Link>
                )}
              </div>
            }
            only={['files']}
          />
        ) : null}
      </div>

      {target && (
        <WorkReviewDialog
          key={id + target}
          id={id}
          project={target}
          onClose={() => setTarget(null)}
        />
      )}
      <ProjectPicker
        open={asking !== null}
        onOpenChange={(open) => !open && setAsking(null)}
        title={t(`pick.${asking ?? 'project'}.title`)}
        description={t(`pick.${asking ?? 'project'}.description`)}
        onPick={(projectId) => void picked(projectId)}
      />
    </div>
  )
}
