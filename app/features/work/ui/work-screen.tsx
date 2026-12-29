'use client'

import { FolderIcon } from 'lucide-react'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'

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
import { CapabilityPanel } from '@/components/workbench/capability-panel'

import { Composer } from '@/components/workbench/composer'
import { ConversationTitle } from '@/components/workbench/conversation-title'
import { ActivityLine } from '@/components/workbench/activity-line'
import { WorkSidePanel, type SideTab } from '@/components/workbench/side-panel'
import { linkOnline } from '@/lib/workbench/project-connection'
import { ConnectComputerLink } from '@/components/workbench/connect-computer'
import { useWorkbench } from '@/lib/workbench/context'
import { useWaitingTurn } from '@/lib/workbench/turn-requests'
import { turnControl } from '@/lib/workbench/turn-control'
import { useConversation, useConversationActions, useWaiting } from '@/lib/workbench/conversation'
import { useOperationCards } from '@/components/workbench/operation-needs'
import { useConversationEvents } from '@/lib/workbench/conversation-events'
import { WorkbenchError } from '@/lib/workbench/http'
import { useMachines, useProjects } from '@/lib/workbench/queries'
import { isBuilt, routes } from '@/lib/workbench/routes'

import { byFile, liveDetail, queuedTaskOf, timeline } from '../model/timeline'
import { TimelineEntry } from './entries'

// 工作页：看它干活，随时插话，要紧的事由你点头。
// 过程时间线在中间，右边是这段对话改了哪些文件。它这会儿在干什么写在时间线末尾的活动行里；
// `cost` 是页面放进输入框下面的东西（花费那行小字）：工作这个功能不认识别的功能。
export function WorkScreen({
  conversation: id,
  cost,
}: {
  conversation: string
  cost?: React.ReactNode
}) {
  const t = useTranslations('work')
  const tc = useTranslations('conversation')
  const router = useRouter()
  const { locale } = useWorkbench()
  const { events, state } = useConversationEvents()
  const { cards, panel } = useOperationCards(id, events)
  const conversation = useConversation(id)
  const waiting = useWaiting(id)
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
  // 专家交回那一行点「打开工作底稿」：右边栏切到那一栏
  const [side, setSide] = useState<{ tab: SideTab; at: number; returnTo?: string } | null>(null)

  const basis = (request: string) => {
    const row = waiting.data?.find((each) => each.id === request)
    return {
      target_state_version: row?.target_state_version,
      subject_digest: row?.subject_digest ?? undefined,
    }
  }
  const line = timeline(events)
  const active = waiting.isError ? [] : (waiting.data ?? [])
  // A second pending request can survive a sibling's reply. The opening event
  // alone cannot establish that either request is still actionable.
  const awaitingReply = line.entries.some((entry) => {
    const request =
      entry.kind === 'approval' ? entry.approval : entry.kind === 'question' ? entry.question : null
    return (
      request?.state === 'pending' && request.token && active.some((row) => row.id === request.id)
    )
  })
  const activity = awaitingReply ? 'approval' : line.live === 'approval' ? null : line.live
  const queued = queuedTaskOf(events)
  const cancellingQueued =
    queued?.task === act.cancelQueuedTask.variables?.task &&
    (act.cancelQueuedTask.isPending || act.cancelQueuedTask.isSuccess)
  const session = conversation.data
  const devices = useMachines(10000, !!session?.environment_id)
  const device = devices.data?.find((d) => d.id === session?.environment_id)
  const project = session?.project_id
    ? (projects.data ?? []).find((each) => each.id === session.project_id)
    : undefined
  const directory = project?.directory ?? session?.project_root ?? null
  const runtimeDriving = session?.wheel === 'runtime'
  const held =
    waitingTurn?.status === 'project_hold' &&
    waitingTurn.project_id &&
    waitingTurn.project_id === session?.project_id
      ? waitingTurn
      : null
  const failed = [act.say, act.stop, act.rename, act.answer].find((each) => each.isError)?.error
  const problem = failed
    ? act.answer.isError
      ? t('approval.failed')
      : tc.has(`problem.${(failed as WorkbenchError).code}`)
        ? tc(`problem.${(failed as WorkbenchError).code}`)
        : tc('problem.other')
    : null
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b px-4">
        <ConversationTitle title={session?.title} onRename={(title) => act.rename.mutate(title)} />
        {project ? (
          <span className="text-muted-foreground flex min-w-0 shrink items-center gap-1 text-[13px]">
            <FolderIcon className="size-3.5 shrink-0" />
            <span className="shrink-0">{project.title}</span>
            <span className="truncate font-mono text-xs" title={t('directory')}>
              {directory}
            </span>
          </span>
        ) : null}
        <div className="flex-1" />
        {/* 顶栏只放慢变的状态：任务占用会话（决定你能不能打字）、连接断了 */}
        {runtimeDriving ? (
          <span role="status" className="shrink-0 text-[13px] font-medium">
            {t('band.running')}
          </span>
        ) : null}
        {state === 'offline' ? (
          <span className="shrink-0 text-[13px] text-amber-600">{tc('stream.offline')}</span>
        ) : null}
      </header>

      {session ? (
        <div className="text-muted-foreground flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-1.5 text-xs">
          <span className="max-w-full truncate" title={device?.device_id ?? undefined}>
            {device
              ? t('changes.device', {
                  name: device.name,
                  id: device.device_id?.slice(-8) ?? device.id.slice(-8),
                })
              : t('changes.unknown')}
          </span>
          {device ? (
            <span>{t(linkOnline(device) ? 'changes.online' : 'changes.offline')}</span>
          ) : null}
          <span>{t(runtimeDriving ? 'changes.runtime' : 'changes.owner')}</span>
          {line.changes.length ? (
            <Button
              variant="link"
              size="xs"
              className="ml-auto sm:hidden"
              onClick={() => setSide({ tab: 'changes', at: Date.now() })}
            >
              {t('changes.open')}
            </Button>
          ) : null}
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <MessageScrollerProvider autoScroll defaultScrollPosition="end">
            <MessageScroller className="flex-1">
              <MessageScrollerViewport>
                <MessageScrollerContent className="mx-auto w-full max-w-3xl gap-3 px-4 py-6">
                  {queued ? (
                    <div role="status" className="rounded-lg border p-3 text-sm">
                      <p className="font-medium">{t('queue.title')}</p>
                      <p className="text-muted-foreground mt-1">{t('queue.reason')}</p>
                      <Button
                        variant="outline"
                        size="sm"
                        className="mt-2 mr-3"
                        disabled={cancellingQueued}
                        onClick={() => {
                          const prior = act.cancelQueuedTask.variables
                          act.cancelQueuedTask.mutate({
                            ...queued,
                            operation_id:
                              prior?.task === queued.task && prior.behind === queued.behind
                                ? prior.operation_id
                                : crypto.randomUUID(),
                          })
                        }}
                      >
                        {t(cancellingQueued ? 'queue.cancelling' : 'queue.cancel')}
                      </Button>
                      {act.cancelQueuedTask.isError &&
                      act.cancelQueuedTask.variables?.task === queued.task ? (
                        <p role="alert" className="text-destructive mt-1">
                          {t('queue.cancelFailed')}
                        </p>
                      ) : null}
                      {session?.project_id ? (
                        <Link
                          href={routes.project(locale, session.project_id)}
                          className="mt-2 inline-block underline underline-offset-3"
                        >
                          {t('queue.openProject')}
                        </Link>
                      ) : null}
                    </div>
                  ) : null}
                  {line.entries.length === 0 && !queued ? (
                    <Marker className="justify-center">
                      <MarkerContent>
                        {state === 'connecting' ? tc('stream.connecting') : t('empty')}
                      </MarkerContent>
                    </Marker>
                  ) : null}
                  {line.entries.map((entry) => (
                    <MessageScrollerItem key={entry.key}>
                      <TimelineEntry
                        entry={entry}
                        directory={directory}
                        waiting={active}
                        answering={act.answer.isPending}
                        onAnswer={(approval, answer) =>
                          act.answer.mutate({
                            ...basis(approval.id),
                            pending: approval.id,
                            token: approval.token,
                            decision: answer.decision,
                            answer: answer.answer,
                          })
                        }
                        onReviewFiles={
                          session?.environment_id
                            ? (id) =>
                                setSide({
                                  tab: 'files',
                                  at: Date.now(),
                                  returnTo: id ? 'change-' + id : undefined,
                                })
                            : undefined
                        }
                        onOpenDossier={() => setSide({ tab: 'dossier', at: Date.now() })}
                        onQuestion={(answer) =>
                          act.answer.mutate({
                            ...basis(answer.id),
                            pending: answer.id,
                            token: answer.token,
                            decision: answer.decision,
                            answer: answer.answer,
                          })
                        }
                      />
                      {entry.kind === 'user' && cards(entry.requestId)}
                    </MessageScrollerItem>
                  ))}
                  {activity !== null ? (
                    <MessageScrollerItem key="live">
                      <ActivityLine activity={activity} detail={liveDetail(line)} />
                    </MessageScrollerItem>
                  ) : null}
                </MessageScrollerContent>
              </MessageScrollerViewport>
              <MessageScrollerButton aria-label={t('toEnd')} />
            </MessageScroller>
          </MessageScrollerProvider>

          {held?.project_id && (
            <p role="status" className="rounded-lg border px-3 py-2 text-sm">
              {dispatchLabel('projectBusy')}{' '}
              <Link
                className="underline underline-offset-2"
                href={
                  held.blocking_session
                    ? routes.projectConversation(locale, held.project_id, held.blocking_session)
                    : routes.project(locale, held.project_id)
                }
              >
                {dispatchLabel(held.blocking_session ? 'openHolder' : 'openProject')}
              </Link>
            </p>
          )}
          {waitingTurn?.status === 'device_hold' && !stoppedRequest && (
            <p role="status" className="rounded-lg border px-3 py-2 text-sm">
              {dispatchLabel('waitingDevice')} <ConnectComputerLink className="ml-2" />
            </p>
          )}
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
            busy={line.live !== null}
            sending={act.say.isPending}
            stopping={Boolean(control?.stopping || act.stop.isPending || stoppedRequest)}
            stopCheck={Boolean((!control && !awaitingReply) || verifying)}
            problem={problem}
            onSend={(text, modelChoice, resources) =>
              act.say.mutateAsync({ text, modelChoice, resources })
            }
            onStop={control ? () => act.stop.mutate(control.target) : undefined}
            placeholder={t('placeholder')}
            disabledReason={
              runtimeDriving ? t('taskBusy') : held ? dispatchLabel('projectBusy') : null
            }
            footer={cost}
          >
            <Button
              variant="outline"
              size="sm"
              disabled={
                line.live !== null ||
                runtimeDriving ||
                !session?.project_id ||
                !isBuilt('askExpert')
              }
              title={isBuilt('askExpert') ? undefined : tc('notBuilt')}
              onClick={() =>
                session?.project_id && router.push(routes.askExpert(locale, session.project_id, id))
              }
            >
              {tc('askExpert')}
            </Button>
          </Composer>
        </div>
        <WorkSidePanel
          returnToChange
          files={byFile(line.changes)}
          directory={directory}
          live={state === 'live'}
          environment={session?.environment_id ?? null}
          conversation={id}
          request={side}
        />
      </div>
    </div>
  )
}
