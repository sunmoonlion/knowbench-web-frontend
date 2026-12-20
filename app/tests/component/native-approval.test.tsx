import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { ReviewPanel } from '@/features/expert/ui/review-panel'
import { WorkbenchProvider } from '@/lib/workbench/context'
import { TaskPermissions, useTaskPermissions } from '@/components/workbench/task-permissions'
import { TimelineEntry } from '@/features/work/ui/entries'
import { reviewSchema, waitingSchema, type ConversationEvent } from '@/contracts/workbench-v2'
import { timeline } from '@/lib/workbench/timeline'
import messages from '@/messages/zh-CN.json'

const task = '80c18bc4-8588-4d8a-94d3-a1f446ba7e63'
const session = '02e970a5-527b-4211-9dc2-373369c86bb4'
const id = '66faf90b-27e6-428a-980d-6bda773e39ba'
const another = '7eaf92ac-68e5-4849-8182-2725aba72f76'
const digest = '1'.repeat(64)
const command = 'wc -l /p/' + 'a'.repeat(600) + '-last'
const scope = {
  task_id: task,
  session_id: session,
  step_title: '核对',
  step_number: 1,
  task_title: '计算',
  actor: 'knowbench.default',
  environment_name: '电脑',
  root: '/p',
  operation: { command, cwd: '/p' },
}
const subject = {
  approval_kind: 'codex',
  registry_action: 'command',
  request_id: 'sb:3',
  threadId: 'th',
  turnId: 't',
  itemId: 'a',
  command,
  cwd: '/p',
  digest,
  task_permission: { ...scope, digest: '2'.repeat(64) },
}
const options = [
  { id: 'accept', label: '允许本次', consequence: '本次有效' },
  { id: 'cancel', label: '停止本轮', consequence: '中断' },
]
const view = reviewSchema.parse({
  interaction: {
    interaction_id: id,
    kind: 'tool_approval',
    status: 'pending',
    where: {
      project: null,
      conversation: { id: session, kind: 'expert', title: '核对' },
      task: { id: task, question: '计算', expert: '核对' },
      step: null,
      origin: null,
      about: null,
    },
    why: null,
    failed: [],
    pending: { title: '请求', question: '核对', options },
    subject,
    decision: { decided: false, chosen: null },
    validity: { expires_at: null, after_expiry: '失效' },
  },
}).interaction

function root(
  child: ReactNode,
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  return (
    <NextIntlClientProvider locale="zh-CN" messages={messages} timeZone="Asia/Shanghai">
      <QueryClientProvider client={client}>
        <WorkbenchProvider csrfToken="csrf" locale="zh-CN">
          {child}
        </WorkbenchProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>
  )
}
afterEach(() => vi.unstubAllGlobals())

it('keeps full command text and separates inspection, one-time reply and explicit scoped consent', () => {
  const answer = vi.fn()
  render(
    root(
      <ReviewPanel
        review={view}
        token="token"
        answering={false}
        failed={false}
        onAnswer={answer}
      />,
    ),
  )
  expect(screen.getAllByText(command)[0]).toBeVisible()
  expect(screen.getByText(/本次请求未提供理由/)).toBeVisible()
  expect(screen.queryByRole('button', { name: '拒绝本次' })).toBeNull()
  const toggle = screen.getByText('设置本任务内的持续许可')
  fireEvent.click(toggle)
  fireEvent.click(toggle)
  expect(answer).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: '允许本次' }))
  expect(answer).toHaveBeenCalledWith({ decision: 'accept' })
  fireEvent.click(toggle)
  fireEvent.click(screen.getByRole('button', { name: '确认范围并允许执行' }))
  expect(answer).toHaveBeenLastCalledWith({
    decision: 'accept',
    task_permission_digest: '2'.repeat(64),
  })
})

it('keeps one MCP permission distinct from business approval and never offers persistence', () => {
  const answer = vi.fn()
  const request = {
    ...view,
    subject: {
      ...subject,
      command: null,
      cwd: null,
      registry_action: 'mcp_tool_call',
      task_permission: undefined,
      mcp: {
        service: '邮件服务',
        account: 'office@example.test',
        operation: 'read_record',
        revision: 2,
        arguments_digest: 'e'.repeat(64),
      },
    },
    pending: {
      ...view.pending,
      options: [options[0], { id: 'decline', label: '拒绝本次', consequence: '不发出请求' }],
    },
  }
  const renderRequest = (r: typeof request) =>
    root(
      <ReviewPanel review={r} token="token" answering={false} failed={false} onAnswer={answer} />,
    )
  const { rerender } = render(renderRequest(request))
  expect(screen.getByText('邮件服务')).toBeVisible()
  expect(screen.getByText('office@example.test')).toBeVisible()
  expect(screen.getByText('read_record')).toBeVisible()
  expect(screen.getByText(messages.nativeApproval.mcpScope)).toBeVisible()
  expect(screen.queryByText(messages.nativeApproval.settings)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '拒绝本次' }))
  expect(answer).toHaveBeenCalledWith({ decision: 'decline' })
  rerender(
    renderRequest({
      ...request,
      subject: { ...request.subject, mcp: { ...request.subject.mcp, arguments_digest: '' } },
    }),
  )
  expect(screen.queryByRole('button', { name: '允许本次' })).toBeNull()
})

it('offers only current native actions in the original channel', () => {
  const answer = vi.fn()
  const extra = ['accept_task', 'acceptForSession', 'accept_read_scope', 'invented'].map((id) => ({
    id,
    label: id,
    consequence: id,
  }))
  const prompt = { ...view.pending, options: [...options, ...extra] }
  const card = (review: typeof view) =>
    root(
      <ReviewPanel
        review={review}
        token="original"
        answering={false}
        failed={false}
        onAnswer={answer}
      />,
    )
  const page = render(card({ ...view, pending: prompt }))
  for (const { id } of extra) expect(screen.queryByRole('button', { name: id })).toBeNull()
  expect(screen.getByRole('button', { name: '允许本次' })).toBeVisible()
  page.rerender(card({ ...view, subject: {}, pending: prompt }))
  expect(screen.queryByRole('button', { name: '允许本次' })).toBeNull()
  expect(screen.queryByRole('button', { name: '停止本轮' })).toBeNull()
  expect(answer).not.toHaveBeenCalled()
})

function event(type: string, payload: Record<string, unknown>, cursor = 1) {
  return {
    type,
    payload,
    cursor,
    session_id: session,
    kind: 'approval',
    task_id: null,
    attempt_id: null,
  } as ConversationEvent
}
it('shows this exact file proposal and never accepts a stale work request or a mismatched receipt', () => {
  const answer = vi.fn()
  const proposal = {
    ...subject,
    registry_action: 'file_change',
    command: null,
    task_permission: undefined,
    changes: [
      { path: '/p/a', type: 'add', diff: '+hi' },
      { path: '/p/b', type: 'update', diff: '-hi\n+there' },
      { path: '/p/c', type: 'delete', diff: '-obsolete' },
    ],
  }
  const prompt = { subject: proposal, options }
  const open = event('interaction/opened', {
    interaction_id: id,
    kind: 'tool_approval',
    prompt,
    subject: proposal,
    subject_digest: digest,
    token: 'token',
  })
  const [entry] = timeline([open]).entries
  const props = { entry, answering: false, onAnswer: answer, directory: null }
  const card = (hash: string) =>
    root(
      <TimelineEntry
        {...props}
        waiting={[waitingSchema.parse({ id, kind: 'tool_approval', subject_digest: hash, prompt })]}
      />,
    )
  const page = render(card(digest))
  expect(screen.getAllByText(/查看具体改动/)).toHaveLength(3)
  fireEvent.click(screen.getAllByText(/查看具体改动/)[1])
  expect(screen.getByText(/there/)).toBeVisible()
  expect(answer).not.toHaveBeenCalled()
  page.rerender(card('3'.repeat(64)))
  expect(screen.queryByRole('button', { name: '允许本次' })).toBeNull()
  const consumed = event(
    'interaction/consumed',
    { interaction_id: id, response: { decision: 'accept' } },
    2,
  )
  const sent = event('approval/sent', { interaction_id: id, threadId: 'th', turnId: 't' }, 3)
  const wrong = event(
    'approval/resolved',
    { interaction_id: id, threadId: 'th', turnId: 'next' },
    4,
  )
  const reply = event('approval/resolved', { interaction_id: id, threadId: 'th', turnId: 't' }, 5)
  const success = event(
    'item/completed',
    {
      threadId: 'th',
      turnId: 't',
      item: { type: 'fileChange', id: 'a', status: 'completed', changes: [] },
    },
    6,
  )
  const partial = timeline([open, consumed, sent, wrong]).entries[0]
  expect(partial.kind === 'approval' && partial.approval.sent && !partial.approval.resolved).toBe(
    true,
  )
  const full = timeline([open, consumed, sent, wrong, reply, success]).entries[0]
  expect(
    full.kind === 'approval' && full.approval.resolved && full.approval.outcome === 'completed',
  ).toBe(true)
})

function Grants({ taskId }: { taskId: string }) {
  const model = useTaskPermissions(taskId, 1)
  return <TaskPermissions model={model} />
}
it('re-reads on lost revoke receipt and never shows a previous task after switching', async () => {
  const client = new QueryClient()
  const row = {
    id,
    scope,
    created_at: '2026-12-16T01:00:00Z',
    activated_at: '2026-12-16T01:00:03Z',
    revoked_at: null,
    expired_at: null,
    request_id: 'r1',
    turn_id: 't',
    item_id: 'a',
  }
  const rows = [row, { ...row, id: another, request_id: 'r2' }]
  const writes: string[][] = []
  let count = 2
  const fetch = vi.fn(async (path: string, init: RequestInit) => {
    if (init.method === 'POST') {
      const ids = JSON.parse(String(init.body)).grant_ids
      writes.push(ids)
      count -= ids.length
      if (count === 1) throw new Error('lost reply')
    }
    if (path.includes(another))
      return Response.json({ task_id: another, count: 0, active: [], history: [] })
    return Response.json({
      task_id: task,
      count,
      active: rows.slice(2 - count),
      history: rows.slice(0, 2 - count).map((g) => ({ ...g, revoked_at: '2026-12-16T01:00:15Z' })),
    })
  })
  vi.stubGlobal('fetch', fetch)
  const page = render(root(<Grants taskId={task} />, client))
  expect(await screen.findByText('当前有效许可（2）')).toBeVisible()
  fireEvent.click(screen.getAllByRole('button', { name: '撤销' })[0])
  await waitFor(() => expect(screen.getByText('当前有效许可（1）')).toBeVisible())
  expect(writes).toEqual([[id]])
  fireEvent.click(screen.getByRole('button', { name: '全部撤销' }))
  expect(await screen.findByText('当前有效许可（0）')).toBeVisible()
  expect(writes).toEqual([[id], [another]])
  page.rerender(root(<Grants taskId={another} />, client))
  await waitFor(() => expect(screen.queryByText('历史与待核记录')).toBeNull())
  expect(writes).toHaveLength(2)
})
