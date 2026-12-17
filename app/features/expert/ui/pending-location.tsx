'use client'

import { useFormatter, useTranslations } from 'next-intl'
import Link from 'next/link'
import { z } from 'zod'

import { ResourceDecisionReceipt } from '@/components/workbench/resource-permissions'
import { PendingConnectorAction } from '@/components/workbench/capability-action-card'
import type { Review } from '@/contracts/workbench-v2'
import { useWorkbench } from '@/lib/workbench/context'
import {
  ConversationEventsProvider,
  useConversationEvents,
} from '@/lib/workbench/conversation-events'
import { routes } from '@/lib/workbench/routes'
import { useInteractionAnswer } from '@/lib/workbench/interaction-answer'
import { useReview, useRun } from '../api/run'
import { tokenOf } from '../model/run'
import { ExpertRunScreen } from './expert-run-screen'
import { CancellationReceipt } from './cancellation-receipt'
import { ReviewPanel } from './review-panel'

type Place = { conversation: string; project: string | null; request: string }

// Never substitute another open request, even in the same conversation.
export function PendingLocation({ conversation, project, request }: Place) {
  const { locale } = useWorkbench()
  const t = useTranslations('shell.pending')
  const format = useFormatter()
  const business = useTranslations('capabilities')
  const native = useTranslations('nativeApproval')
  const valid = z.uuid().safeParse(request).success
  const result = useReview(valid ? request : null)
  const item = result.data
  const back = project
    ? routes.projectConversation(locale, project, conversation)
    : routes.chat(locale, conversation)
  if (valid && result.isPending)
    return (
      <p role="status" className="p-5">
        {t('title')}
      </p>
    )
  if (
    !valid ||
    result.isError ||
    !item ||
    item.interaction_id !== request ||
    item.where.conversation.id !== conversation ||
    (item.where.project?.id ?? null) !== project
  ) {
    return (
      <section role="alert" className="space-y-3 p-5">
        <p>{t('missing')}</p>
        <Link className="underline" href={routes.home(locale)}>
          {t('home')}
        </Link>
      </section>
    )
  }
  const task = item.where.task
  const receipt = item.decision.receipt
  return (
    <section className="flex h-full min-h-0 flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b p-3 text-sm">
        <Link className="underline" href={back}>
          {t('back')}
        </Link>
        <span className="min-w-0 truncate">
          {[
            item.where.project?.title,
            item.where.conversation.title,
            task?.question,
            item.where.step?.title ?? item.where.origin?.step_id,
            item.where.origin?.step_version &&
              t('version', { version: item.where.origin.step_version }),
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </header>
      {item.status !== 'pending' ? (
        <div className="overflow-y-auto">
          <div role="status" className="space-y-2 p-5">
            <h2>
              {receipt?.kind === 'business'
                ? business('businessTitle')
                : receipt?.kind === 'codex'
                  ? native('receipt')
                  : item.status === 'cancelled' || item.status === 'expired'
                    ? t(item.status)
                    : t(item.decision.decided ? 'done' : 'closed')}
            </h2>
            {receipt?.kind === 'business' && (
              <>
                <p>{business(`state.${receipt.status}`)}</p>
                <p className="text-xs break-all">
                  {business('operationId', { id: receipt.call_id })}
                </p>
              </>
            )}
            {receipt?.kind === 'codex' && (
              <p>
                {native(receipt.delivery)}
                {receipt.outcome && <> · {native(receipt.outcome)}</>}
              </p>
            )}
            {item.decision.decided && <p>{item.decision.label ?? item.decision.chosen}</p>}
            {item.decision.at && (
              <time dateTime={item.decision.at}>
                {format.dateTime(new Date(item.decision.at), {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })}
              </time>
            )}
          </div>
          {task && item.kind === 'resource_permission' && item.decision.resource_operation && (
            <ResourceDecisionReceipt
              task={task.id}
              operation={item.decision.resource_operation}
              href={back + '?commission=' + encodeURIComponent(task.id)}
            />
          )}
          {task?.state === 'CANCELLED' && (
            <ClosedTask
              key={task.id}
              task={task.id}
              project={project}
              conversation={conversation}
            />
          )}
        </div>
      ) : (
        <ConversationEventsProvider key={request} conversation={conversation}>
          {task ? (
            <ExpertRunScreen
              task={task.id}
              focus={{ id: request, step: item.where.step?.index ?? null }}
            />
          ) : (
            <TurnRequest review={item} />
          )}
        </ConversationEventsProvider>
      )}
    </section>
  )
}

function ClosedTask({ task, project, conversation }: Omit<Place, 'request'> & { task: string }) {
  const run = useRun(task, 0)
  const sheet = run.data?.task
  if (
    run.isError ||
    run.isPlaceholderData ||
    sheet?.task_id !== task ||
    sheet.session_id !== conversation ||
    sheet.project_id !== project ||
    sheet.state !== 'CANCELLED' ||
    !run.data?.control?.cancellation
  )
    return null
  return <CancellationReceipt receipt={run.data.control.cancellation} steps={run.data.steps} />
}

function TurnRequest({ review }: { review: Review }) {
  const { events } = useConversationEvents()
  const send = useInteractionAnswer(null)
  const pending = review.interaction_id
  const token = tokenOf(events, pending)
  if (review.subject?.connector_call_id)
    return (
      <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:px-6">
        <div className="mx-auto w-full max-w-3xl">
          <PendingConnectorAction
            sessionId={review.where.conversation.id}
            callId={review.subject.connector_call_id}
            interactionId={review.interaction_id}
            digest={review.subject.digest ?? undefined}
          />
        </div>
      </div>
    )
  return (
    <div className="min-h-0 flex-1 overflow-y-auto pt-5">
      <ReviewPanel
        review={review}
        token={token}
        answering={send.isPending}
        failed={send.isError}
        onAnswer={(answer) => {
          if (token)
            send.mutate({
              pending,
              token,
              target_state_version: review.target_state_version,
              subject_digest: review.subject?.digest ?? undefined,
              ...answer,
            })
        }}
      />
    </div>
  )
}
