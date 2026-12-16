import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, expect, it, vi } from 'vitest'

import { PendingPages } from '@/components/workbench/pending-pages'
import { PendingLocation } from '@/features/expert'
import { TimelineEntry } from '@/features/work/ui/entries'
import { pendingPointers } from '@/features/shell/model/nav'
import { WorkbenchProvider } from '@/lib/workbench/context'
import { usePending } from '@/lib/workbench/queries'
import backendFixture from '@/tests/fixtures/knowbase-run.json'
import messages from '@/messages/zh-CN.json'

const id = () => crypto.randomUUID()
const project = id(),
  conversation = id(),
  task = id(),
  first = id(),
  second = id()
function request(interaction_id: string, status = 'pending') {
  return {
    interaction_id,
    status,
    kind: 'question',
    created_at: '2026-12-15T04:00:00Z',
    where: {
      project: { id: project, title: '项目' },
      conversation: { id: conversation, title: '会话', kind: 'expert' as const },
      task: { id: task, question: '原问题', expert: '专家' },
      step: { index: 1, title: '核对' },
      about: '补充资料',
    },
    pending: { title: '不应显示的原表单', question: '保密', options: [] },
    why: null,
    failed: [],
    validity: { expires_at: null, after_expiry: '' },
    decision: { decided: status === 'consumed', chosen: status === 'consumed' ? '同意' : null },
  }
}

function page(children: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <NextIntlClientProvider locale="zh-CN" timeZone="Asia/Shanghai" messages={messages}>
      <QueryClientProvider client={client}>
        <WorkbenchProvider locale="zh-CN" csrfToken="csrf-for-test">
          {children}
        </WorkbenchProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  )
}
afterEach(() => vi.unstubAllGlobals())

function List() {
  const query = usePending()
  return (
    <>
      <span>
        {query.total} / {query.projectCounts[project]}
      </span>
      {pendingPointers(query.data ?? [], 'zh-CN').map((row) => (
        <a key={row.id} href={row.href ?? undefined}>
          {row.task}
        </a>
      ))}
      <PendingPages query={query} />
    </>
  )
}

it('按服务端总数显示项目角标，续页去重，同一任务的两项链接保留各自的请求号', async () => {
  const calls: string[] = []
  vi.stubGlobal('fetch', async (input: string) => {
    calls.push(input)
    const next = input.includes('after=')
    return Response.json({
      interactions: next ? [request(first), request(second)] : [request(first)],
      total: 103,
      project_counts: { [project]: 92 },
      next: next ? null : first,
    })
  })
  page(<List />)
  expect(await screen.findByText('103 / 92')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '查看更多待办' }))
  await waitFor(() => expect(screen.getAllByRole('link')).toHaveLength(2))
  const url = '/zh-CN/workbench/projects/' + project + '/c/' + conversation + '?interaction='
  expect(screen.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual([
    url + first,
    url + second,
  ])
  expect(calls).toEqual([
    '/api/workbench/interactions',
    '/api/workbench/interactions?after=' + first,
  ])
})

it.each([
  ['expired', '该事项已过期'],
  ['cancelled', '该事项已取消'],
  ['consumed', '该事项已办结'],
])('按原请求回读 %s，不展开原表单', async (status, text) => {
  const get = vi
    .fn<(input: string) => Promise<Response>>()
    .mockResolvedValue(Response.json({ interaction: request(first, status) }))
  vi.stubGlobal('fetch', get)
  page(<PendingLocation request={first} conversation={conversation} project={project} />)
  expect(await screen.findByText(text)).toBeInTheDocument()
  expect(screen.queryByText('保密')).not.toBeInTheDocument()
  expect(get).toHaveBeenCalledTimes(1)
  expect(get.mock.calls[0]?.[0]).toBe('/api/workbench/interactions/' + first)
})

it.each(['request', 'conversation', 'project'])(
  '旧链接的 %s 不符时不替换为另一项',
  async (mismatch) => {
    vi.stubGlobal('fetch', async () => Response.json({ interaction: request(first) }))
    const target = { conversation, project, request: first, [mismatch]: second }
    page(<PendingLocation {...target} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('这条待办已失效')
    expect(screen.queryByText('保密')).not.toBeInTheDocument()
  },
)

it('工作时间线不会给缺少选项的历史审批补造决定', () => {
  const send = vi.fn()
  page(
    <TimelineEntry
      entry={{
        kind: 'approval',
        key: first,
        approval: {
          id: first,
          token: 'test-only',
          command: '',
          cwd: '',
          reason: '',
          state: 'pending',
          decision: null,
          step: null,
          dependents: [],
          afterDecline: false,
        },
      }}
      directory={null}
      waiting={[{ id: first, kind: 'tool_approval', prompt: {} }]}
      answering={false}
      onAnswer={send}
    />,
  )
  expect(screen.getByRole('status')).toHaveTextContent(messages.shell.pending.noOptions)
  expect(screen.queryByRole('button')).toBeNull()
  expect(send).not.toHaveBeenCalled()
})

it.each([
  [{ kind: 'business', call_id: second, status: 'succeeded' }, '执行成功'],
  [{ kind: 'business', call_id: second, status: 'unknown' }, '结果未知'],
  [{ kind: 'codex', delivery: 'sent', outcome: null }, '已发送，尚未收到执行器回执'],
  [
    { kind: 'codex', delivery: 'resolved', outcome: 'declined' },
    '执行器已确认收到答复 · 操作已拒绝',
  ],
] as const)('回读原决定与实际结果 %j', async (receipt, text) => {
  const item = request(first, 'consumed')
  const get = vi.fn(async () =>
    Response.json({
      interaction: { ...item, kind: 'tool_approval', decision: { ...item.decision, receipt } },
    }),
  )
  vi.stubGlobal('fetch', get)
  page(<PendingLocation request={first} conversation={conversation} project={project} />)
  expect(await screen.findByText(text)).toBeVisible()
  expect(screen.queryByText('保密')).not.toBeInTheDocument()
  expect(screen.queryByRole('button')).toBeNull()
  expect(get).toHaveBeenCalledTimes(1)
})

it.each([true, false])('取消后从原待办核实整单中断及费用，核对会话匹配 %s', async (same) => {
  const original = request(first, 'cancelled')
  const interaction = {
    ...original,
    where: { ...original.where, task: { ...original.where.task, state: 'CANCELLED' } },
  }
  const sheet = {
    ...backendFixture.steps.task,
    state: 'CANCELLED',
    task_id: task,
    session_id: same ? conversation : second,
    project_id: project,
  }
  const result = {
    ...backendFixture.steps,
    task: sheet,
    control: {
      revision: 4,
      snapshot: 'sha256:' + 'a'.repeat(64),
      cancellation: { turn: 'queued', fees_pending: true, calls: [] },
    },
  }
  const get = vi.fn(async (path: string) =>
    Response.json(path.endsWith('/steps') ? result : { interaction }),
  )
  vi.stubGlobal('fetch', get)
  page(<PendingLocation request={first} conversation={conversation} project={project} />)
  expect(await screen.findByText('该事项已取消')).toBeVisible()
  await waitFor(() =>
    expect(get.mock.calls.map((c) => c[0])).toEqual([
      '/api/workbench/interactions/' + first,
      '/api/workbench/tasks/' + task + '/steps',
    ]),
  )
  if (same) {
    const section = await screen.findByRole('region', { name: '委托已取消' })
    expect(section).toHaveTextContent('已排队请求中断原回合。')
    expect(section).toHaveTextContent('费用待核实。')
  } else {
    expect(screen.queryByRole('region', { name: '委托已取消' })).not.toBeInTheDocument()
  }
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
})
