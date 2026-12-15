import { fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { expect, it } from 'vitest'

import { conversationEventSchema, runStepDetailSchema } from '@/contracts/workbench-v2'
import { thread } from '@/features/chat/model/thread'
import { StepDetail } from '@/features/expert/ui/parts'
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
