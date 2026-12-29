import { fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { expect, it } from 'vitest'

import { ConditionHistory } from '@/features/expert/ui/condition-history'
import { AgentDetails } from '@/components/workbench/agent-details'
import { conversationEventSchema, runStepDetailSchema } from '@/contracts/workbench-v2'
import { thread } from '@/features/chat/model/thread'
import { AttemptHistory, StepDetail } from '@/features/expert/ui/parts'
import { taskAssignments } from '@/lib/workbench/agent-dispatch'
import { timeline } from '@/lib/workbench/timeline'
import messages from '@/messages/zh-CN.json'
import { previewSample } from '../preview-sample'
const sample = previewSample('full', /\/steps\/2$/, (data) => {
  const step = data.step as { title: string; attempts: { returned: unknown }[] }
  return step.title === '数据摸底' && Boolean(step.attempts[0]?.returned)
})

const assignment = {
  definition_id: 'knowbench.default',
  definition_version: '1',
  participant_id: '00000000-0000-4000-8000-000000000010',
  work_id: '00000000-0000-4000-8000-000000000011',
  human_role: 'session_owner',
  ai_role: 'interactor',
  role_version: '1',
}

function event(type: string, payload: Record<string, unknown> = {}, attempt: string | null = null) {
  return conversationEventSchema.parse({
    id: crypto.randomUUID(),
    session_id: '00000000-0000-4000-8000-000000000012',
    task_id: type.startsWith('turn/') ? null : assignment.work_id,
    attempt_id: attempt,
    kind: 'task',
    type,
    cursor: 1,
    payload,
    created_at: '2026-12-13T00:00:00Z',
  })
}

it('聊天和工作只从相应的回执展示身份，旧消息和用户输入不补造身份', () => {
  const requested = event('turn/requested', {
    request_id: 'a',
    text: 'hello',
    agent_dispatch: assignment,
  })
  const receipt = event('turn/accepted', {
    request_id: 'a',
    turn: { id: 't' },
    agent_dispatch: assignment,
  })
  const other = event('turn/requested', { request_id: 'b', text: 'hello' })
  expect(thread([requested])[0].assignment).toBeUndefined()
  const events = [requested, receipt, other]
  const [first, second] = thread(events)
  expect(first.assignment?.participant_id).toBe(assignment.participant_id)
  expect(second.assignment).toBeUndefined()
  const rows = timeline(events).entries.filter((entry) => entry.kind === 'user')
  expect(rows[0].assignment).toEqual(first.assignment)
  expect(rows[1].assignment).toBeUndefined()
})

it('只显示原请求与受理回执一致的本轮预算', () => {
  const original = {
    ...assignment,
    platform_budget: { scene: 'chat', currency: 'CNY', limit: '0.003' },
  }
  const asked = event('turn/requested', {
    request_id: 'r',
    command_id: 'c',
    text: 'hello',
    agent_dispatch: original,
  })
  const answer = (limit: string) =>
    event('turn/accepted', {
      request_id: 'r',
      command_id: 'c',
      turn: { id: 't' },
      agent_dispatch: {
        ...original,
        platform_budget: { ...original.platform_budget, limit },
      },
    })
  expect(thread([asked, answer('2')])[0].assignment).toBeUndefined()
  const receipt = thread([asked, answer('0.003')])[0].assignment
  expect(receipt?.platform_budget).toEqual(original.platform_budget)
  render(
    <NextIntlClientProvider locale="zh-CN" messages={messages}>
      <AgentDetails assignment={receipt} />
    </NextIntlClientProvider>,
  )
  fireEvent.click(screen.getByText(messages.agentDispatch.details))
  expect(screen.getByText(/本轮确认的平台预算上限 0.003 元/)).toBeInTheDocument()
})

it('按原单、原尝试显示版本和职责，保留换版暂停与恢复的区别', () => {
  const step = runStepDetailSchema.parse(sample).step
  const id = step.attempts[0].attempt_id
  const events = [
    event(
      'attempt/opened',
      { agent_dispatch: { ...assignment, human_role: 'not_required', ai_role: 'planner' } },
      id,
    ),
    event('agent/paused'),
  ]
  const selected = taskAssignments(events, assignment.work_id)
  expect(selected.paused).toBe(true)
  expect(taskAssignments(events, 'another').attempts.size).toBe(0)
  expect(taskAssignments([...events, event('agent/assigned')], assignment.work_id).paused).toBe(
    false,
  )
  render(
    <NextIntlClientProvider locale="zh-CN" messages={messages} timeZone="Asia/Shanghai">
      <StepDetail step={step} loading={false} assignments={selected.attempts} />
    </NextIntlClientProvider>,
  )
  fireEvent.click(screen.getByText('执行信息'))
  expect(screen.getByText('本步无需人工操作')).toBeVisible()
  expect(screen.getByText('默认 Agent 第 1 版 · 规划者 第 1 版')).toBeVisible()
  expect(screen.queryByText(assignment.participant_id)).toBeNull()
})

it('只展示正式角色，复核阶段必须与职责匹配', () => {
  const receipt = (role: string, phase?: string) =>
    event(
      'attempt/opened',
      {
        agent_dispatch: {
          ...assignment,
          human_role: 'not_required',
          ai_role: role,
          role_phase: phase,
        },
      },
      crypto.randomUUID(),
    )
  const items = taskAssignments(
    [
      receipt('planning'),
      receipt('execution'),
      receipt('collaboration_planner'),
      receipt('result_synthesizer'),
      receipt('method_reviewer', 'blind'),
      receipt('executor', 'blind'),
      receipt('reviewer', 'revision'),
      receipt('reviewer', 'blind'),
      receipt('reviewer', 'comparison'),
      receipt('executor', 'revision'),
    ],
    assignment.work_id,
  )
  expect([...items.attempts.values()].map((item) => item.role_phase)).toEqual([
    'blind',
    'comparison',
    'revision',
  ])
})

it('私有身份、跨会话、串单和重复受理不能显示成默认执行者', () => {
  const original = event('turn/requested', {
    request_id: 'a',
    text: 'same',
    agent_dispatch: assignment,
  })
  const accepted = event('turn/accepted', {
    request_id: 'a',
    turn: { id: 't' },
    agent_dispatch: assignment,
  })
  const changed = (fields: Record<string, string>) => ({
    ...accepted,
    payload: { ...accepted.payload, agent_dispatch: { ...assignment, ...fields } },
  })
  for (const receipt of [
    changed({ agent_id: 'personal' }),
    changed({ participant_id: crypto.randomUUID() }),
    changed({ work_id: crypto.randomUUID() }),
    { ...accepted, session_id: crypto.randomUUID() },
  ]) {
    expect(thread([original, receipt])[0].assignment).toBeUndefined()
  }
  expect(
    thread([original, accepted, changed({ definition_version: '2' })])[0].assignment,
  ).toBeUndefined()
  const switched = thread([original, changed({ definition_version: '2' })])[0].assignment
  expect(switched?.definition_version).toBe('2')
  expect(switched?.previousVersion).toBe('1')
  render(
    <NextIntlClientProvider locale="zh-CN" messages={messages}>
      <AgentDetails assignment={switched} />
    </NextIntlClientProvider>,
  )
  expect(screen.getByText(/受理时为第 1 版.*第 2 版/)).toBeInTheDocument()
  expect(thread([original, accepted])[0].assignment?.previousVersion).toBeUndefined()
})

it('只有原尝试明确记录无需 AI 时才显示程序直调', () => {
  const step = runStepDetailSchema.parse(sample).step
  const id = step.attempts[0].attempt_id
  const opened = event(
    'attempt/opened',
    { role: 'execute', attempt_id: id, ai_role: 'not_required', human_role: 'not_required' },
    id,
  )
  const selected = taskAssignments([opened], assignment.work_id)
  expect(taskAssignments([event('attempt/opened', {}, id)], assignment.work_id).attempts.size).toBe(
    0,
  )
  expect(taskAssignments([opened, opened], assignment.work_id).attempts.size).toBe(0)
  expect(
    taskAssignments(
      [{ ...opened, payload: { ...opened.payload, agent_dispatch: assignment } }],
      assignment.work_id,
    ).attempts.size,
  ).toBe(0)
  render(
    <NextIntlClientProvider locale="zh-CN" messages={messages} timeZone="Asia/Shanghai">
      <StepDetail step={step} loading={false} assignments={selected.attempts} />
    </NextIntlClientProvider>,
  )
  expect(screen.getByText(messages.agentDispatch.program)).toBeVisible()
})

it('只展示原约定和执行回执都能核实的协作规则，旧工作不补当前偏好', () => {
  const agreed = { revision: 3, limits_version: 1, mode: 'single', allow_requests: false }
  const turn = (kind: string, collaboration: typeof agreed) =>
    event('turn/' + kind, {
      request_id: 'case',
      text: 'hello',
      turn: { id: 't' },
      agent_dispatch: { ...assignment, collaboration },
    })
  const sent = turn('requested', agreed)
  const wrong = turn('accepted', { ...agreed, revision: 4 })
  expect(thread([sent, wrong])[0].assignment).toBeUndefined()
  const original = thread([sent, turn('accepted', agreed)])[0].assignment
  expect(original?.collaboration).toEqual(agreed)
  render(
    <NextIntlClientProvider locale="zh-CN" messages={messages} timeZone="Asia/Shanghai">
      <AgentDetails assignment={original} />
    </NextIntlClientProvider>,
  )
  expect(screen.getByText(/第 3 版协作设置 · 单智能体办理 · 不提出协助请求/)).toBeInTheDocument()
})

it('只在与原命令匹配的服务端回执标明查证时显示找回提示', () => {
  const pair = { request_id: 'orig', command_id: crypto.randomUUID(), agent_dispatch: assignment }
  const request = event('turn/requested', {
    ...pair,
    text: 'hello',
    receipt_source: 'thread_history',
  })
  const regular = event('turn/accepted', {
    ...pair,
    turn: { id: 't' },
    agent_dispatch: { ...assignment, recovered: true },
  })
  expect(thread([request, regular])[0].assignment?.recovered).toBeUndefined()
  const accepted = event('turn/accepted', {
    ...pair,
    turn: { id: 't' },
    receipt_source: 'thread_history',
  })
  const rows = [request, accepted]
  const selected = thread(rows)[0].assignment
  expect(selected?.recovered).toBe(true)
  expect(timeline(rows).entries.find((e) => e.kind === 'user')?.assignment).toEqual(selected)
  render(
    <NextIntlClientProvider locale="zh-CN" messages={messages} timeZone="Asia/Shanghai">
      <AgentDetails assignment={selected} />
    </NextIntlClientProvider>,
  )
  expect(screen.getByText('已从原会话找回回复，未重复发送。')).toBeVisible()
})

it('没有步骤清单时逐条显示本会话的原尝试，不把串单或重复事件列作新尝试', () => {
  const direct = () => {
    const id = crypto.randomUUID()
    return event(
      'attempt/opened',
      { role: 'execute', attempt_id: id, human_role: 'not_required', ai_role: 'not_required' },
      id,
    )
  }
  const original = direct()
  const next = direct()
  const duplicate = direct()
  const events = [
    original,
    next,
    duplicate,
    duplicate,
    { ...direct(), session_id: crypto.randomUUID() },
    { ...direct(), task_id: crypto.randomUUID() },
  ]
  const { attempts } = taskAssignments(events, assignment.work_id)
  render(
    <NextIntlClientProvider locale="zh-CN" messages={messages} timeZone="Asia/Shanghai">
      <AttemptHistory events={events} assignments={attempts} session={original.session_id} />
    </NextIntlClientProvider>,
  )
  expect(screen.getByRole('region', { name: '执行尝试' })).toBeVisible()
  expect(screen.getAllByText('执行信息')).toHaveLength(2)
  expect(screen.queryByText(original.attempt_id!)).toBeNull()
})

it('条件回执只显示授权范围内的判断与依据版本', () => {
  const payload = { step: 2, source: 1, version: 4, state: 'unmet', reason: 'compared' }
  const original = event('formal/condition', payload)
  const events = [
    original,
    event('formal/condition', { ...payload, args: 'hidden' }),
    { ...original, task_id: crypto.randomUUID() },
    { ...original, session_id: crypto.randomUUID() },
  ]
  render(
    <NextIntlClientProvider locale="zh-CN" messages={messages}>
      <ConditionHistory events={events} session={original.session_id} task={assignment.work_id} />
    </NextIntlClientProvider>,
  )
  expect(screen.getByText(/第 2 步依据第 1 步/)).toHaveTextContent('结果第 4 版')
  expect(screen.getByText(/条件不成立，本步未触发/)).toHaveTextContent(
    messages.work.condition.compared,
  )
})
