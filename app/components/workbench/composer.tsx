'use client'

import { ArrowUpIcon, SquareIcon } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useMessageResources } from './message-resources'
import type { MessageResources } from '@/lib/workbench/message-resources'
import { useTurnModel } from './turn-model'
import type { TurnChoice } from '@/contracts/turn-models'
import { useConversationDraft } from '@/lib/workbench/drafts'

import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

// 输入框。模型在答的时候，发送钮变成停止钮：随时能停。
export function Composer({
  conversationId,
  projectId,
  revision,
  busy,
  sending,
  stopping,
  stopCheck,
  problem,
  onSend,
  onStop,
  children,
  placeholder,
  disabledReason = null,
  footer = null,
}: {
  conversationId: string
  revision?: number
  projectId?: string | null
  busy: boolean
  sending: boolean
  stopping: boolean
  stopCheck?: boolean
  problem: string | null
  onSend: (text: string, choice: TurnChoice, resources: MessageResources) => Promise<unknown>
  onStop?: () => void
  children?: React.ReactNode
  placeholder: string
  // 不能说话的时候（专家正在处理）：输入框禁用，这里写原因
  disabledReason?: string | null
  // 输入框下面那行小字的左半边（花费）；右半边是固定的提示
  footer?: React.ReactNode
}) {
  const t = useTranslations('conversation')
  const { draft, setDraft, clearIfUnchanged } = useConversationDraft(conversationId)
  const model = useTurnModel(
    !busy && !disabledReason ? { session: conversationId, project: projectId, revision } : null,
    sending,
  )
  const resources = useMessageResources(conversationId, !busy && !disabledReason, sending)
  const ready =
    !resources.invalid &&
    !!model.choice &&
    draft.trim().length > 0 &&
    !busy &&
    !sending &&
    disabledReason === null

  async function send() {
    if (!ready || !model.choice) return
    const text = draft.trim()
    try {
      await onSend(text, model.choice, resources.value)
      resources.clear()
      model.clear()
      clearIfUnchanged()
    } catch {
      void resources.refresh()
      model.refresh()
      // 没发出去：话留在输入框里，原因由上面显示
    }
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-4">
      {/* A pending request can still be withdrawn while its delivery is in doubt. */}
      {busy && (stopping || stopCheck) && disabledReason === null ? (
        <p role="status" className="text-muted-foreground mb-2 text-sm">
          {t(stopCheck ? 'composer.stopCheck' : 'composer.stopPending')}
        </p>
      ) : null}
      {problem ? (
        <p role="alert" className="text-destructive mb-2 text-[13px]">
          {problem}
        </p>
      ) : null}
      <div className="bg-background focus-within:border-ring rounded-2xl border p-2 shadow-xs">
        <Textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              void send()
            }
          }}
          rows={2}
          aria-label={t('composer.label')}
          placeholder={disabledReason ?? placeholder}
          disabled={disabledReason !== null}
          className="max-h-[40vh] min-h-12 resize-none border-0 bg-transparent px-2 shadow-none focus-visible:ring-0 dark:bg-transparent"
        />
        {model.view}
        {resources.view}
        <div className="flex items-center gap-2 px-1 pt-1">
          {children}
          <div className="flex-1" />
          {busy && disabledReason === null ? (
            <Button
              type="button"
              size="icon"
              variant="destructive"
              onClick={onStop}
              disabled={stopping || !onStop}
              aria-label={t('composer.stop')}
              title={t('composer.stop')}
            >
              <SquareIcon className="fill-current" />
            </Button>
          ) : (
            <Button
              type="button"
              size="icon"
              onClick={() => void send()}
              disabled={!ready}
              aria-label={t('composer.send')}
              title={t('composer.send')}
            >
              <ArrowUpIcon />
            </Button>
          )}
        </div>
      </div>
      <div
        className={cn(
          'text-muted-foreground mt-1.5 flex items-center gap-3 text-xs',
          footer ? 'justify-between' : 'justify-center',
        )}
      >
        {footer}
        <p className="truncate">{t('composer.hint')}</p>
      </div>
    </div>
  )
}
