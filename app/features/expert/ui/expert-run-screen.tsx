'use client'

import { ConditionHistory } from './condition-history'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { PendingConnectorAction } from '@/components/workbench/capability-action-card'
import { RunUsage } from '@/components/workbench/resource-history'
import { ResourcePermissions } from '@/components/workbench/resource-permissions'
import { CapabilityPanel } from '@/components/workbench/capability-panel'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useTaskPermissions } from '@/components/workbench/task-permissions'
import { WorkSidePanel } from '@/components/workbench/side-panel'
import { TaskDataPanel } from '@/components/workbench/task-data-panel'
import { taskAssignments } from '@/lib/workbench/agent-dispatch'
import { useConversationEvents } from '@/lib/workbench/conversation-events'
import { useTaskData } from '@/lib/workbench/task-data'
import { useWorkbench } from '@/lib/workbench/context'
import { byFile, taskFileChanges } from '@/lib/workbench/timeline'
import { RequestFailure } from '@/components/common/request-failure'
import { useClock } from '@/lib/workbench/use-clock'

import type { StopRequest } from '@/lib/workbench/commission-control'
import { temporaryReadFailure } from '@/lib/workbench/read-receipt'
import { useReview, useRun, useRunActions, useRunStep } from '../api/run'
import { shownStep, tokenOf } from '../model/run'
import { amountText, AttemptHistory, NowStrip, StepDetail, StepRail, TaskPlan } from './parts'
import { CancellationReceipt } from './cancellation-receipt'
import { ReviewPanel } from './review-panel'
import { BusinessApprovals } from './business-approvals'
import { ConnectComputerLink } from '@/components/workbench/connect-computer'
import { ReportRuntimeIssue } from '@/components/workbench/report-runtime-issue'

// 专家处理中。三栏：步骤、这一步的细节、委托单。
// 顶上一直摆着：做到第几步、花了多少、现在在干什么、为什么、没有卡住；随时能停。
export function ExpertRunScreen({
  task,
  focus,
  scope,
}: {
  scope?: { project: string; conversation: string }
  task: string
  focus?: { id: string; step: number | null }
}) {
  const t = useTranslations('expert')
  const callStatus = useTranslations('businessApprovals.state')
  const { events, state } = useConversationEvents()
  const dispatch = taskAssignments(events, task)
  const ta = useTranslations('agentDispatch')
  const models = useTranslations('formalIntake.models')
  const work = useTranslations('work')
  const [sideRequest, showSide] = useState<{ tab: 'changes' | 'permissions'; at: number } | null>(
    null,
  )
  const trigger = 'expert-files-' + task
  const clock = useClock()
  // 每来一条事件就重取一次：步骤的状态、花了多少、现在在干什么都跟着变
  const beat = events.length
  const { user, locale } = useWorkbench()
  const run = useRun(task, beat)
  const data = useTaskData(task, beat)
  const act = useRunActions(task)
  const [picked, setPicked] = useState<number | null>(focus?.step ?? null)
  const [confirming, setConfirming] = useState<(StopRequest & { task: string }) | null>(null)

  const shown = shownStep(run.data, picked)
  const detail = useRunStep(task, shown, beat)
  const pending = focus?.id ?? run.data?.task.active_interaction_id ?? null
  const review = useReview(pending)
  const permissions = useTaskPermissions(
    task,
    events
      .filter(
        (e) =>
          e.task_id === task &&
          (e.type.startsWith('approval/') ||
            e.type === 'interaction/consumed' ||
            e.type === 'turn/completed' ||
            e.type === 'task/transition'),
      )
      .at(-1)?.cursor ?? 0,
  )
  const nativeText = useTranslations('nativeApproval')

  if (!run.data) {
    if (run.isError) return <RequestFailure error={run.error} retry={() => void run.refetch()} />
    return <p className="text-muted-foreground p-6 text-sm">{t('loading')}</p>
  }
  const { task: sheet, now, position, steps } = run.data
  if (
    scope &&
    (sheet.task_id !== task ||
      sheet.session_id !== scope.conversation ||
      sheet.project_id !== scope.project)
  ) {
    return <RequestFailure error={run.error ?? { status: 404 }} retry={() => void run.refetch()} />
  }
  if (run.isError) {
    return (
      <div className="space-y-2 p-4 text-sm wrap-anywhere">
        <RequestFailure error={run.error} retry={() => void run.refetch()} />
        {temporaryReadFailure(run.error) && sheet.task_id === task && (
          <p role="status">
            {t('band.lastReceipt', {
              id: sheet.task_id,
              state: sheet.state_word ?? t('band.unverifiedState'),
              time: new Date(run.dataUpdatedAt).toLocaleString(locale),
            })}
          </p>
        )}
      </div>
    )
  }
  const changes =
    sheet.task_id !== task
      ? []
      : taskFileChanges(events, task, sheet.session_id, run.data.file_origins)
  const control = sheet.task_id === task ? run.data.control : undefined
  const receipt = sheet.state === 'CANCELLED' ? control?.cancellation : undefined
  const paused = sheet.task_id === task && !!run.data.control?.paused
  const busy = act.schedule.isPending
  const holding = paused || busy
  const scheduleAction = paused ? 'resume' : 'pause'
  const failed =
    act.schedule.isError &&
    act.schedule.variables?.snapshot === control?.snapshot &&
    act.schedule.variables?.revision === control?.revision
  const held =
    holding &&
    (run.data.control?.held_interactions?.includes(pending ?? '') ||
      !(
        review.data?.kind === 'question' ||
        (review.data?.kind === 'input' && !review.data.pending.options.length)
      ))
  const waiting = sheet.state === 'WAITING'
  // 操作权看任务状态。机器断开、实时快照暂缺时仍须能取消。
  const live = ['RECEIVED', 'VALIDATING', 'QUEUED', 'RUNNING', 'WAITING'].includes(sheet.state)
  const offline = waiting && sheet.waiting_reason === 'ENVIRONMENT'
  const supplying = now?.doing.code === 'supplying'
  // 点了停止、那一轮还没收住：顶上马上说「正在停下」，按钮不再能点，免得以为没点上
  const stopping =
    live &&
    (sheet.cancel_requested === true ||
      (act.stop.variables?.snapshot === control?.snapshot &&
        (act.stop.isSuccess || act.stop.isPending)))
  const matches =
    !!confirming &&
    confirming.task === task &&
    confirming.revision === control?.revision &&
    confirming.snapshot === control.snapshot
  // 审查面摆在停住的那一步下面；看别的步骤时不摆
  const reviewHere =
    !review.isError &&
    review.data?.interaction_id === pending &&
    review.data.where.task?.id === task &&
    review.data.status === 'pending' &&
    ((!position && !review.data.where.step) ||
      shown === (review.data.where.step?.index ?? position?.step ?? null))

  return (
    <div className="@container/run flex h-full min-h-0 min-w-0 flex-col overflow-y-auto">
      <CapabilityPanel
        task={task}
        sessionId={sheet.session_id}
        held={run.data.control?.held_interactions}
      />
      <header className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b px-4 py-2 text-sm">
        <span className="w-full min-w-0 truncate font-medium sm:w-auto sm:flex-1">
          {stopping
            ? t('band.stopping')
            : busy
              ? t(
                  act.schedule.variables?.action === 'pause'
                    ? 'schedule.pausing'
                    : 'schedule.resuming',
                )
              : paused
                ? t('schedule.paused')
                : offline
                  ? t('band.offline')
                  : supplying
                    ? t('band.supplying')
                    : waiting
                      ? t('band.waiting')
                      : sheet.state === 'RECEIVED'
                        ? t('band.queued')
                        : live
                          ? t('band.running', { name: sheet.expert.name })
                          : (sheet.state_word ?? sheet.expert.name)}
        </span>
        {position ? (
          <span className="text-muted-foreground order-last w-full truncate sm:order-none sm:w-auto sm:max-w-64">
            {t('band.position', { step: position.step, of: position.of, title: position.title })}
          </span>
        ) : null}
        <span className="shrink-0 tabular-nums" data-testid="run-spent">
          {sheet.budget.spent === null ? (
            t('band.unverified')
          ) : (
            <>
              {t('band.spent', { amount: amountText(sheet.budget.spent, sheet.budget.currency) })}
              <span className="text-muted-foreground ml-1 text-xs">{t('band.estimated')}</span>
            </>
          )}
        </span>
        <Button
          variant="ghost"
          size="sm"
          className="sm:hidden"
          onClick={() => showSide({ tab: 'permissions', at: Date.now() })}
        >
          {permissions.page
            ? nativeText('active', { count: permissions.page.count })
            : nativeText('receipt')}
        </Button>
        {changes.length > 0 && (
          <Button
            id={trigger}
            type="button"
            variant="link"
            size="xs"
            className="sm:hidden"
            onClick={() => showSide({ tab: 'changes', at: Date.now() })}
          >
            {work('changes.open')}
          </Button>
        )}
        <ReportRuntimeIssue key={task} task={task} />
        {live && (
          <Button
            size="sm"
            variant="outline"
            disabled={!control || busy || stopping || !!confirming}
            onClick={() => {
              if (!control) return
              const body =
                failed && act.schedule.variables && act.schedule.variables.action === scheduleAction
                  ? act.schedule.variables
                  : {
                      action: scheduleAction as 'pause' | 'resume',
                      snapshot: control.snapshot,
                      revision: control.revision,
                      operation_id: crypto.randomUUID(),
                    }
              act.schedule.mutate(body)
            }}
          >
            {t(paused ? 'schedule.resume' : 'schedule.pause')}
          </Button>
        )}
        {live ? (
          <Button
            className="shrink-0"
            variant="destructive"
            size="sm"
            disabled={stopping || !control || busy}
            onClick={() => {
              if (control) {
                act.stop.reset()
                setConfirming({
                  task,
                  action: 'cancel',
                  operation_id: crypto.randomUUID(),
                  revision: control.revision,
                  snapshot: control.snapshot,
                })
              }
            }}
          >
            {t(stopping ? 'stop.stopping' : 'stop.button')}
          </Button>
        ) : null}
      </header>
      {(sheet.budget.availability_pending ||
        sheet.budget.left !== null ||
        Number(sheet.budget.reserved) > 0) && (
        <p className="border-b px-4 py-2 text-sm wrap-anywhere">
          {sheet.budget.limit &&
            t('band.limit', { amount: sheet.budget.limit, currency: sheet.budget.currency })}{' '}
          {t('band.reserved', { amount: sheet.budget.reserved, currency: sheet.budget.currency })}{' '}
          {sheet.budget.availability_pending
            ? t('band.availabilityPending')
            : sheet.budget.left !== null &&
              t('band.available', { amount: sheet.budget.left, currency: sheet.budget.currency })}
        </p>
      )}
      {failed && live && (
        <p role="alert" className="border-b px-4 py-2 text-sm">
          {t('schedule.failed')}
        </p>
      )}
      {live && paused && (
        <div className="border-b px-4 py-2 text-sm" role="status">
          <p>
            {act.answer.isSuccess &&
            act.answer.data?.paused &&
            act.answer.data.control_revision === control?.revision
              ? t('schedule.saved')
              : t('schedule.help')}
          </p>
          {control?.native_turn && <p>{t(`schedule.turn.${control.native_turn}`)}</p>}
          {control?.fees_pending && <p>{t('stop.feesPending')}</p>}
          {control?.active_calls?.map((c) => (
            <p key={c.id}>
              {t('stop.call', { id: c.id.slice(0, 8) })} · {callStatus(c.status)}
            </p>
          ))}
        </div>
      )}
      {live && !!control?.invalid_answers?.length && (
        <p role="status" className="border-b px-4 py-2 text-sm">
          {t('schedule.invalid', { count: control.invalid_answers.length })}
        </p>
      )}
      {offline && !stopping && (
        <p role="status" className="shrink-0 border-b px-4 py-2 text-sm">
          {t('band.connectionHelp')} <ConnectComputerLink className="ml-2" />
        </p>
      )}

      {live && dispatch.paused ? (
        <p role="status" className="border-b px-4 py-2 text-sm">
          {ta('paused')}
        </p>
      ) : now && !paused ? (
        <NowStrip now={now} clock={clock} />
      ) : null}
      <TaskPlan plan={sheet.plan} live={live} />
      {sheet.chosen_data?.length ? (
        <p
          className="text-muted-foreground shrink-0 truncate border-b px-4 py-1.5 text-xs"
          data-testid="run-data"
        >
          {t('band.data', {
            names: sheet.chosen_data
              .map((each) => t('band.dataItem', { name: each.name, source: each.source }))
              .join(' · '),
          })}
        </p>
      ) : null}

      <div className="flex min-h-64 flex-1 flex-col @min-[40rem]/run:min-h-48 @min-[40rem]/run:flex-row">
        {steps.length > 0 && <StepRail steps={steps} shown={shown} onPick={setPicked} />}
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto">
          {sheet.task_id === task && (
            <>
              {sheet.confirmed_models?.length ? (
                <details className="mx-3 my-2 rounded-md border px-3 py-2 text-sm [overflow-wrap:anywhere]">
                  <summary className="cursor-pointer py-1 font-medium">
                    {models('confirmed')}
                  </summary>
                  <ul className="space-y-1">
                    {sheet.confirmed_models.map((item) => (
                      <li key={item.role}>
                        {models(item.role)} v{item.role_version} · {models(item.source)} ·{' '}
                        {item.model} · {item.provider} · {item.connection_name} ·{' '}
                        {item.account_suffix} · v{item.revision}
                      </li>
                    ))}
                  </ul>
                  <p>{models('attempts')}</p>
                </details>
              ) : null}
              <ConditionHistory events={events} session={sheet.session_id} task={task} />
              <ResourcePermissions task={task} shown={shown} />
              {user?.actorId && (
                <RunUsage key={user.actorId + task} owner={user.actorId} task={task} />
              )}
            </>
          )}
          {receipt && <CancellationReceipt receipt={receipt} steps={steps} />}
          {sheet.expert.id === 'formal-expert' && sheet.task_id === task && (
            <BusinessApprovals
              key={task + '-' + user?.actorId}
              task={task}
              session={sheet.session_id}
              live={live}
            />
          )}
          {data.isError && !data.data ? (
            <RequestFailure error={data.error} retry={() => void data.refetch()} />
          ) : data.data ? (
            <TaskDataPanel
              key={task}
              revision={run.data.control?.revision}
              task={task}
              data={data.data}
              read={data}
              paused={paused}
            />
          ) : null}
          {steps.length === 0 && sheet.task_id === task ? (
            <AttemptHistory
              events={events}
              assignments={dispatch.attempts}
              session={sheet.session_id}
            />
          ) : (
            <StepDetail
              assignments={dispatch.attempts}
              step={detail.data ?? steps.find((step) => step.index === shown)}
              loading={shown !== null && detail.isPending}
            />
          )}
          {reviewHere && review.data?.subject?.connector_call_id ? (
            <PendingConnectorAction
              held={held}
              sessionId={sheet.session_id}
              callId={review.data.subject.connector_call_id}
              interactionId={review.data.interaction_id}
              digest={review.data.subject.digest ?? undefined}
            />
          ) : reviewHere && review.data && review.data.kind !== 'resource_permission' ? (
            <ReviewPanel
              held={held}
              key={review.data.interaction_id}
              review={review.data}
              token={pending ? tokenOf(events, pending) : null}
              answering={act.answer.isPending}
              failed={act.answer.isError}
              onAnswer={(answer) => {
                const token = pending ? tokenOf(events, pending) : null
                if (pending && token)
                  act.answer.mutate({
                    pending,
                    token,
                    target_state_version: review.data?.target_state_version,
                    subject_digest: review.data?.subject?.digest ?? undefined,
                    ...answer,
                  })
              }}
            />
          ) : null}
        </div>
        <WorkSidePanel
          attemptTrigger={trigger}
          key={task}
          permissions={permissions}
          request={sideRequest}
          files={byFile(changes)}
          directory={null}
          live={state === 'live'}
        />
      </div>

      <Dialog
        open={confirming?.task === task && live}
        onOpenChange={(open) => {
          if (!open) setConfirming(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('stop.title')}</DialogTitle>
            <DialogDescription>{t('stop.body')}</DialogDescription>
          </DialogHeader>
          {!matches || act.stop.isError ? (
            <p role="alert" className="text-destructive text-sm">
              {t(matches ? 'stop.failed' : 'stop.changed')}
            </p>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(null)}>
              {t('stop.cancel')}
            </Button>
            <Button
              variant="destructive"
              disabled={act.stop.isPending || !matches}
              onClick={() => {
                if (confirming && matches) {
                  const { action, operation_id, revision, snapshot } = confirming
                  act.stop.mutate(
                    { action, operation_id, revision, snapshot },
                    { onSuccess: () => setConfirming(null) },
                  )
                }
              }}
            >
              {t('stop.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
