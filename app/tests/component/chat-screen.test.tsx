import { defaultTurnModels } from '../fixtures/turn-model'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ConversationView } from '@/app/[locale]/(dashboard)/workbench/projects/[project]/c/[conversation]/conversation-view'
import { MemoryScreen } from '@/features/memory/ui/memory-screen'
import { ChatScreen } from '@/features/chat'
import { WorkScreen } from '@/features/work'
import { CostLine } from '@/features/usage'
import { WorkbenchProvider } from '@/lib/workbench/context'
import { ConversationEventsProvider } from '@/lib/workbench/conversation-events'
import messages from '@/messages/zh-CN.json'

const pushed = vi.fn()
const replaced = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushed, replace: replaced }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/zh-CN/workbench',
}))

// 样例：不属于项目的那段聊天（真后端录的）
const full = join(process.cwd(), 'preview/fixtures/full')
const manifest = JSON.parse(readFileSync(join(full, 'manifest.json'), 'utf8')) as {
  pages: { title: string; path: string }[]
  responses: { method: string; path: string; file: string }[]
}
const CHAT = manifest.pages
  .find((page) => page.title.startsWith('聊天（不属于项目'))!
  .path.split('/')
  .pop()!
const IN_PROJECT = manifest.pages
  .find((page) => page.title.startsWith('项目里的聊天'))!
  .path.split('/')
  .pop()!

function sample(path: string): unknown {
  const found = manifest.responses.find((each) => each.method === 'GET' && each.path === path)
  return found ? JSON.parse(readFileSync(join(full, found.file), 'utf8')) : null
}

class FakeEventSource extends EventTarget {
  static last: FakeEventSource | null = null
  onopen: (() => void) | null = null
  onmessage: ((message: { data: string }) => void) | null = null
  onerror: (() => void) | null = null
  constructor(public url: string) {
    super()
    FakeEventSource.last = this
    queueMicrotask(() => this.onopen?.())
  }
  close() {}
}

type Call = { method: string; path: string; body: unknown; csrf: string | null }
let calls: Call[] = []
let events: unknown[] | null = null
let workReplies: ((path: string, method: string) => Response | undefined) | undefined

function answer(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

beforeEach(() => {
  replaced.mockClear()
  pushed.mockClear()
  calls = []
  events = null
  workReplies = undefined
  sessionStorage.clear()
  vi.stubGlobal('EventSource', FakeEventSource)
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit = {}) => {
      const path = String(input).split('?')[0]
      const method = init.method ?? 'GET'
      const headers = (init.headers ?? {}) as Record<string, string>
      calls.push({
        method,
        path,
        body: init.body ? JSON.parse(String(init.body)) : undefined,
        csrf: headers['X-CSRF-Token'] ?? null,
      })
      const custom = workReplies?.(path, method)
      if (custom) return custom
      if (path === '/api/workbench/turn-models') return answer(defaultTurnModels)
      if (method === 'POST' && path.endsWith('/turns'))
        return answer({ request_id: JSON.parse(String(init.body)).request_id, ok: true }, 202)
      if (method === 'POST' && path.endsWith('/interrupt'))
        return answer({ ...JSON.parse(String(init.body)), status: 'pending' }, 202)
      if (method !== 'GET') return answer({ request_id: 'r', ok: true }, 202)
      if (path.endsWith('/events') && events) return answer({ events, next_cursor: null })
      const body = sample(path)
      return body ? answer(body) : answer({ code: 'not_found' }, 404)
    }),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function page(conversation: string = CHAT, content?: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <NextIntlClientProvider locale="zh-CN" messages={messages}>
      <QueryClientProvider client={client}>
        <WorkbenchProvider
          csrfToken="csrf-for-test"
          locale="zh-CN"
          user={{ actorId: 'person-a', name: 'tester', email: null }}
        >
          {content ?? (
            <ConversationEventsProvider conversation={conversation}>
              <ChatScreen
                conversation={conversation}
                cost={<CostLine conversation={conversation} />}
              />
            </ConversationEventsProvider>
          )}
        </WorkbenchProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  )
}

function event(cursor: number, type: string, payload: Record<string, unknown>) {
  return {
    id: `00000000-0000-4000-8000-${String(cursor).padStart(12, '0')}`,
    session_id: CHAT,
    cursor,
    kind: 'x',
    type,
    payload,
    task_id: null,
    attempt_id: null,
    created_at: '2026-10-04T00:00:00Z',
  }
}

describe('聊天页', () => {
  it('尚无模型用量也能核对程序原账项，待核笔数不当成模型次数', async () => {
    const reference = crypto.randomUUID()
    events = []
    const first = manifest.responses.find((row) => row.path.endsWith('/usage'))!
    const empty = sample(first.path) as { calls: number }
    expect(empty.calls).toBe(0)
    workReplies = (path) => {
      if (path === '/api/web/v1/cross-app/links')
        return answer({
          app: 'knowbench',
          targets: { knowservice: { web_base_url: 'https://account.example.test' } },
        })
      if (path.endsWith('/usage'))
        return answer({
          ...empty,
          pending_receipts: 2,
          receipts: [
            { reference, currency: 'CNY', kind: 'script', occurred: '2026-12-17T12:00:00Z' },
          ],
        })
    }
    page()
    const button = await screen.findByRole('button', { name: messages.usage.button })
    expect(button).toHaveTextContent(messages.usage.check)
    expect(screen.queryByTestId('cost-amount')).toBeNull()
    fireEvent.click(button)
    expect(await screen.findByText(messages.usage.none)).toBeVisible()
    expect(screen.getByText(/2 笔计量待核/)).toBeVisible()
    const link = await screen.findByRole('link', { name: /查原账项 · 程序/ })
    expect(new URL(link.getAttribute('href')!).searchParams.get('usage_ref')).toBe(reference)
    expect(calls.every((c) => c.method === 'GET')).toBeTruthy()
  })

  it('清除已失效的模型选择时保留手填的本轮上限', async () => {
    const inherited = {
      provider: 'local',
      model: 'one',
      credential_id: crypto.randomUUID(),
      connection_id: crypto.randomUUID(),
      connection_name: '本机',
      revision: 1,
      destination: null,
    }
    let changed = false
    workReplies = (path) =>
      path === '/api/workbench/turn-models'
        ? answer({
            ...defaultTurnModels,
            budget_scene: 'chat',
            basis: (changed ? 'a' : 'b').repeat(64),
            inherited,
            source: 'personal',
            options: [inherited, { ...inherited, model: 'two' }],
          })
        : undefined
    page()
    const section = within(await screen.findByRole('region', { name: '本次模型' }))
    fireEvent.click(await section.findByRole('button', { name: '调整' }))
    fireEvent.change(section.getByRole('combobox'), {
      target: { value: inherited.credential_id + ' two' },
    })
    const label = '平台预算上限（元）'
    fireEvent.change(section.getByLabelText(label), { target: { value: '0.0007' } })
    changed = true
    fireEvent.click(section.getByRole('button', { name: '重新核对' }))
    fireEvent.click(await section.findByRole('button', { name: '清除本次指定' }))
    expect(section.getByLabelText(label)).toHaveValue('0.0007')
    expect(section.getByText(/沿用个人设置/)).toBeInTheDocument()
  })

  it('项目里的聊天保留文件入口，只提供项目链接，不取得目录与本机凭据', async () => {
    page(IN_PROJECT)
    const rail = await screen.findByRole('complementary', { name: '结果' })
    expect(within(rail).getByRole('button', { name: '文件' })).toBeInTheDocument()
    expect(within(rail).queryByRole('button', { name: '终端' })).toBeNull()
    expect(within(rail).queryByRole('button', { name: '改动' })).toBeNull()
    // 窗口窄于 1024 也不整个藏起来（原来是 lg 才显示）
    expect(rail.className).toContain('sm:flex')
    expect(rail.className).not.toContain('lg:flex')
    fireEvent.click(within(rail).getByRole('button', { name: '文件' }))
    expect(await within(rail).findByText(messages.chat.fileNotice)).toBeInTheDocument()
    expect(within(rail).getByRole('link', { name: messages.chat.openProject })).toHaveAttribute(
      'href',
      expect.stringContaining('/projects/'),
    )
    expect(
      calls.some(
        (c) =>
          c.path.includes('/local-ticket') ||
          c.path.includes('/fs/') ||
          c.path.startsWith('http://127.0.0.1'),
      ),
    ).toBe(false)
    cleanup()
    page()
    await screen.findByRole('textbox')
    expect(screen.queryByRole('complementary', { name: '结果' })).toBeNull()
  })

  it('空回复完成后提示查回原申请，不自动续问', async () => {
    events = [
      event(1, 'turn/requested', { request_id: 'r1', text: '核对订单', by: 'user' }),
      event(2, 'turn/accepted', { request_id: 'r1', thread_id: 'current', turn: { id: 't1' } }),
      event(3, 'turn/started', { threadId: 'current', turn: { id: 't1' } }),
      event(4, 'item/completed', {
        threadId: 'current',
        turnId: 't1',
        item: { type: 'agentMessage', id: 'a1', text: '  ' },
      }),
      event(5, 'turn/completed', { threadId: 'current', turn: { id: 't1', status: 'completed' } }),
    ]
    page()
    expect(await screen.findByText(messages.conversation.emptyReply)).toBeVisible()
    expect(
      calls.filter((call) => call.method === 'POST' && call.path.endsWith('/turns')),
    ).toHaveLength(0)
  })

  it('一段答完了的聊天：三轮、花了多少', async () => {
    page()
    expect(await screen.findByText('片仔癀 2025 年的毛利率是多少？')).toBeInTheDocument()
    // 第一句话出现两处：气泡里，和顶部的标题（对话的名字默认取第一句话）
    await waitFor(() =>
      expect(screen.getAllByText('毛利率和净利率有什么区别？用三句话说清楚。')).toHaveLength(2),
    )
    // 「没有数据」卡片已删（decisions 10-29「发版前补齐」①）：查不到的照模型的回答说
    expect(screen.queryByText('600436 的数据还没有入库')).toBeNull()
    // 过程收成一行；模型的思考不出现
    expect(screen.getByRole('button', { name: /调用了 1 次工具/ })).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('The user is asking')
    // 输入框下面的花费小字：三次调用相加，和后端的合计一样
    const usage = sample(`/api/workbench/sessions/${CHAT}/usage`) as { cost: string }
    expect(screen.getByTestId('cost-amount').textContent).toBe(`¥${Number(usage.cost).toFixed(3)}`)
    // 都答完了：是发送钮，不是停止钮
    expect(screen.getByRole('button', { name: '发送' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: '停止' })).toBeNull()
    // 标题和「未归入项目」
    await waitFor(() => expect(screen.getByText('未归入项目')).toBeInTheDocument())
    expect(screen.getByRole('button', { name: '放进项目' })).toBeInTheDocument()
  })

  it('正在答的时候：说得出在干什么，发送钮变成停止钮，确认回执到达才显示已停止', async () => {
    events = [
      event(1, 'turn/requested', {
        request_id: 'r1',
        command_id: 'cmd',
        text: '宁德时代的毛利率？',
        by: 'user',
      }),
      event(2, 'turn/accepted', {
        request_id: 'r1',
        command_id: 'cmd',
        thread_id: 'current',
        turn: { id: 't1' },
      }),
      event(3, 'turn/started', { threadId: 'current', turn: { id: 't1' } }),
      event(4, 'item/started', {
        threadId: 'current',
        turnId: 't1',
        item: { type: 'mcpToolCall', id: 'c1', server: 's', tool: 'query', arguments: {} },
      }),
    ]
    page()
    expect(await screen.findByText(/正在调用工具/)).toBeInTheDocument()
    const stop = screen.getByRole('button', { name: '停止' })
    expect(screen.queryByRole('button', { name: '发送' })).toBeNull()
    // 专家、转为工作在答的时候点不了
    expect(screen.getByRole('button', { name: '转为工作' })).toBeDisabled()

    fireEvent.click(stop)
    await waitFor(() => expect(calls.some((call) => call.path.endsWith('/interrupt'))).toBe(true))
    const sent = calls.find((call) => call.path.endsWith('/interrupt'))!
    expect(sent).toMatchObject({
      method: 'POST',
      body: { request_id: 'r1', turn_id: 't1', operation_id: expect.any(String) },
      csrf: 'csrf-for-test',
    })
    expect(await screen.findByText(/正在等这一轮的停止回执/)).toBeInTheDocument()
    expect(stop).toBeDisabled()
    // 实时流里来了「被停下」：停止钮变回发送钮，页面说这一轮被停下了
    await waitFor(() => expect(FakeEventSource.last).not.toBeNull())
    act(() => {
      FakeEventSource.last!.onmessage!({
        data: JSON.stringify(
          event(5, 'turn/completed', {
            threadId: 'current',
            turn: { id: 't1', status: 'interrupted' },
          }),
        ),
      })
    })
    expect(await screen.findByText('这一轮被你停下了。')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '停止' })).toBeNull()
  })

  it('发一句话：发到这段对话，发出去之后输入框清空', async () => {
    page()
    await screen.findByText('片仔癀 2025 年的毛利率是多少？')
    const box = screen.getByRole('textbox', { name: '对它说' })
    fireEvent.change(box, { target: { value: '那净利率呢？' } })
    fireEvent.click(screen.getByRole('button', { name: '发送' }))
    await waitFor(() => expect(calls.some((call) => call.path.endsWith('/turns'))).toBe(true))
    expect(calls.find((call) => call.path.endsWith('/turns'))).toMatchObject({
      method: 'POST',
      body: { text: '那净利率呢？' },
      csrf: 'csrf-for-test',
    })
    await waitFor(() => expect(box).toHaveValue(''))
  })
})

it('retains the unsent second draft when the first send is acknowledged', async () => {
  const original = vi.mocked(fetch).getMockImplementation()!
  const gate = Promise.withResolvers<void>()
  vi.stubGlobal('fetch', async (url: string, options: RequestInit = {}) => {
    if (url.endsWith('/turns')) await gate.promise
    return original(url, options)
  })
  page()
  await screen.findByText('片仔癀 2025 年的毛利率是多少？')
  const box = screen.getByRole('textbox', { name: '对它说' })
  fireEvent.change(box, { target: { value: 'first question' } })
  fireEvent.click(screen.getByRole('button', { name: '发送' }))
  fireEvent.change(box, { target: { value: 'second question' } })
  expect(box).toHaveValue('second question')
  await act(async () => gate.resolve())
  await waitFor(() => expect(calls.filter((c) => c.path.endsWith('/turns'))).toHaveLength(1))
  expect(box).toHaveValue('second question')
  expect(calls.filter((c) => c.path.endsWith('/turns')).map((c) => c.body)).toEqual([
    {
      text: 'first question',
      resources: { mode: 'session' },
      request_id: expect.any(String),
      expected_revision: 0,
      model_choice: {
        basis: defaultTurnModels.basis,
        selected: null,
        platform_budget: { scene: 'chat', currency: 'CNY' },
      },
    },
  ])
})

it('offers retry after the projects service fails', async () => {
  const original = vi.mocked(fetch).getMockImplementation()!
  let failed = false
  vi.stubGlobal('fetch', async (url: string, options: RequestInit = {}) => {
    if (url.split('?')[0].endsWith('/projects')) {
      failed = true
      return answer({ code: 'unavailable' }, 503)
    }
    return original(url, options)
  })
  page()
  fireEvent.click(await screen.findByRole('button', { name: '放进项目' }))
  expect(await screen.findByText(messages.projectPicker.failed)).toBeVisible()
  expect(failed).toBe(true)
})

it('checks project membership before opening the event stream', async () => {
  page(IN_PROJECT, <ConversationView project="different-project" conversation={IN_PROJECT} />)
  expect(await screen.findByRole('alert')).toHaveTextContent(messages.chat.unavailable)
  expect(calls.some((row) => row.path.endsWith('/events'))).toBe(false)
})

it('distinguishes a failed memory read and keeps edits typed while saving', async () => {
  const m = messages.memory
  const pending = Promise.withResolvers<void>()
  const row = {
    id: 'ffea6766-5b87-4d3f-8232-44d969e5d9ba',
    kind: 'fact',
    text: 'saved',
    enabled: true,
    created_at: '2026-11-28T00:00:00Z',
    updated_at: '2026-11-28T00:00:00Z',
  }
  let available = false
  const service = vi.fn(async (_url: string, opts: RequestInit = {}) => {
    if ((opts.method ?? 'GET') === 'GET')
      return available ? answer({ memories: [row] }) : answer({}, 503)
    await pending.promise
    return answer({ memory: row })
  })
  vi.stubGlobal('fetch', service)
  page(CHAT, <MemoryScreen />)
  expect(await screen.findByRole('alert')).toHaveTextContent(m.readFailed)
  available = true
  fireEvent.click(screen.getByRole('button', { name: m.retry }))
  await screen.findByText('saved')
  const box = screen.getByLabelText(m.addLabel)
  fireEvent.change(box, { target: { value: 'first' } })
  fireEvent.click(screen.getByRole('button', { name: m.add }))
  fireEvent.change(box, { target: { value: 'second' } })
  await act(async () => pending.resolve())
  await waitFor(() => expect(screen.getByRole('button', { name: m.add })).toBeEnabled())
  expect(box).toHaveValue('second')
})

it('navigates a chat to its assigned project after the server accepts it', async () => {
  const list = sample('/api/workbench/projects') as {
    projects: { id: string; title: string; archived: boolean }[]
  }
  const first = list.projects.find((row) => !row.archived)!
  page()
  fireEvent.click(await screen.findByRole('button', { name: '放进项目' }))
  const dialog = within(await screen.findByRole('dialog'))
  fireEvent.click(await dialog.findByRole('button', { name: new RegExp(first.title) }))
  await waitFor(() =>
    expect(replaced).toHaveBeenCalledWith('/zh-CN/workbench/projects/' + first.id + '/c/' + CHAT),
  )
  expect(calls.find((c) => c.path.endsWith('/project'))?.body).toEqual({ project_id: first.id })
})

it.each(['stale_state_version', 'machine_not_connected', 'no_sandbox'] as const)(
  '只在确认后原子转换，撤销、失败、重开都保留原聊天的未发送输入 (%s)',
  async (code) => {
    const path = '/api/workbench/sessions/' + CHAT
    const projects = (
      sample('/api/workbench/projects') as {
        projects: { id: string; title: string; environment_id: string; archived: boolean }[]
      }
    ).projects
    const project = projects.find((row) => !row.archived)!
    const review = {
      session_id: CHAT,
      project_id: project.id,
      project_title: project.title,
      environment_id: project.environment_id,
      environment_name: '核对电脑',
      kind: 'work',
      directory: '/home/selected/project',
      sandbox_id: '10000000-0000-4000-8000-000000000002',
      expected_revision: 4,
      cursor: 10,
      selection_revision: 8,
      capabilities: ['保留文档分析'],
      scope_digest: 'a'.repeat(64),
    }
    workReplies = (url, method) => {
      if (url === path + '/work-preview') return answer(review)
      if (method === 'POST' && url === path + '/kind') return answer({ code }, 409)
    }
    page()
    const draft = '还没有发出的工作问题'
    fireEvent.change(await screen.findByRole('textbox'), { target: { value: draft } })
    async function choose() {
      const open = screen.getByRole('button', { name: messages.chat.intoWork })
      await waitFor(() => expect(open).toBeEnabled())
      fireEvent.click(open)
      const dialog = await screen.findByRole('dialog')
      fireEvent.click((await within(dialog).findAllByText(project.title))[0])
      expect(await screen.findByText(review.directory)).toBeInTheDocument()
      expect(screen.getByText('保留文档分析')).toBeInTheDocument()
    }
    await choose()
    fireEvent.click(screen.getByRole('button', { name: messages.chat.review.cancel }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(calls.filter((x) => x.method === 'POST')).toHaveLength(0)
    await choose()
    fireEvent.click(screen.getByRole('button', { name: messages.chat.review.confirm }))
    expect(await screen.findByText(messages.chat.review.error[code])).toBeInTheDocument()
    expect(calls.filter((x) => x.method === 'POST')).toEqual([
      { path: path + '/kind', method: 'POST', body: review, csrf: 'csrf-for-test' },
    ])
    if (code !== 'stale_state_version') {
      const dialog = within(screen.getByRole('dialog'))
      expect(dialog.getByRole('link')).toHaveAttribute(
        'href',
        '/zh-CN/workbench/settings/computer' +
          (code === 'machine_not_connected' ? '#link-status' : '#agent-token'),
      )
      fireEvent.click(dialog.getByRole('button', { name: messages.chat.review.retry }))
      await dialog.findByText(review.directory)
      expect(calls.filter((x) => x.method === 'POST')).toHaveLength(1)
    }
    expect(replaced).not.toHaveBeenCalled()
    cleanup()
    page()
    expect(await screen.findByRole('textbox')).toHaveValue(draft)
    cleanup()
    page(IN_PROJECT)
    expect(await screen.findByRole('textbox')).toHaveValue('')
  },
)

it('项目内聊天转工作遇到回包中断，查原会话且不重发', async () => {
  const path = '/api/workbench/sessions/' + IN_PROJECT
  const view = sample(path) as { session: { project_id: string } }
  const project = view.session.project_id
  const review = {
    session_id: IN_PROJECT,
    project_id: project,
    project_title: '项目',
    environment_id: '10000000-0000-4000-8000-000000000003',
    environment_name: '电脑',
    kind: 'work',
    directory: '/home/existing',
    sandbox_id: '10000000-0000-4000-8000-000000000002',
    expected_revision: 4,
    cursor: 10,
    selection_revision: 8,
    capabilities: [],
    scope_digest: 'b'.repeat(64),
  }
  let committed = false
  workReplies = (url, method) => {
    if (url === path + '/work-preview') return answer(review)
    if (url === path + '/kind' && method === 'POST') {
      committed = true
      throw new TypeError('no response')
    }
    if (url === path && committed)
      return answer({
        ...view,
        session: {
          ...view.session,
          kind: 'work',
          environment_id: review.environment_id,
          project_root: review.directory,
        },
      })
  }
  page(IN_PROJECT)
  const open = await screen.findByRole('button', { name: messages.chat.intoWork })
  await waitFor(() => expect(open).toBeEnabled())
  fireEvent.click(open)
  expect(await screen.findByText(review.directory)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: messages.chat.review.confirm }))
  await waitFor(() =>
    expect(replaced).toHaveBeenCalledWith(
      '/zh-CN/workbench/projects/' + project + '/c/' + IN_PROJECT,
    ),
  )
  expect(calls.filter((x) => x.method === 'POST')).toHaveLength(1)
  expect(calls.filter((x) => x.path === path && x.method === 'GET').length).toBeGreaterThan(1)
})

it('项目外聊天选择请专家只进入预览，取消不改变归属', async () => {
  const projects = (
    sample('/api/workbench/projects') as {
      projects: { title: string; id: string; archived: boolean }[]
    }
  ).projects
  const project = projects.find((item) => !item.archived)!
  page()
  const ask = await screen.findByRole('button', { name: messages.conversation.askExpert })
  await waitFor(() => expect(ask).toBeEnabled())
  fireEvent.click(ask)
  const dialog = await screen.findByRole('dialog')
  fireEvent.click((await within(dialog).findAllByText(project.title))[0])
  await waitFor(() =>
    expect(pushed).toHaveBeenCalledWith(
      '/zh-CN/workbench/projects/' + project.id + '/expert/new?from=' + CHAT,
    ),
  )
  expect(calls.some((row) => row.method !== 'GET')).toBe(false)
  expect(screen.getByText(messages.chat.noProject)).toBeInTheDocument()
})

it('来源消息只链接已关联的专家会话', async () => {
  const pid = '77777777-7777-4777-8777-777777777777'
  const tid = '99999999-9999-4999-8999-999999999999'
  const prompt = event(1, 'turn/requested', { text: '提交的问题', request_id: 'source' })
  events = [
    prompt,
    event(2, 'expert/delegation', { project_id: pid, match_task_id: tid, source_event: prompt.id }),
    event(3, 'expert/delegation', { project_id: pid, match_task_id: pid, source_event: tid }),
  ]
  page()
  expect(await screen.findByRole('link', { name: /查看关联的专家委托/ })).toHaveAttribute(
    'href',
    '/zh-CN/workbench/projects/' + pid + '/expert/new?from=' + CHAT + '&formalMatch=' + tid,
  )
})

it.each([
  ['chat', 'verification_required'],
  ['work', 'verification_required'],
  ['work', 'device_hold'],
] as const)('原命令 %s 查回 %s 时显示原因并保留按原请求停止', async (kind, status) => {
  const conversation =
    kind === 'chat'
      ? CHAT
      : manifest.pages
          .find((p) => p.title.startsWith('工作（'))!
          .path.split('/')
          .pop()!
  const request = crypto.randomUUID()
  const command = crypto.randomUUID()
  const receiptPath = '/api/workbench/turn-requests/' + request
  events = [
    {
      ...event(1, 'turn/requested', {
        request_id: request,
        command_id: command,
        text: 'test',
        by: 'user',
      }),
      session_id: conversation,
    },
  ]
  workReplies = (path, method) =>
    method === 'GET' && path === receiptPath
      ? answer({
          request_id: request,
          command_id: command,
          kind,
          session_id: conversation,
          session_revision: 1,
          entry: 'first',
          project_id: null,
          cursor: 1,
          status,
          turn_id: null,
        })
      : undefined
  page(
    conversation,
    <ConversationEventsProvider conversation={conversation}>
      {kind === 'chat' ? (
        <ChatScreen conversation={conversation} />
      ) : (
        <WorkScreen conversation={conversation} />
      )}
    </ConversationEventsProvider>,
  )
  if (status === 'device_hold') {
    expect(await screen.findByText(/这轮工作还没派出/)).toBeVisible()
    expect(screen.getByRole('link', { name: '接入电脑' })).toHaveAttribute(
      'href',
      '/zh-CN/workbench/settings/computer',
    )
    expect(screen.queryByText(messages.conversation.composer.stopCheck)).toBeNull()
  } else {
    expect(await screen.findByText(messages.conversation.composer.stopCheck)).toBeInTheDocument()
  }
  expect(calls.filter((c) => c.method === 'POST')).toEqual([])
  const stop = screen.getByRole('button', { name: '停止' })
  expect(stop).toBeEnabled()
  fireEvent.click(stop)
  await waitFor(() => expect(stop).toBeDisabled())
  expect(calls.filter((c) => c.method === 'POST')).toMatchObject([
    {
      path: '/api/workbench/sessions/' + conversation + '/interrupt',
      body: { request_id: request, turn_id: null },
    },
  ])
})

it.each(['chat', 'work'] as const)('在%s的原问题下先选账号，核对后只提交一次', async (kind) => {
  const sid =
    kind === 'chat'
      ? CHAT
      : manifest.pages
          .find((p) => p.title.startsWith('工作（'))!
          .path.split('/')
          .pop()!
  const id = crypto.randomUUID()
  const choice = {
    key: 'inspect',
    connection_id: crypto.randomUUID(),
    revision: 2,
    name: '项目组',
    account: '同事邮箱',
    service: '信箱',
    operation: '查收回执',
    description: '仅查询回执',
    effect: 'read',
    proof: 'a'.repeat(64),
    selected: false,
  }
  const matches = [
    choice,
    { ...choice, account: '工作邮箱', proof: 'b'.repeat(64), connection_id: crypto.randomUUID() },
  ]
  const item = {
    id,
    request_id: 'source',
    turn_id: 'turn',
    raised_at: '2026-12-18T04:00:00Z',
    status: 'open',
    temporary: kind === 'chat',
    demand: {
      reference: null,
      operation: '查收回执',
      reason: '需要查询邮件是否送达',
      account: null,
      service: null,
    },
    choice: null,
    reason: null,
    decision_id: null,
    revision: 4,
    platform_budget: { currency: 'CNY', limit: '0.18', scene: kind },
    options: matches,
    continuation_turn: null,
    call_ids: [],
    continuation_id: null,
  }
  const root = '/api/workbench/sessions/' + sid + '/operation-needs'
  let current: unknown = item
  events = [
    event(1, 'turn/requested', { request_id: 'source', text: '请查送达情况' }),
    event(2, 'turn/accepted', { request_id: 'source', thread_id: 'thread', turn: { id: 'turn' } }),
    event(3, 'turn/started', { threadId: 'thread', turn: { id: 'turn' } }),
    event(4, 'item/started', {
      threadId: 'thread',
      turnId: 'turn',
      item: {
        id: 'helper',
        type: 'mcpToolCall',
        server: 'sunmoon_capabilities',
        tool: 'request_session_operation',
      },
    }),
    event(5, 'capability/operation_needed', { request_id: 'source', need_id: id }),
    event(6, 'item/completed', {
      threadId: 'thread',
      turnId: 'turn',
      item: {
        id: 'helper',
        type: 'mcpToolCall',
        server: 'sunmoon_capabilities',
        tool: 'request_session_operation',
        status: 'completed',
      },
    }),
    event(7, 'turn/completed', { threadId: 'thread', turn: { id: 'turn', status: 'completed' } }),
  ].map((e) => ({ ...e, session_id: sid }))
  workReplies = (path, method) => {
    if (path === root) return answer({ session_id: sid, items: [current] })
    if (method === 'POST' && path === root + '/' + id) {
      current = {
        ...item,
        status: 'waiting',
        choice: matches[1],
        options: [],
        decision_id: (calls.at(-1)!.body as { decision_id: string }).decision_id,
      }
      return answer(current)
    }
  }
  function open() {
    page(
      sid,
      <ConversationEventsProvider conversation={sid}>
        {kind === 'chat' ? <ChatScreen conversation={sid} /> : <WorkScreen conversation={sid} />}
      </ConversationEventsProvider>,
    )
  }
  open()
  const enable = await screen.findByRole('button', {
    name: item.temporary ? '仅为本题启用并继续' : '启用并继续',
  })
  expect(enable).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: /调用了 1 次工具/ }))
  expect(screen.getByText('申请启用操作')).toBeVisible()
  expect(screen.queryByText(/次数据/)).toBeNull()
  expect(screen.getByText(/0\.18 元/)).toBeVisible()
  fireEvent.click(screen.getByRole('radio', { name: /工作邮箱/ }))
  fireEvent.click(screen.getByRole('button', { name: '高级' }))
  expect(screen.getByText('仅查询回执')).toBeVisible()
  const submitted = () => calls.filter((c) => c.method === 'POST')
  expect(submitted()).toEqual([])
  fireEvent.click(enable)
  fireEvent.click(enable)
  expect(await screen.findByText('已选，等待上一轮结束')).toBeVisible()
  expect(submitted()).toMatchObject([
    {
      path: root + '/' + id,
      csrf: 'csrf-for-test',
      body: {
        action: item.temporary ? 'enable_once' : 'enable',
        platform_budget: item.platform_budget,
        revision: 4,
        proof: matches[1].proof,
      },
    },
  ])
  cleanup()
  events.push({
    ...event(8, 'turn/requested', {
      request_id: 'next',
      text: 'internal prompt',
      operation_need: id,
    }),
    session_id: sid,
  })
  open()
  expect(await screen.findByText('已选，等待上一轮结束')).toBeVisible()
  expect(screen.getAllByText('请查送达情况')).toHaveLength(1)
  expect(screen.queryByText('internal prompt')).toBeNull()
  const result = {
    ...item,
    choice: matches[1],
    status: 'completed',
    options: [],
    continuation_id: 'next',
    continuation_turn: 'second',
  }
  current = result
  fireEvent.click(screen.getByRole('button', { name: '核对进度' }))
  expect(await screen.findByText(/未查到这项操作的调用记录/)).toBeVisible()
  const callId = crypto.randomUUID()
  current = { ...result, call_ids: [callId] }
  fireEvent.click(screen.getByRole('button', { name: '核对进度' }))
  fireEvent.click(await screen.findByRole('button', { name: '查看第 1 条操作记录' }))
  await waitFor(() =>
    expect(
      vi
        .mocked(fetch)
        .mock.calls.some(
          ([url]) =>
            String(url) ===
            '/api/workbench/sessions/' + sid + '/capability-calls?call_id=' + callId,
        ),
    ).toBe(true),
  )
  expect(submitted()).toHaveLength(1)
})

it.each(['only', 'none'] as const)('把消息范围 %s 随原问发送一次，不写会话选项', async (mode) => {
  const sample = (await import('../fixtures/capabilities-v1.samples.json')).default.Selection
  const chosen = { ...sample, session_id: CHAT, script_skills: sample.skills }
  workReplies = (path, method) =>
    method === 'GET' && path.endsWith('/capabilities') ? answer(chosen) : undefined
  page()
  const box = await screen.findByRole('textbox', { name: '对它说' })
  fireEvent.change(box, { target: { value: '核对一次' } })
  const send = screen.getByRole('button', { name: '发送' })
  fireEvent.click(screen.getByRole('radio', { name: mode === 'none' ? '本次不用' : '仅本次' }))
  if (mode === 'only') {
    expect(send).toBeDisabled()
    const option = await screen.findByRole('checkbox', { name: /Office mail.*send/ })
    const bundled = screen.getByRole('checkbox', { name: /随包脚本/ })
    expect(bundled).toBeDisabled()
    fireEvent.click(option)
    expect(bundled).toBeDisabled()
    fireEvent.change(screen.getByRole('combobox', { name: '筛选资源来源' }), {
      target: { value: 'skill' },
    })
    expect(screen.queryByRole('checkbox', { name: /Office mail.*send/ })).toBeNull()
    expect(
      within(screen.getByRole('group', { name: '本条消息使用的工具与技能' })).getByText(
        /Office mail.*send/,
      ),
    ).toBeVisible()
  }
  await waitFor(() => expect(send).toBeEnabled())
  fireEvent.click(send)
  await waitFor(() => expect(calls.filter((c) => c.path.endsWith('/turns'))).toHaveLength(1))
  expect(calls.find((c) => c.path.endsWith('/turns'))?.body).toMatchObject({
    text: '核对一次',
    resources:
      mode === 'none' ? { mode } : { mode, revision: chosen.revision, refs: [chosen.tools[0]] },
  })
  expect(calls.some((c) => c.path.endsWith('/capabilities') && c.method !== 'GET')).toBe(false)
  await waitFor(() => expect(screen.getByRole('radio', { name: '沿用会话' })).toBeChecked())
})
