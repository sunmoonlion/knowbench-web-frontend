// 事件 → 工作页的过程时间线。纯函数。
// 时间线不是气泡：重点是「它在我的目录里做了什么」。
// 一段过程（它说了一句要做什么，接着跑了几条命令）收成一行，点开才看细节；
// 改文件、等你批准、没有数据这三样一直摆在外面，不收起来。
import { recordedMode, type ResourceMode } from '@/lib/workbench/message-resources'
import { displayTurnKeys, turnThread, personalCodeItems } from './turn-identity'
import { turnAssignments, type AgentAssignment } from './agent-dispatch'
import { z } from 'zod'
import type { ConversationEvent, TaskFileOrigin } from '@/contracts/workbench-v2'
import {
  changeStep,
  commandStep,
  toolStep,
  text,
  turnIdOf,
  type ChangedFile,
  type ChangeStep,
  type CommandStep,
  type ToolStep,
  type Item,
} from '@/lib/workbench/items'

const permissions = z
  .object({
    network: z.object({ enabled: z.literal(true) }).optional(),
    fileSystem: z
      .object({
        read: z.array(z.string()).nullish(),
        write: z.array(z.string()).nullish(),
        entries: z
          .array(
            z
              .object({
                access: z.enum(['read', 'write']),
                path: z.object({ type: z.literal('path'), path: z.string() }).strict(),
              })
              .strict(),
          )
          .optional(),
      })
      .strict()
      .optional(),
  })
  .strict()

export function permissionLines(value: unknown) {
  const parsed = permissions.safeParse(value)
  if (!parsed.success)
    return [{ label: 'permissionProfile' as const, value: JSON.stringify(value) }]
  const files = parsed.data.fileSystem
  const lines: { label: 'read' | 'write' | 'network'; value: string }[] = []
  for (const access of ['read', 'write'] as const) {
    for (const path of files?.[access] ?? []) lines.push({ label: access, value: path })
  }
  for (const { access, path } of files?.entries ?? [])
    lines.push({ label: access, value: path.path })
  if (parsed.data.network?.enabled) lines.push({ label: 'network', value: '' })
  return lines
}

export type Approval = {
  native?: { thread: string; turn: string; item: string; digest: string }
  sent?: boolean
  resolved?: boolean
  outcome?: 'completed' | 'declined' | 'failed'
  permissionProfile?: ReturnType<typeof permissionLines>
  connectorCall?: { sessionId: string; callId: string; interactionId: string; digest?: string }
  id: string
  token: string
  command: string
  cwd: string
  reason: string
  state: 'pending' | 'answered' | 'expired'
  decision: string | null
  // 任务运行时驾驶时：属于哪一步、之后哪些步骤依赖它、同一步里是不是刚拒绝过
  step: { index: number; title: string } | null
  dependents: { step_id: string; title: string }[]
  afterDecline: boolean
}

// Codex 反过来问用户：一到三个问题，每题可选可答（approval.md「澄清，不是审批」）
export type Question = {
  id: string
  token: string
  title: string
  questions: {
    id: string
    header: string
    question: string
    options: { label: string; description: string }[]
    is_other: boolean
    is_secret: boolean
  }[]
  state: 'pending' | 'answered' | 'expired'
}

export type Entry =
  | {
      kind: 'user'
      key: string
      text: string
      resourceMode?: ResourceMode
      requestId?: string
      wasChat?: true
      assignment?: AgentAssignment
    }
  | { kind: 'model'; key: string; text: string; turn: string | null; personal: boolean }
  | {
      kind: 'phase'
      key: string
      said: string | null
      steps: (ToolStep | CommandStep)[]
      turn: string | null
    }
  | { kind: 'change'; key: string; step: ChangeStep }
  | { kind: 'approval'; key: string; approval: Approval }
  | { kind: 'question'; key: string; question: Question }
  // 策略替用户答的：放行折叠一行，拒绝说明「任务运行时想做 X，按专家包规则拒绝了」
  | {
      kind: 'policy'
      key: string
      decision: 'accept' | 'decline'
      command: string
      source: string
      fileRetryBlocked?: boolean
    }
  // 本机上限（approval.md 第三条路）：请求越出了你电脑上的默认上限，你在电脑上当面允许或没允许。
  // 云端没有人能替你答；这里只是把那次决定摆出来
  | {
      kind: 'local'
      key: string
      decision: 'approved' | 'denied'
      sandbox: 'read-only' | 'workspace-write' | 'danger-full-access'
      network: boolean
      // 请求摘要（SHA-256）的前 12 位，和电脑上弹窗里的那一串对得上
      digest: string
    }
  // 交给专家、专家交回。交回时带上这件委托怎么结束的，好告诉用户去「工作底稿」看；
  // 打回是受理时就没接（一步没做、没有底稿），带上为什么，不叫人去看底稿
  | {
      kind: 'handover'
      key: string
      what: 'given' | 'returned'
      outcome?: 'succeeded' | 'stopped' | 'failed' | 'rejected'
      reason?: string
      // 这位专家写不写成稿文件；老事件没有这一项，按写算
      writesFiles?: boolean
    }
  // 专家开始做哪一步。同一步重做不再摆一次：对话里只看过程，不数第几次（所有者 2026-10-14）
  | { kind: 'stage'; key: string; title: string }
  | {
      kind: 'delegation'
      key: string
      project: string
      session: string
      match: string
      question: string
    }
  // 专家这一步交回的原文（给验收看的 JSON）：默认折成一行，写它的一句说明，点开看原文（账 148）
  | { kind: 'returned'; key: string; summary: string | null; raw: string }
  | {
      kind: 'notice'
      key: string
      what: 'stopped' | 'failed' | 'modelWithheld' | 'resourceWithheld' | 'emptyReply'
    }
  // 一步久无可见进展：只提醒，不停、不算失败（账 183）
  | { kind: 'notice'; key: string; what: 'stalled'; minutes: number }

export type Activity =
  | 'waiting'
  | 'thinking'
  | 'tool'
  | 'command'
  | 'change'
  | 'writing'
  | 'approval'

export type Timeline = {
  entries: Entry[]
  // 有一轮还在跑：它这会儿在干什么
  live: Activity | null
  // 上一轮是怎么结束的
  last: 'none' | 'completed' | 'stopped' | 'failed'
  // 这段对话里用补丁改过的文件。同一个文件改了几次就有几条，按先后
  changes: ChangedFile[]
}

// 排队时尚未交出方向盘、没有模型 turn；不能因此把这段会话当成空白。
export function queuedTaskOf(events: readonly ConversationEvent[]) {
  let queued: { task: string; behind: string } | null = null
  for (const event of events) {
    const task = event.task_id
    if (event.type === 'task/queued') {
      const behind = text(event.payload.behind)
      if (task && behind) queued = { task, behind }
    } else if (queued?.task === task) {
      if (
        event.type === 'task/dequeued' ||
        event.type === 'wheel/handover' ||
        (event.type === 'task/state' &&
          [
            'VALIDATING',
            'QUEUED',
            'RUNNING',
            'WAITING',
            'SUCCEEDED',
            'FAILED',
            'REJECTED',
            'CANCELLED',
          ].includes(text(event.payload.to)))
      )
        queued = null
    }
  }
  return queued
}

export function timeline(events: readonly ConversationEvent[]): Timeline {
  const entries: Entry[] = []
  const changes = new Map<string, ChangeStep>()
  const assignments = turnAssignments(events)
  const lastChatCursor = events.find(
    (event) => event.type === 'session/kind_changed' && event.payload.from === 'chat',
  )?.cursor
  let live: Activity | null = null
  let last: Timeline['last'] = 'none'
  let asked = 0
  let currentRequest = ''
  const emptyReplies = new Set<string>()
  const keyOf = displayTurnKeys(events)
  const finished = new Set(events.filter((e) => e.type === 'turn/completed').map(keyOf))
  const personalCode = personalCodeItems(events, keyOf)
  const accepted = new Map(
    events
      .filter((e) => e.type === 'turn/accepted')
      .map((e) => [text(e.payload.request_id), keyOf(e)]),
  )
  // A file change may arrive after the next question. A missing or ambiguous
  // link must stay read-only rather than inheriting the last open request.
  const sources = new Map<string, string | null>()
  const requests = new Map<string, number>()
  for (const e of events) {
    if (e.type !== 'turn/requested') continue
    const pair = JSON.stringify([e.session_id, text(e.payload.request_id)])
    requests.set(pair, (requests.get(pair) ?? 0) + 1)
  }
  const receipts = new Map<string, number>()
  for (const e of events) {
    if (e.type !== 'turn/accepted') continue
    const id = turnIdOf(e.payload)
    const request = text(e.payload.request_id)
    const pair = JSON.stringify([e.session_id, request])
    const key = JSON.stringify([e.session_id, turnThread(e.payload), id])
    receipts.set(pair, (receipts.get(pair) ?? 0) + 1)
    if (id && turnThread(e.payload) !== undefined)
      sources.set(key, sources.has(key) || requests.get(pair) !== 1 ? null : request)
  }
  const requestByTurn = new Map(Array.from(accepted, ([request, id]) => [id, request] as const))
  // 专家拿着方向盘的时候：过程照常摆（查数、命令、改文件、它说的话），只是每一步最后交回的
  // 那段 JSON 是给验收看的原样，不是给人读的话：折成一行，点开才看（账 148）；一轮结束也不报
  // 「停下了 / 出错了」，那是专家自己的返工，结果在交回那一行说
  let expert = false
  let stage: string | null = null

  const attach = (step: ToolStep | CommandStep, turn: string | null) => {
    for (const entry of entries) {
      if (entry.kind !== 'phase' || entry.turn !== turn) continue
      const at = entry.steps.findIndex((each) => each.id === step.id && each.kind === step.kind)
      if (at >= 0) {
        entry.steps[at] = step
        return
      }
    }
    const tail = entries[entries.length - 1]
    if (tail?.kind === 'phase' && tail.turn === turn) {
      tail.steps.push(step)
    } else if (tail?.kind === 'model' && tail.turn === turn) {
      // 它刚说了一句要做什么，接着就动手：那句话是这一段过程的标题
      entries[entries.length - 1] = {
        kind: 'phase',
        key: tail.key,
        said: tail.text,
        steps: [step],
        turn,
      }
    } else {
      entries.push({
        kind: 'phase',
        key: `phase:${turn}:${step.id}`,
        said: null,
        steps: [step],
        turn,
      })
    }
  }

  for (const event of events) {
    const payload = event.payload as Item
    const turn = keyOf(event)
    if (turn === undefined) continue
    if (expert) {
      if (event.type === 'step/started') {
        const id = text(payload.step_id)
        if (id && id !== stage) {
          stage = id
          entries.push({ kind: 'stage', key: `stage:${event.cursor}`, title: text(payload.title) })
        }
        continue
      }
      if (event.type === 'turn/completed') {
        live = null
        for (const entry of entries) {
          if (entry.kind === 'phase' && (!turn || entry.turn === turn))
            for (const step of entry.steps) step.running = false
        }
        continue
      }
      if (event.type === 'command/failed') continue
      if (event.type === 'item/completed') {
        const item = (payload.item ?? {}) as Item
        const returned = item.type === 'agentMessage' ? splitArtifact(text(item.text)) : null
        if (returned) {
          entries.push({
            kind: 'returned',
            key: `returned:${event.cursor}`,
            ...returned,
          })
          continue
        }
      }
    }
    switch (event.type) {
      case 'expert/delegation': {
        const project = z.uuid().safeParse(payload.project_id)
        const match = z.uuid().safeParse(payload.match_task_id)
        if (project.success && match.success) {
          entries.push({
            kind: 'delegation',
            key: `delegation:${match.data}`,
            project: project.data,
            session: event.session_id,
            match: match.data,
            question: text(payload.question),
          })
        }
        break
      }
      case 'turn/requested':
        if (!payload.operation_need)
          entries.push({
            kind: 'user',
            resourceMode: recordedMode(payload.resources),
            requestId: text(payload.request_id) || undefined,
            key: `user:${event.cursor}`,
            ...(lastChatCursor !== undefined && event.cursor < lastChatCursor
              ? { wasChat: true as const }
              : {}),
            text: text(payload.text),
            assignment: assignments.get(text(payload.request_id)),
          })
        currentRequest = text(payload.request_id)
        asked += 1
        live = 'waiting'
        break
      case 'turn/cancelled':
        if (
          currentRequest &&
          currentRequest === payload.request_id &&
          !accepted.get(currentRequest)
        ) {
          live = null
          last = 'stopped'
          if (payload.reason === 'continuation_blocked') break
          entries.push({
            kind: 'notice',
            key: 'notice:' + event.cursor,
            what:
              payload.reason === 'resource_budget'
                ? 'resourceWithheld'
                : payload.reason === 'model_selection_changed'
                  ? 'modelWithheld'
                  : 'stopped',
          })
        }
        break
      case 'turn/started':
        if (accepted.get(currentRequest) && turn !== accepted.get(currentRequest)) break
        if (asked > 0) live = 'thinking'
        break
      case 'turn/completed': {
        if (
          currentRequest &&
          (accepted.get(currentRequest)
            ? accepted.get(currentRequest) !== turn
            : turn && requestByTurn.get(turn) !== currentRequest)
        )
          break
        const status = text((payload.turn as Item | undefined)?.status)
        live = null
        last = status === 'interrupted' ? 'stopped' : status === 'failed' ? 'failed' : 'completed'
        for (const entry of entries) {
          if (entry.kind === 'phase' && (!turn || entry.turn === turn))
            for (const step of entry.steps) step.running = false
        }
        if (last !== 'completed') {
          entries.push({ kind: 'notice', key: `notice:${event.cursor}`, what: last })
        } else if (emptyReplies.has(turn || currentRequest)) {
          entries.push({ kind: 'notice', key: `notice:${event.cursor}`, what: 'emptyReply' })
        }
        emptyReplies.delete(turn || currentRequest)
        break
      }
      case 'step/stalled':
        entries.push({
          kind: 'notice',
          key: `notice:${event.cursor}`,
          what: 'stalled',
          minutes: Number(payload.minutes) || 0,
        })
        break
      case 'command/failed':
        if (
          live !== null &&
          currentRequest &&
          payload.request_id === currentRequest &&
          payload.kind === 'turn.start'
        ) {
          live = null
          last = 'failed'
          entries.push({ kind: 'notice', key: `notice:${event.cursor}`, what: 'failed' })
        }
        break
      case 'interaction/opened': {
        const prompt = (payload.prompt ?? {}) as Item
        const subject = (payload.subject ?? prompt.subject ?? {}) as Item
        if (payload.kind === 'question') {
          entries.push({
            kind: 'question',
            key: `question:${text(payload.interaction_id)}`,
            question: {
              id: text(payload.interaction_id),
              token: text(payload.token),
              title: text(prompt.title),
              questions: Array.isArray(subject.questions)
                ? (subject.questions as Item[]).map((q) => ({
                    id: text(q.id),
                    header: text(q.header),
                    question: text(q.question),
                    options: Array.isArray(q.options)
                      ? (q.options as Item[]).map((o) => ({
                          label: text(o.label),
                          description: text(o.description),
                        }))
                      : [],
                    is_other: q.is_other !== false,
                    is_secret: q.is_secret === true,
                  }))
                : [],
              state: 'pending',
            },
          })
          live = 'approval'
          break
        }
        if (payload.kind !== 'tool_approval') break
        const step = (subject.step ?? null) as Item | null
        entries.push({
          kind: 'approval',
          key: `approval:${text(payload.interaction_id)}`,
          approval: {
            id: text(payload.interaction_id),
            ...(subject.approval_kind === 'codex'
              ? {
                  native: {
                    thread: text(subject.threadId),
                    turn: text(subject.turnId),
                    item: text(subject.itemId),
                    digest: text(payload.subject_digest),
                  },
                }
              : {}),
            ...(typeof subject.capability_call_id === 'string' &&
            subject.approval_kind === 'business' &&
            subject.request_id == null &&
            subject.native_binding == null
              ? {
                  connectorCall: {
                    sessionId: event.session_id,
                    callId: subject.capability_call_id,
                    interactionId: text(payload.interaction_id),
                    digest: text(payload.subject_digest) || undefined,
                  },
                }
              : {}),
            token: text(payload.token),
            ...(subject.registry_action === 'permissions' && subject.permissions
              ? { permissionProfile: permissionLines(subject.permissions) }
              : {}),
            command: text(subject.command) || text(subject.category),
            cwd: text(subject.cwd),
            reason: text(subject.reason),
            state: 'pending',
            decision: null,
            step: step ? { index: Number(step.index ?? 0), title: text(step.title) } : null,
            dependents: Array.isArray(subject.dependents)
              ? (subject.dependents as Item[]).map((d) => ({
                  step_id: text(d.step_id),
                  title: text(d.title),
                }))
              : [],
            afterDecline: subject.after_decline === true,
          },
        })
        live = 'approval'
        break
      }
      case 'interaction/consumed':
      case 'interaction/expired': {
        const state = event.type === 'interaction/expired' ? 'expired' : 'answered'
        const found = entries.find(
          (entry) =>
            (entry.kind === 'approval' && entry.approval.id === text(payload.interaction_id)) ||
            (entry.kind === 'question' && entry.question.id === text(payload.interaction_id)),
        )
        if (found?.kind === 'approval') {
          found.approval.state = state
          found.approval.decision =
            text(((payload.response ?? {}) as Item).decision) || found.approval.decision
          if (live === 'approval') live = 'thinking'
        } else if (found?.kind === 'question') {
          found.question.state = state
          if (live === 'approval') live = 'thinking'
        }
        break
      }
      case 'approval/sent':
      case 'approval/resolved': {
        const found = entries.find(
          (e) => e.kind === 'approval' && e.approval.id === payload.interaction_id,
        )
        if (
          found?.kind === 'approval' &&
          found.approval.native &&
          found.approval.native.thread === payload.threadId &&
          found.approval.native.turn === payload.turnId
        ) {
          if (event.type === 'approval/sent') found.approval.sent = true
          else found.approval.resolved = true
        }
        break
      }
      case 'approval/policy': {
        const subject = (payload.subject ?? {}) as Item
        entries.push({
          kind: 'policy',
          key: `policy:${event.cursor}`,
          decision: payload.decision === 'decline' ? 'decline' : 'accept',
          command: text(subject.command) || text(subject.category),
          source: text(payload.source),
          ...(subject.block_code === 'file_retry_requires_review' &&
          subject.method === 'item/fileChange/requestApproval' &&
          payload.decision === 'decline' &&
          payload.source === 'policy'
            ? { fileRetryBlocked: true }
            : {}),
        })
        break
      }
      case 'agent/localPermission': {
        // 本地代理经会合点报上来的记录，机器同步时才落库，所以它多半排在那条命令之后
        const scope = (payload.scope ?? {}) as Item
        const sandbox = text(scope.sandbox)
        entries.push({
          kind: 'local',
          key: `local:${text(payload.id) || event.cursor}`,
          decision: payload.decision === 'approved' ? 'approved' : 'denied',
          sandbox:
            sandbox === 'workspace-write' || sandbox === 'danger-full-access'
              ? sandbox
              : 'read-only',
          network: scope.network === true,
          digest: text(payload.requestDigest).slice(0, 12),
        })
        break
      }
      case 'wheel/handover':
        entries.push({ kind: 'handover', key: `handover:${event.cursor}`, what: 'given' })
        expert = true
        stage = null
        live = null
        break
      case 'wheel/return': {
        const final = text(payload.final_state)
        entries.push({
          kind: 'handover',
          key: `handover:${event.cursor}`,
          what: 'returned',
          outcome:
            final === 'SUCCEEDED'
              ? 'succeeded'
              : final === 'CANCELLED'
                ? 'stopped'
                : final === 'REJECTED'
                  ? 'rejected'
                  : 'failed',
          reason: text(payload.reason_text),
          writesFiles: payload.writes_files !== false,
        })
        expert = false
        live = null
        break
      }
      case 'item/started':
      case 'item/completed': {
        const item = (payload.item ?? {}) as Item
        const running = event.type === 'item/started'
        const personal = !!turn && !expert && !!sources.get(turn) && personalCode(event, turn)
        if (!running) {
          const nativeItem = (payload.item ?? {}) as Item
          const outcome = nativeItem.status
          if (outcome === 'completed' || outcome === 'declined' || outcome === 'failed') {
            for (const e of entries) {
              if (e.kind !== 'approval' || !e.approval.native || e.approval.state !== 'answered')
                continue
              const { thread, turn, item } = e.approval.native
              if (
                thread === payload.threadId &&
                turn === payload.turnId &&
                item === nativeItem.id &&
                !e.approval.outcome
              )
                e.approval.outcome = outcome
            }
          }
        }
        const busy =
          live !== null &&
          live !== 'approval' &&
          (expert ||
            !currentRequest ||
            !turn ||
            !accepted.get(currentRequest) ||
            accepted.get(currentRequest) === turn)
        if (item.type === 'reasoning') {
          if (running && busy) live = 'thinking'
        } else if (item.type === 'mcpToolCall') {
          attach(toolStep(item, running), turn)
          if (busy) live = running ? 'tool' : 'thinking'
        } else if (item.type === 'commandExecution') {
          attach(commandStep(item, running, personal), turn)
          if (busy) live = running ? 'command' : 'thinking'
        } else if (item.type === 'fileChange') {
          const step = changeStep(item, running)
          const key =
            'change:' +
            JSON.stringify([
              event.session_id,
              event.task_id,
              event.attempt_id,
              turn,
              step.id || event.id,
            ])
          const source = turn ? sources.get(turn) : null
          const request =
            source &&
            !event.task_id &&
            receipts.get(JSON.stringify([event.session_id, source])) === 1
              ? source
              : undefined
          step.files = step.files.map((file, index) => ({
            ...file,
            origin: {
              eventId: event.id,
              session: event.session_id,
              thread: turnThread(payload) ?? null,
              index,
              finished: !!turn && finished.has(turn),
              cursor: event.cursor,
              at: event.created_at,
              turn: turnIdOf(payload),
              request,
              task: event.task_id,
              attempt: event.attempt_id,
            },
          }))
          const at = entries.findIndex((entry) => entry.kind === 'change' && entry.key === key)
          if (at >= 0) entries[at] = { kind: 'change', key, step }
          else entries.push({ kind: 'change', key, step })
          if (!running && !step.failed) changes.set(key, step)
          else changes.delete(key)
          if (busy) live = running ? 'change' : 'thinking'
        } else if (item.type === 'agentMessage') {
          if (running) {
            if (busy) live = 'writing'
          } else if (typeof item.text === 'string' && !item.text.trim()) {
            emptyReplies.add(turn || currentRequest)
          } else if (text(item.text)) {
            emptyReplies.delete(turn || currentRequest)
            entries.push({
              kind: 'model',
              personal,
              key: `model:${event.cursor}`,
              text: text(item.text),
              turn,
            })
            if (busy) live = 'thinking'
          }
        }
        break
      }
    }
  }
  return {
    entries,
    live,
    last,
    changes: [...changes.values()].flatMap((step) => step.files),
  }
}

// 专家一步交回的原样：一个 JSON 对象（可能包在 ```json 围栏里）。它说的过程话不是这样
export function looksLikeArtifact(said: string): boolean {
  const body = said.trim()
  const fenced = /^\x60{3}(?:json)?[^\S\n]*\r?\n([\s\S]*?)\r?\n\x60{3}$/i.exec(body)
  const candidate = fenced ? fenced[1].trim() : body
  if (!candidate.startsWith('{')) return false
  try {
    JSON.parse(candidate)
    return true
  } catch {
    return false
  }
}

export function splitArtifact(said: string): { summary: string | null; raw: string } | null {
  const body = said.trim()
  if (looksLikeArtifact(body)) return { summary: null, raw: body }
  const at = body.search(/^(?:\x60{3}|\{)/m)
  if (at < 1) return null
  const raw = body.slice(at)
  if (!looksLikeArtifact(raw)) return null
  return { summary: body.slice(0, at).trim(), raw }
}

// 「改动」栏：一个文件一行，同一个文件改了几次合在一起
export type FileChanges = {
  path: string
  how: ChangedFile['how']
  added: number
  removed: number
  diffs: Pick<ChangedFile, 'diff' | 'origin'>[]
}

// A native file notification may have arrived before its attempt was bound.
// Join only the server's unique link to both visible events in this session.
// Keep explicitly scoped old diffs readable without guessing an opening.
export function taskFileChanges(
  events: readonly ConversationEvent[],
  task: string,
  session: string,
  links: readonly TaskFileOrigin[] = [],
) {
  const visible = new Map<string, ConversationEvent | null>()
  for (const e of events) {
    if (e.session_id === session) visible.set(e.id, visible.has(e.id) ? null : e)
  }
  const linked = new Map<string, TaskFileOrigin | null>()
  for (const link of links) linked.set(link.change_id, linked.has(link.change_id) ? null : link)
  const opening = new Map<string, string>()
  const changes: ConversationEvent[] = []
  for (const e of visible.values()) {
    if (!e || e.kind !== 'item' || e.type !== 'item/completed' || (e.task_id && e.task_id !== task))
      continue
    const item = e.payload.item as Item | undefined
    if (item?.type !== 'fileChange') continue
    const link = linked.get(e.id)
    const start = link && visible.get(link.opening_id)
    if (
      link &&
      start &&
      start.kind === 'task' &&
      start.type === 'attempt/opened' &&
      start.task_id === task &&
      start.attempt_id === link.attempt_id &&
      start.payload.attempt_id === link.attempt_id &&
      (!e.attempt_id || e.attempt_id === link.attempt_id) &&
      start.cursor < e.cursor &&
      item.status === 'completed'
    ) {
      opening.set(e.id, start.id)
      changes.push({ ...e, task_id: task, attempt_id: link.attempt_id })
    } else if (e.task_id === task) changes.push(e)
  }
  return timeline(changes).changes.map((file) => {
    const source = file.origin && opening.get(file.origin.eventId)
    return source && file.origin ? { ...file, origin: { ...file.origin, opening: source } } : file
  })
}

export function byFile(changes: readonly ChangedFile[]): FileChanges[] {
  const files = new Map<string, FileChanges>()
  for (const change of changes) {
    const delta = { diff: change.diff, origin: change.origin }
    const seen = files.get(change.path)
    if (seen) {
      seen.added += change.added
      seen.removed += change.removed
      seen.diffs.push(delta)
      // 先新建后修改，还是「新建」；后来删了，就是「删除」
      if (change.how === 'delete') seen.how = 'delete'
      else if (seen.how === 'delete') seen.how = 'update'
    } else {
      files.set(change.path, {
        path: change.path,
        how: change.how,
        added: change.added,
        removed: change.removed,
        diffs: [delta],
      })
    }
  }
  return [...files.values()]
}

export function phaseTally(steps: readonly (ToolStep | CommandStep)[]) {
  return {
    commands: steps.filter((step) => step.kind === 'file').length,
    tools: steps.filter((step) => step.kind === 'tool').length,
    failed: steps.filter((step) => step.failed).length,
    running: steps.some((step) => step.running),
  }
}

// 活动行要的那一句细节：正在跑的命令、正在查的数据。找最后一段过程里还在跑的那一步
export function liveDetail(line: Timeline): string | null {
  if (line.live !== 'command' && line.live !== 'tool') return null
  for (let at = line.entries.length - 1; at >= 0; at -= 1) {
    const entry = line.entries[at]
    if (entry.kind !== 'phase') continue
    for (let each = entry.steps.length - 1; each >= 0; each -= 1) {
      const step = entry.steps[each]
      if (!step.running) continue
      if (step.kind === 'file') return step.label || step.command || null
      return step.dataset ?? step.tool ?? null
    }
  }
  return null
}
