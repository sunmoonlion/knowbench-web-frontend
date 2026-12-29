import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { conversationEventSchema, type ConversationEvent } from '@/contracts/workbench-v2'
import { turnControl } from '@/lib/workbench/turn-control'
import { timeline } from '@/lib/workbench/timeline'
import { running, tally, thread } from '@/features/chat/model/thread'
import { spent } from '@/features/usage/model/spent'
import { money, toMicros } from '@/lib/workbench/money'

// 样例是真后端录下来的：不属于项目的那段聊天，和项目里的那段聊天
const full = join(process.cwd(), 'preview/fixtures/full')
const manifest = JSON.parse(readFileSync(join(full, 'manifest.json'), 'utf8')) as {
  pages: { title: string; path: string }[]
  responses: { method: string; path: string; query: string; file: string }[]
}

function eventsOf(pageTitle: string): ConversationEvent[] {
  const page = manifest.pages.find((each) => each.title.startsWith(pageTitle))!
  const id = page.path.split('/').pop()!
  const found = manifest.responses.find(
    (each) => each.path === `/api/workbench/sessions/${id}/events`,
  )!
  const body = JSON.parse(readFileSync(join(full, found.file), 'utf8')) as { events: unknown[] }
  return body.events.map((event) => conversationEventSchema.parse(event))
}

let n = 0
function event(type: string, payload: Record<string, unknown>): ConversationEvent {
  n += 1
  return conversationEventSchema.parse({
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    session_id: '00000000-0000-4000-8000-000000000000',
    cursor: n,
    kind: 'x',
    type,
    payload,
    task_id: null,
    attempt_id: null,
    created_at: '2026-10-04T00:00:00Z',
  })
}

describe('聊天：事件变成一轮一轮', () => {
  it('不属于项目的聊天：三轮，第三轮问到没有数据的公司', () => {
    const turns = thread(eventsOf('聊天（不属于项目'))
    expect(turns.map((turn) => turn.status)).toEqual(['completed', 'completed', 'completed'])
    expect(turns[0].text).toBe('毛利率和净利率有什么区别？用三句话说清楚。')
    expect(turns[0].answer?.text).toContain('毛利率')
    expect(turns[0].steps).toEqual([])
    // 模型的思考不显示
    expect(JSON.stringify(turns)).not.toContain('The user is asking')
    const third = turns[2]
    expect(third.steps).toHaveLength(1)
    expect(third.steps[0]).toMatchObject({
      kind: 'tool',
      server: 'sunmoon_knowbase',
      tool: 'describe_schema',
      dataset: 'sh600436-financials',
      failed: true,
      running: false,
    })
    // 不再另记「没有数据」（decisions 10-29「发版前补齐」①）：只看模型的回答
    expect(third).not.toHaveProperty('missing')
    expect(third.answer?.text).toContain('还没有入库')
    expect(running(turns)).toBeNull()
  })

  it('项目里的聊天：读文件收成一行，回答之前顺口说的话不当成回答', () => {
    const turns = thread(eventsOf('项目里的聊天'))
    const first = turns[0]
    expect(first.steps.map((step) => step.kind)).toEqual(['said', 'file'])
    expect(first.answer).not.toBeNull()
    const reads = turns.flatMap((turn) => turn.steps).filter((step) => step.kind === 'file')
    expect(reads.some((step) => step.reading && step.label === '年报要点.md')).toBe(true)
    expect(tally(first.steps)).toEqual({ tools: 0, files: 0, commands: 1, failed: 0 })
  })

  it('还在跑的一轮：说得出它这会儿在干什么', () => {
    const asked = event('turn/requested', { request_id: 'r1', text: '问', by: 'user' })
    expect(thread([asked])[0]).toMatchObject({ status: 'queued', activity: 'waiting' })
    const accepted = event('turn/accepted', { request_id: 'r1', turn: { id: 't1' } })
    const started = event('turn/started', { turn: { id: 't1' } })
    expect(thread([asked, accepted, started])[0].activity).toBe('thinking')
    const calling = event('item/started', {
      turnId: 't1',
      item: { type: 'mcpToolCall', id: 'c1', server: 's', tool: 'query', arguments: {} },
    })
    const now = thread([asked, accepted, started, calling])
    expect(now[0].activity).toBe('tool')
    expect(now[0].steps[0]).toMatchObject({ kind: 'tool', running: true, failed: false })
    expect(running(now)?.turnId).toBe('t1')
    const called = event('item/completed', {
      turnId: 't1',
      item: {
        type: 'mcpToolCall',
        id: 'c1',
        server: 's',
        tool: 'query',
        status: 'completed',
        arguments: { dataset: 'd' },
        result: { content: [{ type: 'text', text: '{"data_version": "v9", "rows": []}' }] },
      },
    })
    const writing = event('item/started', {
      turnId: 't1',
      item: { type: 'agentMessage', id: 'm1' },
    })
    const after = thread([asked, accepted, started, calling, called, writing])
    // 同一次调用开始和结束是一行，不是两行
    expect(after[0].steps).toHaveLength(1)
    expect(after[0].steps[0]).toMatchObject({ running: false, version: 'v9', dataset: 'd' })
    expect(after[0].activity).toBe('writing')
  })

  it('最后一条为空时保留前文过程，不能把过程当作最终答复', () => {
    const [turn] = thread([
      event('turn/requested', { request_id: 'r1', text: '核对订单', by: 'user' }),
      event('turn/accepted', { request_id: 'r1', thread_id: 'th', turn: { id: 't1' } }),
      event('turn/started', { threadId: 'th', turn: { id: 't1' } }),
      ...['核对中', '  '].map((text, index) =>
        event('item/completed', {
          threadId: 'th',
          turnId: 't1',
          item: { type: 'agentMessage', id: 'reply-' + index, text },
        }),
      ),
      event('turn/completed', { threadId: 'th', turn: { id: 't1', status: 'completed' } }),
    ])
    expect(turn).toMatchObject({ status: 'completed', answer: null, emptyReply: true })
    expect(turn.steps).toEqual([{ kind: 'said', id: 'reply-0', text: '核对中' }])
  })

  it('被停下的一轮', () => {
    const turns = thread([
      event('turn/requested', { request_id: 'r2', text: '问' }),
      event('turn/accepted', { request_id: 'r2', turn: { id: 't2' } }),
      event('turn/started', { turn: { id: 't2' } }),
      event('turn/stop_requested', { turn_id: 't2', by: 'user', running: true }),
      event('turn/completed', { turn: { id: 't2', status: 'interrupted' } }),
    ])
    expect(turns[0]).toMatchObject({ status: 'interrupted', activity: null, answer: null })
    expect(running(turns)).toBeNull()
  })
})

describe('花费：把每一次调用相加', () => {
  it('和后端的合计一分不差', () => {
    const events = eventsOf('聊天（不属于项目')
    const id = events[0].session_id
    const found = manifest.responses.find(
      (each) => each.path === `/api/workbench/sessions/${id}/usage`,
    )!
    const usage = JSON.parse(readFileSync(join(full, found.file), 'utf8')) as {
      cost: string
      calls: number
      tokens: { total: number }
    }
    const total = spent(events)
    expect(total.micros).toBe(toMicros(usage.cost))
    expect(total.calls).toBe(usage.calls)
    expect(total.tokens).toBe(usage.tokens.total)
  })

  it('有一次调用没有单价：不给金额', () => {
    const tokens = { input: 1, cached_input: 0, cache_write: 0, output: 1, total: 2 }
    const base = { currency: 'CNY', estimated: true, call_tokens: tokens, turn_tokens: tokens }
    const total = spent([
      event('thread/tokenUsage/updated', {
        cost: { ...base, model: 'kimi-k3', priced: true, call: '0.010000', turn: '0.010000' },
      }),
      event('thread/tokenUsage/updated', {
        cost: { ...base, model: 'x', priced: false, call: null, turn: null },
      }),
    ])
    expect(total).toEqual({ micros: null, currency: 'CNY', calls: 2, tokens: 4 })
  })

  it('金额的写法', () => {
    expect(toMicros('0.290504')).toBe(290504)
    expect(toMicros('12')).toBe(12_000_000)
    expect(toMicros('abc')).toBeNull()
    expect(money(290504)).toBe('0.291')
    expect(money(0)).toBe('0.000')
    expect(money(1_204_000)).toBe('1.20')
  })
})

it('never attaches a completion for an unrelated turn to the last user request', () => {
  const asked = event('turn/requested', { request_id: 'q1', text: 'hello' })
  const unknown = {
    ...asked,
    type: 'turn/completed',
    payload: { turn: { id: 'unbound', status: 'completed' } },
  }
  expect(thread([asked, unknown])[0].status).toBe('queued')
})

it('counts old token notifications and avoids adding different currencies', () => {
  const tokens = { input: 12, output: 0, cached_input: 0, cache_write: 0, total: 12 }
  const cost = (currency: string) => ({
    currency,
    model: 'test',
    estimated: true,
    priced: true,
    call: '1.00',
    turn: '1.00',
    call_tokens: tokens,
    turn_tokens: tokens,
  })
  const item = (payload: Record<string, unknown>) => event('thread/tokenUsage/updated', payload)
  const calls = [item({ cost: cost('USD') }), item({ cost: cost('CNY') })]
  expect(spent(calls)).toMatchObject({ calls: 2, tokens: 24, micros: null })
  expect(spent([...calls, item({ tokenUsage: { last: { inputTokens: 12 } } })])).toMatchObject({
    calls: 3,
    tokens: 36,
    micros: null,
  })
})

it('旧轮迟到、停止未确认和排队撤下均只认原请求', () => {
  const events = [
    event('turn/requested', { request_id: 'old' }),
    event('turn/accepted', { request_id: 'old', turn: { id: 'one' } }),
    event('turn/requested', { request_id: 'next' }),
    event('turn/completed', { turn: { id: 'one', status: 'interrupted' } }),
    event('command/failed', { request_id: 'old', kind: 'turn.interrupt' }),
  ]
  expect(turnControl(events)?.target).toEqual({ request_id: 'next', turn_id: null })
  expect(running(thread(events))?.key).toBe('next')
  expect(timeline(events).live).toBe('waiting')
  events.push(event('turn/stop_pending', { request_id: 'next' }))
  expect(turnControl(events)?.stopping).toBe(true)
  expect(running(thread(events))?.key).toBe('next')
  events.push(event('turn/cancelled', { request_id: 'next' }))
  expect(turnControl(events)).toBeNull()
  expect(running(thread(events))).toBeNull()
  expect(timeline(events).last).toBe('stopped')
})

it('执行结果待核时不报告已失败或已停止', () => {
  const events = [
    event('turn/requested', { request_id: 'pending' }),
    event('command/verification_required', { request_id: 'pending', kind: 'turn.start' }),
  ]
  expect(turnControl(events)).toMatchObject({ verify: true, stopping: true })
  expect(running(thread(events))?.status).toBe('queued')
})

it('回执明确引用别的命令时不向该回合开放停止', () => {
  const original = event('turn/requested', { request_id: 'one', command_id: 'c1' })
  expect(turnControl([original])?.waitingCommand).toBe('c1')
  expect(
    turnControl([
      original,
      event('turn/accepted', { request_id: 'one', command_id: 'c2', turn: { id: 'foreign' } }),
    ]),
  ).toBeNull()
})

it('换线后回合号和条目号都相同，仍按原问题显示回答、文件、操作和停止状态', () => {
  const ask = (request: string) =>
    event('turn/requested', { request_id: request, command_id: request })
  const accepted = (request: string) =>
    event('turn/accepted', {
      request_id: request,
      command_id: request,
      thread_id: request,
      turn: { id: 'one' },
    })
  const finished = (threadId: string) =>
    event('turn/completed', { threadId, turn: { id: 'one', status: 'completed' } })
  const delivered = (threadId: string) => [
    event('item/completed', {
      threadId,
      turnId: 'one',
      item: { type: 'commandExecution', id: 'same', command: threadId },
    }),
    event('item/completed', {
      threadId,
      turnId: 'one',
      item: { type: 'fileChange', id: 'patch', changes: [{ path: 'notes', diff: threadId }] },
    }),
    event('item/completed', {
      threadId,
      turnId: 'one',
      item: { type: 'agentMessage', id: 'answer', text: threadId },
    }),
  ]
  const events = [
    ask('old'),
    accepted('old'),
    ...delivered('old'),
    ask('new'),
    event('session/thread_started', { thread_id: 'new', replaced_thread_id: 'old' }),
    ...delivered('new'),
    accepted('new'),
    finished('old'),
  ]
  expect(thread(events).map((t) => [t.answer?.text, t.status])).toEqual([
    ['old', 'completed'],
    ['new', 'running'],
  ])
  expect(turnControl(events)?.target).toEqual({ request_id: 'new', turn_id: 'one' })
  const history = timeline(events)
  expect(history.live).not.toBeNull()
  expect(history.changes.map((c) => [c.origin?.turn, c.origin?.request])).toEqual([
    ['one', 'old'],
    ['one', 'new'],
  ])
  expect(history.entries.filter((e) => e.kind === 'phase')).toHaveLength(2)
  expect(new Set(history.entries.map((e) => e.key)).size).toBe(history.entries.length)
  events.push(finished('new'))
  expect(turnControl(events)).toBeNull()
  expect(running(thread(events))).toBeNull()
  expect(timeline(events).live).toBeNull()
})
it('旧记录可读，线程缺失、已换线或回执自相矛盾时不提供停止', () => {
  const request = event('turn/requested', { request_id: 'r', command_id: 'c' })
  const data = { request_id: 'r', command_id: 'c', turn: { id: 'one' } }
  const legacy = event('turn/accepted', data)
  expect(turnControl([request, legacy])).toBeNull()
  expect(
    thread([request, legacy, event('turn/completed', { threadId: 'old', turn: { id: 'one' } })])[0]
      .status,
  ).toBe('completed')
  const ack = event('turn/accepted', { ...data, thread_id: 'old' })
  expect(
    turnControl([
      request,
      ack,
      event('session/thread_started', { replaced_thread_id: 'old', thread_id: 'new' }),
    ]),
  ).toBeNull()
  expect(
    turnControl([request, event('turn/accepted', { ...data, thread_id: 'old', threadId: 'new' })]),
  ).toBeNull()
  const conflict = [
    request,
    ack,
    event('turn/completed', { threadId: 'old', turnId: 'one', turn: { id: 'other' } }),
  ]
  expect(turnControl(conflict)?.target.turn_id).toBe('one')
  expect(thread(conflict)[0].status).toBe('running')
  expect(timeline(conflict).live).not.toBeNull()
})

it('账号变化而未派发的回合在聊天和工作中均明确显示未发送', () => {
  const events = [
    event('turn/requested', { request_id: 'x', text: 'draft' }),
    event('turn/cancelled', { request_id: 'x', reason: 'model_selection_changed' }),
  ]
  expect(turnControl(events)).toBeNull()
  expect(thread(events)[0].status).toBe('modelWithheld')
  expect(timeline(events).entries).toContainEqual(
    expect.objectContaining({ kind: 'notice', what: 'modelWithheld' }),
  )
})

it('资源声明超限未派发的回合在聊天和工作中均明确显示未发送', () => {
  const events = [
    event('turn/requested', { request_id: 'x', text: 'draft' }),
    event('turn/cancelled', { request_id: 'x', reason: 'resource_budget' }),
  ]
  expect(turnControl(events)).toBeNull()
  expect(thread(events)[0].status).toBe('resourceWithheld')
  expect(timeline(events).entries).toContainEqual(
    expect.objectContaining({ kind: 'notice', what: 'resourceWithheld' }),
  )
})
