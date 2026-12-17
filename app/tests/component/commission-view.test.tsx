import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { commissionMenuSchema } from '@/contracts/workbench-v2'
import { CommissionView } from '@/features/expert/ui/commission-view'
import { WorkbenchProvider } from '@/lib/workbench/context'
import messages from '@/messages/zh-CN.json'
import { previewSample } from '../preview-sample'

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(window.location.search),
}))
vi.mock('@/features/expert/ui/expert-run-screen', () => ({
  ExpertRunScreen: ({ task }: { task: string }) => <div>{task}</div>,
}))

const single = commissionMenuSchema.parse(
  previewSample(
    'full',
    /\/commissions$/,
    (data) => (data.selected as { phase?: string } | null)?.phase === 'execution',
  ),
)
const { actor_id, filters } = single
const current = single.selected!
const second = '46eb7888-1ab8-4fe6-978e-01e4a9c8b693'
const delivered = {
  ...current,
  id: second,
  task_id: second,
  question: '第二笔交付',
  phase: 'delivered',
  state: 'SUCCEEDED',
  pending_ids: [],
  delivered_at: current.last_active_at,
  ended_at: current.last_active_at,
  history: [{ ...current.history[0], task_id: second, question: '第二笔交付', state: 'SUCCEEDED' }],
  delivery: {
    id: 'a0507c05-3496-4406-9701-0045f577b02b',
    version: 1,
    content: { 回执: '仅本单可见' },
  },
}
const multiple = { ...single, commissions: [...single.commissions, delivered] }
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
const request = vi.fn<typeof fetch>()
beforeEach(() => {
  vi.stubGlobal('fetch', request)
  window.history.replaceState(null, '', '/expert')
})
afterEach(() => {
  vi.unstubAllGlobals()
  request.mockReset()
  client.clear()
  window.history.replaceState(null, '', '/')
})
function view() {
  return (
    <NextIntlClientProvider locale="zh-CN" messages={messages} timeZone="Asia/Shanghai">
      <QueryClientProvider client={client}>
        <WorkbenchProvider
          locale="zh-CN"
          csrfToken="test"
          user={{ actorId: actor_id, name: 'Test', email: null }}
        >
          <CommissionView project={filters.project_id} conversation={filters.session_id} />
        </WorkbenchProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>
  )
}
it('单笔只显示标题', async () => {
  request.mockResolvedValueOnce(Response.json(single))
  render(view())
  expect(await screen.findByText(current.task_id)).toBeVisible()
  expect(screen.getByRole('heading')).toHaveTextContent(current.question)
  expect(screen.queryByRole('button')).toBeNull()
})
it('换单失败保留原记录和正文，成功后只留一份当前记录，返回可继续阅读', async () => {
  request
    .mockResolvedValueOnce(Response.json(multiple))
    .mockResolvedValueOnce(Response.json({ code: 'unavailable' }, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ ...multiple, selected: delivered }))
    .mockResolvedValueOnce(Response.json(multiple))
  const { rerender } = render(view())
  const start = await screen.findByText(current.task_id)
  const history = screen.getByText(messages.commission.history)
  fireEvent.click(history)
  fireEvent.click(screen.getByRole('button', { name: current.question }))
  fireEvent.click(screen.getByRole('menuitemradio', { name: /第二笔交付/ }))
  expect(window.location.search).toBe('?commission=' + second)
  rerender(view())
  const retry = within(await screen.findByRole('alert')).getByRole('button')
  expect(screen.getByText(messages.commission.history)).toBe(history)
  expect(start).toBeVisible()
  expect(history.closest('details')).toHaveAttribute('open')
  fireEvent.click(retry)
  expect(await screen.findByText('仅本单可见')).toBeVisible()
  expect(screen.getByText(messages.commission.history)).not.toBe(history)
  expect(start).not.toBeInTheDocument()
  expect(screen.queryByText(current.task_id, { exact: false })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: messages.commission.showProcess }))
  expect(screen.getByText(second)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: messages.commission.showResult }))
  expect(screen.getByText('仅本单可见')).toBeVisible()
  window.history.replaceState(null, '', '/expert')
  rerender(view())
  expect(await screen.findByText(current.task_id)).toBeVisible()
  expect(screen.getAllByText(messages.commission.history)).toHaveLength(1)
  expect(screen.queryByText('仅本单可见')).toBeNull()
  expect(
    request.mock.calls.map(([url, init]) => [
      new URL(String(url), 'http://example.test').searchParams.get('selected'),
      init?.method ?? 'GET',
    ]),
  ).toEqual([
    [null, 'GET'],
    [second, 'GET'],
    [second, 'GET'],
    [null, 'GET'],
  ])
})
it.each(['actor', 'session', 'selected', 'task', 'denied'])(
  '新地址返回 %s 不符时收回旧正文和历史',
  async (kind) => {
    const reply = { ...multiple, selected: structuredClone(delivered) }
    if (kind === 'actor') reply.actor_id = second
    if (kind === 'session') reply.filters = { ...filters, session_id: second }
    if (kind === 'selected') reply.selected.id = current.id
    if (kind === 'task') reply.selected.history[0].task_id = current.task_id
    request
      .mockResolvedValueOnce(Response.json(multiple))
      .mockResolvedValueOnce(
        kind === 'denied'
          ? Response.json({ code: 'forbidden' }, { status: 403 })
          : Response.json(reply),
      )
    const { rerender } = render(view())
    expect(await screen.findByText(current.task_id)).toBeVisible()
    window.history.replaceState(null, '', '/expert?commission=' + second)
    rerender(view())
    expect(await screen.findByRole('link', { name: messages.commission.backProject })).toBeVisible()
    expect(screen.queryByText(messages.commission.history)).toBeNull()
    expect(screen.queryByText(current.task_id, { exact: false })).toBeNull()
    expect(screen.queryByText('仅本单可见')).toBeNull()
  },
)

it.each(['valid', 'other', 'denied', 'unverified'] as const)(
  '报告定位只展示原任务核过的步骤，%s',
  async (kind) => {
    const issue = crypto.randomUUID()
    const attempt = crypto.randomUUID()
    const task = crypto.randomUUID()
    window.history.replaceState(null, '', '/expert?commission=' + second + '&report=' + issue)
    request.mockResolvedValueOnce(
      Response.json({
        issue_id: issue,
        revision: 3,
        available: kind !== 'denied',
        closed: false,
        pending: null,
        feedback: [],
        preview: null,
        origin: {
          kind: 'expert',
          request_id: null,
          task_id: task,
          task_revision: 9,
          project_id: filters.project_id,
          session_id: filters.session_id,
          commission_id: kind === 'other' ? crypto.randomUUID() : second,
          step:
            kind === 'unverified'
              ? null
              : {
                  number: 3,
                  total: 4,
                  slot: 'compare',
                  attempt_id: attempt,
                  opened_at: '2026-12-17T10:00:00Z',
                },
        },
      }),
    )
    render(view())
    if (kind === 'valid' || kind === 'unverified') {
      const link = await screen.findByRole('link', { name: '查看原委托和交付' })
      expect(link.getAttribute('href')).toMatch(new RegExp('commission=' + second + '$'))
      if (kind === 'valid') {
        expect(screen.getByText(/第 3 步，共 4 步/)).toBeVisible()
        expect(screen.getByText(attempt, { exact: false })).toBeVisible()
      } else expect(screen.getByRole('status')).toHaveTextContent('没有可核对的具体步骤')
    } else {
      expect(await screen.findByRole('alert')).toHaveTextContent('无法核对')
      expect(screen.queryByRole('link')).toBeNull()
      expect(screen.queryByText(attempt, { exact: false })).toBeNull()
    }
    expect(request).toHaveBeenCalledTimes(1)
  },
)

it('报告与资源参数冲突时不请求其他委托', async () => {
  window.history.replaceState(
    null,
    '',
    '/expert?commission=' +
      second +
      '&report=' +
      crypto.randomUUID() +
      '&resource=' +
      crypto.randomUUID(),
  )
  render(view())
  expect(await screen.findByRole('alert')).toHaveTextContent('无法核对')
  expect(request).not.toHaveBeenCalled()
})
