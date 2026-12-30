import type { ConversationEvent } from '@/contracts/workbench-v2'
import { text, turnIdOf, type Item } from './items'

export function withheldStatus(reason: unknown) {
  switch (reason) {
    case 'resource_budget':
      return 'resourceWithheld'
    case 'model_selection_changed':
      return 'modelWithheld'
    case 'engine_unverified':
      return 'engineWithheld'
    case 'history_unavailable':
      return 'historyWithheld'
    default:
      return null
  }
}

// 接收回执和原生事件各有字段名。冲突的标识不能用来更新任何回合。
export function turnThread(payload: Item): string | null | undefined {
  const turn = payload.turn as Item | undefined
  const threads = [
    payload.thread_id,
    payload.threadId,
    turn?.threadId,
    (payload.item as Item | undefined)?.threadId,
    (payload.thread as Item | undefined)?.id,
  ].filter((t) => t != null)
  if (
    threads.some((t) => !text(t).trim() || t !== threads[0]) ||
    (turn?.id != null && payload.turnId != null && turn.id !== payload.turnId)
  )
    return undefined
  return text(threads[0]) || null
}

// Reuse is limited to visible, completed items in an ordinary conversation.
export function personalCodeItems(
  events: readonly ConversationEvent[],
  keyOf: ReturnType<typeof displayTurnKeys>,
) {
  const completed = new Set<string>()
  const blocked = new Set<string>()
  for (const event of events) {
    const turn = keyOf(event)
    if (!turn) continue
    if (event.task_id || event.attempt_id) blocked.add(turn)
    if (event.type === 'turn/completed') {
      if ((event.payload.turn as Item | undefined)?.status === 'completed' && !completed.has(turn))
        completed.add(turn)
      else blocked.add(turn)
    }
  }
  return (event: ConversationEvent, turn: string | null | undefined) =>
    !!turn && completed.has(turn) && !blocked.has(turn) && event.type === 'item/completed'
}

// 旧回执有时只留了回合号。仅展示时允许与同一会话中唯一的原生线程配对。
// 控制操作和文件来源必须使用原始凭据。
export function displayTurnKeys(events: readonly ConversationEvent[]) {
  const threads = new Map<string, string | null>()
  const receipts = new Map<string, number>()
  for (const event of events) {
    const id = turnIdOf(event.payload)
    if (!id) continue
    const key = JSON.stringify([event.session_id, id])
    if (event.type === 'turn/accepted') receipts.set(key, (receipts.get(key) ?? 0) + 1)
    const thread = turnThread(event.payload)
    if (thread) threads.set(key, threads.has(key) && threads.get(key) !== thread ? null : thread)
  }
  return (event: ConversationEvent) => {
    const id = turnIdOf(event.payload)
    let thread = turnThread(event.payload)
    if (thread === undefined) return undefined
    if (!id) return null
    if (thread === null && event.type === 'turn/accepted') {
      const key = JSON.stringify([event.session_id, id])
      if (receipts.get(key) === 1) thread = threads.get(key) ?? null
    }
    return JSON.stringify([event.session_id, thread, id])
  }
}
