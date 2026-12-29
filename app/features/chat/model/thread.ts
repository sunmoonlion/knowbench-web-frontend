// 事件 → 聊天页上要显示的东西。纯函数，不取数、不渲染。
// 一轮：用户的一句话，模型在回答之前做的事（查数据、读文件、顺口说的话），最后的回答。
import { recordedMode, type ResourceMode } from '@/lib/workbench/message-resources'
import { displayTurnKeys, personalCodeItems } from '@/lib/workbench/turn-identity'
import { z } from 'zod'
import { turnAssignments, type AgentAssignment } from '@/lib/workbench/agent-dispatch'
import type { ConversationEvent } from '@/contracts/workbench-v2'
import {
  commandStep,
  toolStep,
  text,
  turnIdOf,
  type CommandStep,
  type ToolStep,
  type Item,
} from '@/lib/workbench/items'

export type SaidStep = { kind: 'said'; id: string; text: string }

export type Step = ToolStep | CommandStep | SaidStep

export type TurnStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'interrupted'
  | 'failed'
  | 'modelWithheld'
  | 'resourceWithheld'

// 模型这会儿在干什么。只在这一轮还在跑的时候有
export type Activity = 'waiting' | 'thinking' | 'tool' | 'file' | 'writing'

export type TurnView = {
  resourceMode?: ResourceMode
  continuation?: boolean
  emptyReply?: boolean
  assignment?: AgentAssignment
  key: string
  sourceEvent: string
  delegations: { project: string; task: string }[]
  turnId: string | null
  text: string
  at: string
  steps: Step[]
  answer: { id: string; text: string; personal: boolean } | null
  status: TurnStatus
  activity: Activity | null
}

export function thread(events: readonly ConversationEvent[]): TurnView[] {
  const turns: TurnView[] = []
  const assignments = turnAssignments(events)
  const keyOf = displayTurnKeys(events)
  const personalCode = personalCodeItems(events, keyOf)
  const accepted = new Map<string, ConversationEvent | null>()
  const sources = new Map<string, TurnView | null>()
  for (const event of events) {
    if (event.type !== 'turn/accepted') continue
    const id = text(event.payload.request_id)
    accepted.set(id, accepted.has(id) ? null : event)
  }

  // 回答之后又做了别的事：那句话就不是最后的回答，退回成顺口说的话
  const demote = (turn: TurnView) => {
    if (turn.answer === null) return
    turn.steps.push({ kind: 'said', id: turn.answer.id, text: turn.answer.text })
    turn.answer = null
  }
  const put = (turn: TurnView, step: Step) => {
    const at = turn.steps.findIndex((each) => each.id === step.id && each.kind === step.kind)
    if (at >= 0) turn.steps[at] = step
    else {
      demote(turn)
      turn.steps.push(step)
    }
  }

  for (const event of events) {
    const payload = event.payload as Item
    if (event.type === 'turn/requested') {
      const receipt = accepted.get(text(payload.request_id))
      const key = receipt && keyOf(receipt)
      const view: TurnView = {
        key: text(payload.request_id) || event.id,
        sourceEvent: event.id,
        delegations: [],
        turnId: receipt && key ? turnIdOf(receipt.payload) : null,
        assignment: assignments.get(text(payload.request_id)),
        text: payload.operation_need ? '' : text(payload.text),
        continuation: !!payload.operation_need,
        resourceMode: recordedMode(payload.resources),
        at: event.created_at,
        steps: [],
        answer: null,
        status: 'queued',
        activity: 'waiting',
      }
      turns.push(view)
      if (key) sources.set(key, sources.has(key) ? null : view)
      continue
    }
    if (event.type === 'expert/delegation') {
      const turn = turns.find((row) => row.sourceEvent === payload.source_event)
      const project = z.uuid().safeParse(payload.project_id)
      const task = z.uuid().safeParse(payload.match_task_id)
      if (
        turn &&
        project.success &&
        task.success &&
        !turn.delegations.some((x) => x.task === task.data)
      ) {
        turn.delegations.push({ project: project.data, task: task.data })
      }
      continue
    }
    if (event.type === 'turn/accepted') {
      const turn = turns.find((each) => each.key === text(payload.request_id))
      if (turn && turn.turnId) {
        if (turn.status === 'queued') turn.status = 'running'
      }
      continue
    }
    const key = keyOf(event)
    const turn =
      event.type === 'turn/cancelled' || event.type === 'command/failed'
        ? turns.find((row) => row.key === payload.request_id)
        : key === null
          ? turns.at(-1)
          : key && sources.get(key)
    if (!turn) continue
    const live = turn.status === 'queued' || turn.status === 'running'

    if (event.type === 'turn/started') {
      if (live) {
        turn.status = 'running'
        turn.activity = 'thinking'
      }
    } else if (event.type === 'turn/completed') {
      const status = text((payload.turn as Item | undefined)?.status)
      turn.status =
        status === 'interrupted' ? 'interrupted' : status === 'failed' ? 'failed' : 'completed'
      turn.activity = null
      for (const step of turn.steps) if (step.kind !== 'said') step.running = false
    } else if (event.type === 'turn/cancelled' && turn.status === 'queued') {
      turn.status =
        payload.reason === 'resource_budget'
          ? 'resourceWithheld'
          : payload.reason === 'model_selection_changed'
            ? 'modelWithheld'
            : 'interrupted'
      turn.activity = null
    } else if (event.type === 'command/failed') {
      if (live && payload.kind === 'turn.start') {
        turn.status = 'failed'
        turn.activity = null
      }
    } else if (event.type === 'item/started' || event.type === 'item/completed') {
      const item = (payload.item ?? {}) as Item
      const running = event.type === 'item/started'
      const personal = personalCode(event, key)
      if (item.type === 'reasoning') {
        if (running && live) turn.activity = 'thinking'
      } else if (item.type === 'mcpToolCall') {
        put(turn, toolStep(item, running))
        if (live) turn.activity = running ? 'tool' : 'thinking'
      } else if (item.type === 'commandExecution') {
        put(turn, commandStep(item, running, personal))
        if (live) turn.activity = running ? 'file' : 'thinking'
      } else if (item.type === 'agentMessage') {
        if (running) {
          if (live) turn.activity = 'writing'
        } else if (typeof item.text === 'string') {
          turn.emptyReply = !item.text.trim()
          demote(turn)
          if (!turn.emptyReply) {
            turn.answer = { id: text(item.id), text: item.text, personal }
          }
          if (live) turn.activity = 'thinking'
        }
      }
    }
  }
  return turns
}

// 有没有一轮还在跑：发送钮这时候变成停止钮
export function running(turns: readonly TurnView[]): TurnView | null {
  const last = turns[turns.length - 1]
  return last && (last.status === 'queued' || last.status === 'running') ? last : null
}

// 过程收成一行：「调用了 2 次工具 · 读了 1 个文件」。数出来，由页面去说
export function tally(steps: readonly Step[]) {
  return {
    tools: steps.filter((step) => step.kind === 'tool').length,
    files: steps.filter((step) => step.kind === 'file' && step.reading).length,
    commands: steps.filter((step) => step.kind === 'file' && !step.reading).length,
    failed: steps.filter((step) => step.kind !== 'said' && step.failed).length,
  }
}
