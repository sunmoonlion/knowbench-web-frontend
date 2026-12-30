import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Review, Run } from '@/contracts/workbench-v2'

import { ExpertRunScreen } from '@/features/expert'
import { WorkbenchProvider } from '@/lib/workbench/context'
import { ConversationEventsProvider } from '@/lib/workbench/conversation-events'
import messages from '@/messages/zh-CN.json'
import backendFixture from '@/tests/fixtures/knowbase-run.json'
import dynamicFixture from '@/tests/fixtures/dynamic-run.json'
import { runSchema } from '@/contracts/workbench-v2'

const full = join(process.cwd(), 'preview/fixtures/full')
const manifest = JSON.parse(readFileSync(join(full, 'manifest.json'), 'utf8')) as {
  pages: { title: string; path: string }[]
  responses: { method: string; path: string; query: string; file: string }[]
}
function sample(path: string, query?: string): unknown {
  const found = manifest.responses.find(
    (each) =>
      each.method === 'GET' && each.path === path && (query === undefined || each.query === query),
  )
  return found ? JSON.parse(readFileSync(join(full, found.file), 'utf8')) : null
}
const conversationOf = (title: string) =>
  manifest.pages
    .find((page) => page.title.startsWith(title))!
    .path.split('/')
    .pop()!
const taskOf = (conversation: string) =>
  (sample('/api/workbench/tasks', `session_id=${conversation}`) as { tasks: { id: string }[] })
    .tasks[0].id

class FakeEventSource extends EventTarget {
  onopen: (() => void) | null = null
  onmessage: ((message: { data: string }) => void) | null = null
  onerror: (() => void) | null = null
  constructor(public url: string) {
    super()
    queueMicrotask(() => this.onopen?.())
  }
  close() {}
}

type Call = { method: string; path: string; body: unknown; csrf: string | null }
let calls: Call[] = []
let revision = 7,
  paused = false
let readFailure: number | null = null
let wrongTask = false
let withoutNow = false
let supplyingData = false
let withKnowbase = false
let methodView: Run | null = null
let adjudication = false
let dataPreparation = false

beforeEach(() => {
  calls = []
  revision = 7
  paused = false
  withoutNow = false
  supplyingData = false
  withKnowbase = false
  methodView = null
  readFailure = null
  wrongTask = false
  adjudication = false
  dataPreparation = false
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
      let body = method === 'GET' ? sample(path) : { ok: true }
      if (withKnowbase && method === 'GET' && path.endsWith('/steps')) body = backendFixture.steps
      if (withKnowbase && method === 'GET' && path.endsWith('/data')) body = backendFixture.data
      if (methodView && method === 'GET') {
        if (path.endsWith('/steps')) body = methodView
        const selected = path.match(/\/steps\/(\d+)$/)
        if (selected) body = { step: methodView.steps[Number(selected[1]) - 1] }
      }
      if (dataPreparation && method === 'GET' && body) {
        if (path.endsWith('/steps')) {
          const run = body as Run
          body = {
            ...run,
            position: null,
            steps: run.steps.map((step) => ({ ...step, status: 'pending', attempts: [] })),
            now: run.now && { ...run.now, step: { ...run.now.step, index: 0, title: '定数据' } },
          }
        }
        if (path.includes('/interactions/') && !path.endsWith('/events')) {
          const envelope = body as { interaction: Review }
          const review = envelope.interaction
          body = {
            ...envelope,
            interaction: {
              ...review,
              where: { ...review.where, step: null },
              pending: { ...review.pending, title: '数据准备已暂停' },
            },
          }
        }
      }
      if (adjudication && body && method === 'GET' && path.includes('/interactions/')) {
        const { interaction } = body as { interaction: Review }
        body = {
          interaction: {
            ...interaction,
            kind: 'review_adjudication',
            pending: {
              ...interaction.pending,
              title: '委托人裁定',
              options: [{ id: 'accept_delivery', label: '接收当前版本', consequence: '保留分歧' }],
            },
            subject: { ...interaction.subject, digest: 'a'.repeat(64) },
          },
        }
      }
      if (supplyingData && method === 'GET' && path.endsWith('/steps') && body) {
        const run = body as Run
        body = {
          ...run,
          task: { ...run.task, state: 'WAITING', waiting_reason: 'DATA' },
          now: run.now && {
            ...run.now,
            held: false,
            doing: { code: 'supplying', text: '采单已确认，正在等待数据服务完成采集与加工' },
          },
        }
      }
      if (withoutNow && method === 'GET' && path.endsWith('/steps') && body) {
        const run = body as Run
        body = {
          ...run,
          task: {
            ...run.task,
            state: 'WAITING',
            waiting_reason: 'ENVIRONMENT',
            active_interaction_id: null,
          },
          now: null,
        }
      }
      if (method === 'GET' && path.endsWith('/steps') && body) {
        if (readFailure) return Response.json({ code: 'not_available' }, { status: readFailure })
        const original = body as Run
        // Recorded scenarios have independent IDs. Bind each fixture to this route.
        const run = {
          ...original,
          task: {
            ...original.task,
            task_id: wrongTask ? crypto.randomUUID() : path.split('/').at(-2)!,
          },
        }
        body = run
        if (!run.control.cancellation) {
          body = {
            ...run,
            control: {
              ...run.control,
              snapshot: 'sha256:' + 'f'.repeat(64),
              revision,
              paused,
              native_turn: paused ? 'check' : null,
              fees_pending: paused,
            },
          }
        }
      }
      if (method === 'POST' && path.endsWith('/control')) {
        const proposal = JSON.parse(String(init.body))
        paused = proposal.action === 'pause'
        revision++
        body = {
          task_id: path.split('/').at(-2),
          ...(proposal.action === 'cancel'
            ? { state: 'CANCELLED' }
            : { action: proposal.action, paused }),
          operation_id: proposal.operation_id,
          control_revision: revision,
        }
      }
      return new Response(JSON.stringify(body ?? { code: 'not_found' }), {
        status: body ? 200 : 404,
        headers: { 'Content-Type': 'application/json' },
      })
    }),
  )
})

afterEach(() => vi.unstubAllGlobals())

function page(
  conversation: string,
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  return render(
    <NextIntlClientProvider locale="zh-CN" messages={messages} timeZone="Asia/Shanghai">
      <QueryClientProvider client={client}>
        <WorkbenchProvider csrfToken="csrf-for-test" locale="zh-CN">
          <ConversationEventsProvider conversation={conversation}>
            <ExpertRunScreen task={taskOf(conversation)} />
          </ConversationEventsProvider>
        </WorkbenchProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  )
}

describe('专家处理中', () => {
  it('accepts the backend dynamic view and shows selected methods and reasons', async () => {
    methodView = runSchema.parse(dynamicFixture)
    page(conversationOf('专家处理中'))
    expect(await screen.findByText('任务计划 · 第 1 版')).toBeInTheDocument()
    expect(await screen.findByText(/当前有效成果：第 1 版/)).toBeInTheDocument()
    expect(screen.getByText(/本次选择这个方法的原因/)).toBeInTheDocument()
  })

  it('排队时只回看授权时的模型和账号尾号', async () => {
    const view = runSchema.parse(dynamicFixture)
    methodView = runSchema.parse({
      ...view,
      task: {
        ...view.task,
        state: 'RECEIVED',
        plan: null,
        task_id: taskOf(conversationOf('专家处理中')),
        confirmed_models: [
          {
            role: 'reviewer',
            role_version: '1',
            source: 'task',
            model: 'pinned-review',
            provider: 'luna',
            connection_name: '项目核对账号',
            account_suffix: '123abc',
            revision: 2,
          },
        ],
      },
      now: null,
      position: null,
    })
    page(conversationOf('专家处理中'))
    fireEvent.click(await screen.findByText('委托时确认的模型'))
    expect(await screen.findByText(/pinned-review.*项目核对账号.*123abc/)).toBeVisible()
  })

  it('排队委托不显示专家正在执行第一个方法', async () => {
    const view = runSchema.parse(dynamicFixture)
    methodView = {
      ...view,
      task: { ...view.task, state: 'RECEIVED', plan: null },
      now: null,
      position: null,
      steps: view.steps.map((step) => ({ ...step, status: 'pending' })),
    }
    page(conversationOf('专家处理中'))
    expect(await screen.findByText('专家已选好，委托等待执行')).toBeInTheDocument()
    expect(screen.queryByText(/专家正在处理/)).toBeNull()
  })

  it('shows planning with no invented step or detail request', async () => {
    const view = runSchema.parse(dynamicFixture)
    methodView = {
      ...view,
      task: {
        ...view.task,
        state: 'RUNNING',
        plan: { version: null, planning: true, reason: null, history: [] },
      },
      steps: [],
      position: null,
    }
    page(conversationOf('专家处理中'))
    expect(await screen.findByText('正在安排方法与顺序')).toBeInTheDocument()
    expect(calls.some((call) => /\/steps\/\d+$/.test(call.path))).toBe(false)
  })

  it('retains plan revision reasons and distinguishes historical accepted results', async () => {
    const view = runSchema.parse(dynamicFixture)
    methodView = {
      ...view,
      task: {
        ...view.task,
        plan: {
          version: 2,
          planning: false,
          reason: '重新绑定已验收的输入',
          history: [
            { version: 1, reason: '初次安排' },
            { version: 2, reason: '重新绑定已验收的输入' },
          ],
        },
      },
      steps: view.steps.map((step) => ({ ...step, current_result: null })),
    }
    page(conversationOf('专家处理中'))
    expect(await screen.findByText('任务计划 · 第 2 版', { selector: 'p' })).toBeInTheDocument()
    expect(await screen.findByText(/下方保留的是历史成果/)).toBeInTheDocument()
    fireEvent.click(screen.getByText('查看计划调整记录'))
    expect(screen.getByText(/初次安排/)).toBeVisible()
  })
  it('真实后端非空资料库响应仍展示步骤和待确认采单，不自动确认', async () => {
    withKnowbase = true
    page(conversationOf('专家处理中'))
    expect(await screen.findByText(/专家自带的资料（资料库）/)).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: '步骤' })).toBeInTheDocument()
    expect(await screen.findByText('上一年比较')).toBeInTheDocument()
    expect(screen.queryByText('没有取到这件委托。')).not.toBeInTheDocument()
    expect(calls.every((call) => call.method === 'GET')).toBe(true)
  })

  it('采单确认后等待数据服务，不再提示用户决定或沙箱掉线', async () => {
    supplyingData = true
    page(conversationOf('专家处理中'))
    expect(await screen.findByText('采单已确认，等待数据服务完成')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('采单已确认')
    expect(screen.queryByText('专家停下来了，等你决定')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '取消委托' })).toBeEnabled()
  })

  it('未核单价时保留原委托，不按免费显示', async () => {
    const run = runSchema.parse(dynamicFixture)
    methodView = { ...run, task: { ...run.task, budget: { ...run.task.budget, spent: null } } }
    page(conversationOf('专家处理中'))
    expect(await screen.findByTestId('run-spent')).toHaveTextContent('费用待核对')
    expect(screen.getByTestId('run-spent')).not.toHaveTextContent('¥')
  })

  it('一直摆着：做到第几步、花了多少、现在在干什么、为什么', async () => {
    page(conversationOf('专家处理中'))
    expect(await screen.findByText('专家正在处理：问数')).toBeInTheDocument()
    expect(screen.getByText('第 3 步，共 5 步：执行 SQL')).toBeInTheDocument()
    expect(screen.getByTestId('run-spent')).toHaveTextContent('已花 ¥0.150')
    const now = within(screen.getByRole('region', { name: '现在' }))
    expect(now.getByRole('status')).toHaveTextContent('在想这一步怎么做')
    expect(now.getByText(/查询的结果原样带回/)).toBeInTheDocument()
    expect(now.getByText(/这一步已经做了/)).toBeInTheDocument()
    // 步骤轨：前两步通过，第三步在做，后面的还没做
    const rail = within(screen.getByRole('navigation', { name: '步骤' }))
    expect(rail.getByRole('button', { name: /1 改写问题/ })).toHaveAttribute('title', '通过')
    expect(rail.getByRole('button', { name: /3 执行 SQL/ })).toHaveAttribute('title', '在做')
    expect(rail.getByRole('button', { name: /5 成稿/ })).toHaveAttribute('title', '还没做')
    // 右边是和工作页同一个边栏（0015 §3.2）：平时折叠成一条，点「改动」才开；没有「底稿」字样
    const strip = screen.getByRole('complementary', { name: '结果' })
    expect(strip).toHaveAttribute('data-state', 'collapsed')
    fireEvent.click(within(strip).getByRole('button', { name: '改动' }))
    const panel = screen.getByRole('complementary', { name: '结果' })
    expect(panel).toHaveAttribute('data-state', 'open')
    expect(within(panel).getByRole('region', { name: '改动' })).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('底稿')
  })

  it('点别的步骤看它交回了什么、验收的每一条', async () => {
    page(conversationOf('专家处理中'))
    fireEvent.click(await screen.findByRole('button', { name: /2 生成 SQL/ }))
    expect(await screen.findByRole('heading', { name: '生成 SQL' })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByText(/SELECT fiscal_year/)).toBeInTheDocument())
    expect(screen.getByText('查询语句不是空的')).toBeInTheDocument()
  })

  it('暂停和继续分别使用当前控制修订，不代答、不取消', async () => {
    page(conversationOf('专家停下来了：勾稽不平'))
    await screen.findByRole('button', { name: '再试一次' })
    fireEvent.click(screen.getByRole('button', { name: '暂停委托' }))
    await screen.findByText('已暂停')
    expect(screen.getByText('已登记派发，原回合是否开始仍待核实。')).toBeVisible()
    expect(screen.getByText('费用待核实。')).toBeVisible()
    expect(await screen.findByText('继续后再核对')).toBeVisible()
    expect(screen.queryByRole('button', { name: '再试一次' })).toBeNull()
    expect(screen.getByRole('button', { name: '取消委托' })).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: '继续执行' }))
    await screen.findByRole('button', { name: '再试一次' })
    expect(screen.queryByText('费用待核实。')).toBeNull()
    const posts = calls.filter((c) => c.method === 'POST')
    expect(posts).toHaveLength(2)
    for (const [index, action] of ['pause', 'resume'].entries()) {
      expect(posts[index].path.endsWith('/control')).toBe(true)
      expect(posts[index].body).toMatchObject({
        action,
        revision: index + 7,
        operation_id: expect.any(String),
        snapshot: 'sha256:' + 'f'.repeat(64),
      })
    }
  })

  it('停止：先问一句，写明已花的不退；确认才停', async () => {
    const conversation = conversationOf('专家处理中')
    page(conversation)
    fireEvent.click(await screen.findByRole('button', { name: '取消委托' }))
    expect(await screen.findByText('取消这笔委托？')).toBeInTheDocument()
    expect(screen.getByText(/已发生的费用仍会计入/)).toBeInTheDocument()
    expect(calls.some((call) => call.path.endsWith('/control'))).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: '确认取消' }))
    await waitFor(() => expect(calls.some((call) => call.path.endsWith('/control'))).toBe(true))
    expect(calls.find((call) => call.path.endsWith('/control'))).toMatchObject({
      method: 'POST',
      path: `/api/workbench/tasks/${taskOf(conversation)}/control`,
      body: {
        operation_id: expect.any(String),
        action: 'cancel',
        revision: 7,
        snapshot: 'sha256:' + 'f'.repeat(64),
      },
      csrf: 'csrf-for-test',
    })
    // 那一轮还没收住时：顶上马上说「正在取消委托」，按钮变灰，不让人以为没点上（2026-10-14）
    expect(await screen.findByText(/正在取消委托/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '取消中…' })).toBeDisabled()
  })

  it('取消后按原调用显示外发与费用，不把送达当成已停', async () => {
    const conversation = conversationOf('专家处理中')
    const view = runSchema.parse(dynamicFixture)
    methodView = {
      ...view,
      task: {
        ...view.task,
        task_id: taskOf(conversation),
        state: 'CANCELLED',
        cancel_requested: true,
        active_interaction_id: null,
      },
      now: null,
      control: {
        revision: 8,
        snapshot: 'sha256:' + 'f'.repeat(64),
        cancellation: {
          turn: 'requested',
          fees_pending: true,
          calls: ['succeeded', 'unknown', 'not_dispatched'].map((status, i) => ({
            id: '0000000' + i + '-1234-4000-8000-998877665544',
            parent_id: null,
            attempt_id: null,
            status: status as 'succeeded' | 'unknown' | 'not_dispatched',
          })),
        },
      },
    }
    page(conversation)
    const receipt = within(await screen.findByRole('region', { name: '委托已取消' }))
    expect(receipt.getByRole('status')).toHaveTextContent(
      '中断请求已送达，等待原回合结束。 费用待核实。',
    )
    expect(receipt.getByText(/调用 00000000 · 已执行/)).toBeVisible()
    expect(receipt.getByText(/调用 00000001 · 结果待核实/)).toBeVisible()
    expect(receipt.getByText(/调用 00000002 · 未派发/)).toBeVisible()
    expect(screen.queryByRole('button', { name: '取消委托' })).toBeNull()
    expect(calls.every((c) => c.method === 'GET')).toBe(true)
  })

  it('等待环境恢复时，即使 now 快照缺失也能停止，不依赖机器连接', async () => {
    withoutNow = true
    const conversation = conversationOf('专家停下来了：勾稽不平')
    page(conversation)
    fireEvent.click(await screen.findByRole('button', { name: '取消委托' }))
    fireEvent.click(await screen.findByRole('button', { name: '确认取消' }))
    await waitFor(() => expect(calls.some((call) => call.path.endsWith('/control'))).toBe(true))
    expect(calls.find((call) => call.path.endsWith('/control'))?.csrf).toBe('csrf-for-test')
  })

  it('原步骤等环境时可查原电脑和目录，不会自行提交或取消', async () => {
    withoutNow = true
    page(conversationOf('专家停下来了：勾稽不平'))
    expect(await screen.findByText(/检查原电脑的 Link 连接和目录授权/)).toBeVisible()
    expect(screen.getByRole('link', { name: '接入电脑' })).toHaveAttribute(
      'href',
      '/zh-CN/workbench/settings/computer',
    )
    expect(screen.getByRole('button', { name: '取消委托' })).toBeEnabled()
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([])
  })

  it('数据准备暂停没有正式步骤编号，仍能看见待决项', async () => {
    dataPreparation = true
    page(conversationOf('专家停下来了：勾稽不平'))
    expect(await screen.findByRole('region', { name: '数据准备已暂停' })).toBeInTheDocument()
    expect(screen.queryByText(/第 3 步，共/)).not.toBeInTheDocument()
    const rail = within(screen.getByRole('navigation', { name: '步骤' }))
    for (const button of rail.getAllByRole('button'))
      expect(button).toHaveAttribute('title', '还没做')
    expect(calls.some((call) => call.method === 'POST')).toBe(false)
  })

  it('submits the exact evidence digest when the owner adjudicates the reviewed delivery', async () => {
    adjudication = true
    page(conversationOf('专家停下来了：勾稽不平'))
    const review = within(await screen.findByRole('region', { name: '委托人裁定' }))
    fireEvent.click(review.getByRole('button', { name: '接收当前版本' }))
    await waitFor(() =>
      expect(calls.find((c) => c.path.endsWith('/respond'))?.body).toMatchObject({
        decision: 'accept_delivery',
        subject_digest: 'a'.repeat(64),
      }),
    )
  })

  it('专家停下来问我：哪条没过、每个选项选了会怎样；答复带着凭证', async () => {
    page(conversationOf('专家停下来了：勾稽不平'))
    expect(await screen.findByText('专家停下来了，等你决定')).toBeInTheDocument()
    const review = within(await screen.findByRole('region', { name: '第「勾稽」步没有通过验收' }))
    expect(review.getByText('每条勾稽规则都平')).toBeInTheDocument()
    // 「选了会怎样」是后端写的
    expect(review.getByText(/专家重做这一步/)).toBeInTheDocument()
    expect(review.getByText(/把做完的 2 步交回给你/)).toBeInTheDocument()
    const guidance = review.getByText(/过期不等于同意/)
    expect(guidance).toHaveTextContent(/原事项.*不要重复提交/)
    expect(guidance).not.toHaveTextContent('重新发起')
    fireEvent.click(review.getByRole('button', { name: '再试一次' }))
    await waitFor(() => expect(calls.some((call) => call.path.endsWith('/respond'))).toBe(true))
    const sent = calls.find((call) => call.path.endsWith('/respond'))!
    expect(sent).toMatchObject({ method: 'POST', csrf: 'csrf-for-test' })
    expect(sent.body).toMatchObject({ decision: 'rework' })
    expect((sent.body as { token: string }).token.length).toBeGreaterThan(16)
    // 等你决定的时候不说「还在进行」
    expect(screen.queryByText(/这一步已经做了/)).toBeNull()
  })
})

it.each(['denied', 'foreign'])(
  '读取最新状态失败只留原单摘要，%s 后不能复现旧摘要',
  async (failure) => {
    const conversation = conversationOf('专家处理中')
    const task = taskOf(conversation)
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const view = runSchema.parse(dynamicFixture)
    methodView = {
      ...view,
      task: {
        ...view.task,
        budget: {
          ...view.task.budget,
          spent: null,
          left: null,
          limit: '10.00',
          reserved: '6.00',
          availability_pending: true,
        },
      },
    }
    page(conversation, client)
    expect(await screen.findByText(/可用预算待核对/)).toHaveTextContent('本段已占用 6.00 CNY')
    expect(screen.getByText(/可用预算待核对/)).toHaveTextContent('本段上限 10.00 CNY')
    async function refresh(status: number | null) {
      readFailure = status
      await act(async () => {
        await client.refetchQueries({ queryKey: ['workbench', 'run', task, 'sheet'] })
      })
    }
    await refresh(503)
    expect(await screen.findByText(/上次核对时间/)).toHaveTextContent(task)
    expect(screen.queryByText(/可用预算待核对/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '取消委托' })).not.toBeInTheDocument()
    await refresh(null)
    expect(await screen.findByText(/可用预算待核对/)).toBeInTheDocument()
    wrongTask = failure === 'foreign'
    await refresh(wrongTask ? null : 403)
    expect(screen.queryByText(/上次核对时间/)).not.toBeInTheDocument()
    await refresh(503)
    expect(screen.queryByText(/上次核对时间/)).not.toBeInTheDocument()
    expect(calls.every((c) => c.method === 'GET')).toBe(true)
  },
)
