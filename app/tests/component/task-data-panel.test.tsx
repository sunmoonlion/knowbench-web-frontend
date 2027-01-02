import { useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { TaskDataPanel } from '@/components/workbench/task-data-panel'
import type { TaskData } from '@/contracts/workbench-v2'
import { ProjectScreen } from '@/features/projects'
import { useTaskData } from '@/lib/workbench/task-data'
import { WorkbenchProvider } from '@/lib/workbench/context'
import messages from '@/messages/zh-CN.json'

type Call = { method: string; path: string; body: unknown }
let calls: Call[] = []

function onlySubmission() {
  const writes = calls.filter((c) => c.method === 'POST')
  expect(writes).toHaveLength(1)
  return writes[0]
}

let replies: Record<string, unknown> = {}

beforeEach(() => {
  calls = []
  replies = {}
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit = {}) => {
      const path = String(input).split('?')[0]
      const method = init.method ?? 'GET'
      calls.push({ method, path, body: init.body ? JSON.parse(String(init.body)) : undefined })
      const body = replies[`${method} ${path}`] ?? (method === 'GET' ? null : { status: 'ready' })
      return new Response(JSON.stringify(body ?? { code: 'not_found' }), {
        status: body ? 200 : 404,
        headers: { 'Content-Type': 'application/json' },
      })
    }),
  )
})
afterEach(() => vi.unstubAllGlobals())

function wrap(children: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const Providers = ({ children }: { children: React.ReactNode }) => (
    <NextIntlClientProvider locale="zh-CN" messages={messages} timeZone="Asia/Shanghai">
      <QueryClientProvider client={client}>
        <WorkbenchProvider csrfToken="csrf-for-test" locale="zh-CN">
          {children}
        </WorkbenchProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>
  )
  return render(children, { wrapper: Providers })
}

const TASK = '11111111-1111-4111-8111-111111111111'
const proposed: TaskData = {
  view_digest: 'a'.repeat(64),
  listed: true,
  status: 'ready',
  confirm_in: 'here',
  waiting_for: [],
  incomplete: [],
  pinned: [{ name: '专家自带的资料', need: null }],
  delivery_files: [],
  requests: [
    {
      id: 'r1',
      labels: ['最近一年的年报', '上一年比较'],
      status: 'pending',
      missing: [],
      needs: [
        {
          key: 'req1_1',
          name: '最近一年的年报',
          subject: '600519.SH',
          doc_type: 'annual_report',
          period: { kind: 'fixed', start: '2025-01-01', end: '2025-12-31' },
          required: true,
          reading: 'pages',
          description: '',
        },
        {
          key: 'req1_2',
          name: '上一年比较',
          subject: '600519.SH',
          doc_type: 'annual_report',
          period: { kind: 'fixed', start: '2024-01-01', end: '2024-12-31' },
          required: false,
          reading: 'pages',
          description: '',
        },
      ],
      items: [
        {
          ref: 'req1_1:a',
          upload_ref: null,
          verification: null,
          need_key: 'req1_1',
          key: {
            subject: '600519.SH',
            doc_type: 'annual_report',
            period_start: '2025-01-01',
            period_end: '2025-12-31',
          },
          status: 'resolved',
          chosen: [
            {
              finding: { state: 'satisfied', mode: 'fixed', reason: 'display' },
              material_id: 'm-2025',
              version_no: 1,
              basis: 'public',
              name: '贵州茅台2025年年度报告.pdf',
            },
          ],
          candidates: [],
          reason: null,
        },
        {
          ref: 'req1_2:b',
          upload_ref: null,
          verification: null,
          need_key: 'req1_2',
          key: {
            subject: '600519.SH',
            doc_type: 'annual_report',
            period_start: '2024-01-01',
            period_end: '2024-12-31',
          },
          status: 'to_confirm',
          chosen: [],
          candidates: [],
          reason: null,
        },
      ],
    },
  ],
}

describe('确认专家提出的数据（decisions ⑭）', () => {
  it('列出每一样；去掉一样、改主体后确认，带上改过的整份', async () => {
    wrap(<TaskDataPanel task={TASK} data={proposed} />)
    const panel = within(screen.getByTestId('task-data-request'))
    expect(panel.getByText('最近一年的年报')).toBeInTheDocument()
    expect(panel.getByText('600519.SH · 2025 · 必需')).toBeInTheDocument()
    expect(panel.getByText('贵州茅台2025年年度报告.pdf')).toBeInTheDocument()
    expect(panel.getByText('缺少资料，待确认')).toBeInTheDocument()
    // 改第二样的主体
    fireEvent.click(panel.getAllByRole('button', { name: '改' })[1])
    fireEvent.change(panel.getByRole('textbox', { name: '主体' }), {
      target: { value: '000858.sz' },
    })
    fireEvent.click(panel.getByRole('button', { name: '好' }))
    expect(panel.getByText('改过，确认时重新找')).toBeInTheDocument()
    fireEvent.click(panel.getByRole('button', { name: '保存修改并重新查找' }))
    await waitFor(() => expect(calls.some((each) => each.method === 'POST')).toBe(true))
    const sent = calls.find((each) => each.method === 'POST')!
    expect(sent.path).toBe(`/api/workbench/tasks/${TASK}/data-requests/confirm`)
    expect((sent.body as { needs: { subject: string }[] }).needs.map((n) => n.subject)).toEqual([
      '600519.SH',
      '000858.SZ',
    ])
  })

  it('刷新短期上传引用不抹掉当前的编辑', () => {
    const withLink = (digit: string) => (
      <TaskDataPanel
        task={TASK}
        data={{
          ...proposed,
          requests: proposed.requests.map((r) => ({
            ...r,
            items: r.items.map((i) =>
              i.status === 'to_confirm' ? { ...i, upload_ref: digit.repeat(64) } : i,
            ),
          })),
        }}
      />
    )
    const { rerender } = wrap(withLink('d'))
    fireEvent.click(screen.getAllByRole('button', { name: '改' })[1])
    fireEvent.change(screen.getByRole('textbox', { name: '主体' }), {
      target: { value: '000858.sz' },
    })
    rerender(withLink('e'))
    expect(screen.getByRole('textbox', { name: '主体' })).toHaveValue('000858.sz')
    expect(calls.some((call) => call.method === 'POST')).toBe(false)
  })

  it('只去掉一样：带去掉的条目编号；都不要也行', async () => {
    wrap(<TaskDataPanel task={TASK} data={proposed} />)
    const panel = within(screen.getByTestId('task-data-request'))
    fireEvent.click(panel.getAllByRole('button', { name: '不要这一样' })[1])
    fireEvent.click(panel.getByRole('button', { name: '确认使用这些数据' }))
    const confirmed = await waitFor(onlySubmission)
    expect(confirmed.body).toEqual({ dropped: ['req1_2:b'], view_digest: proposed.view_digest })
    fireEvent.click(panel.getByRole('button', { name: '都不要，照现有的做' }))
    await waitFor(() =>
      expect(calls.at(-1)!.path).toBe(`/api/workbench/tasks/${TASK}/data-requests/decline`),
    )
  })

  it('没取到的：写明缺什么，用户定照现有的接着做', async () => {
    wrap(
      <TaskDataPanel
        task={TASK}
        data={{
          ...proposed,
          requests: [
            { ...proposed.requests[0], status: 'missing', missing: ['上一年比较：没取到'] },
          ],
        }}
      />,
    )
    const missing = within(screen.getByTestId('task-data-missing'))
    expect(missing.getByText('上一年比较：没取到')).toBeInTheDocument()
    expect(missing.getByText(/还有 1 项数据未齐/)).toBeInTheDocument()
    expect(missing.getByText('展开缺失项')).toBeInTheDocument()
    fireEvent.click(missing.getByRole('button', { name: '照现有的接着做' }))
    await waitFor(() => expect(calls[0].path).toMatch(/data-requests\/decline$/))
  })
})

describe('预切合与直达上传（SDD 0043 第 3.2、3.3 节）', () => {
  it('要去取的写明能不能取、预计多久、许可档；一共预计多久写在上面', () => {
    const [have, want] = proposed.requests[0].items
    wrap(
      <TaskDataPanel
        task={TASK}
        data={{
          ...proposed,
          requests: [
            {
              ...proposed.requests[0],
              eta_seconds: 5400,
              items: [
                have,
                {
                  ...want,
                  prematch: {
                    status: 'available',
                    license: 'via_expert',
                    eta_seconds: 300,
                    readings_missing: [],
                  },
                },
              ],
            },
          ],
        }}
      />,
    )
    expect(screen.getByTestId('task-data-eta')).toHaveTextContent(
      '要去取的预计最多 2 小时（保守地按全部要新取算）。',
    )
    expect(screen.getByTestId('task-data-prematch')).toHaveTextContent(
      '能取 · 预计 5 分钟 · 许可档：可以经专家给别人用',
    )
  })

  it('取不到的写为什么；knowfeed 问不到时不写预计', () => {
    const [have, want] = proposed.requests[0].items
    const { unmount } = wrap(
      <TaskDataPanel
        task={TASK}
        data={{
          ...proposed,
          requests: [
            {
              ...proposed.requests[0],
              items: [
                have,
                {
                  ...want,
                  prematch: { status: 'unavailable', reason: 'no_channel', readings_missing: [] },
                },
              ],
            },
          ],
        }}
      />,
    )
    expect(screen.getByTestId('task-data-prematch')).toHaveTextContent('取不到：这类数据还取不到')
    unmount()
    wrap(<TaskDataPanel task={TASK} data={proposed} />)
    expect(screen.queryByTestId('task-data-prematch')).toBeNull()
    expect(screen.queryByTestId('task-data-eta')).toBeNull()
  })

  it.each(['not_collectable', 'to_confirm'] as const)(
    '允许本人上传时从 %s 只带短期引用转到 KnowBase',
    async (status) => {
      replies['GET /api/web/v1/cross-app/links'] = {
        app: 'knowbench',
        targets: { knowbase: { web_base_url: 'https://knowbase.example' } },
      }
      const [have, want] = proposed.requests[0].items
      wrap(
        <TaskDataPanel
          task={TASK}
          data={{
            ...proposed,
            requests: [
              {
                ...proposed.requests[0],
                items: [have, { ...want, status, upload_ref: 'c'.repeat(64) }],
              },
            ],
          }}
        />,
      )
      const link = await screen.findByRole('link', { name: '去 knowbase 上传' })
      const href = new URL(link.getAttribute('href')!)
      expect(href.origin + href.pathname).toBe('https://knowbase.example/zh-CN/upload')
      expect(Object.fromEntries(href.searchParams)).toEqual({
        from: 'knowbench',
        ref: 'c'.repeat(64),
      })
      expect(link).toHaveAttribute('target', '_blank')
    },
  )
})

describe('上传回来与成稿没存进 knowbase（独立审 10-30 第二轮）', () => {
  it('采不来的那一项给「传好了，重新查」，点了请后端重新解析', async () => {
    const [have, want] = proposed.requests[0].items
    wrap(
      <TaskDataPanel
        task={TASK}
        data={{
          ...proposed,
          requests: [
            {
              ...proposed.requests[0],
              items: [have, { ...want, status: 'not_collectable', upload_ref: 'c'.repeat(64) }],
            },
          ],
        }}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: '传好了，重新查' }))
    await waitFor(() =>
      expect(calls.some((each) => each.path.endsWith('/data-requests/recheck'))).toBe(true),
    )
    expect(calls.find((each) => each.method === 'POST')!.path).toBe(
      `/api/workbench/tasks/${TASK}/data-requests/recheck`,
    )
  })

  it.each(['not_collectable', 'to_confirm'] as const)(
    '状态 %s 未给上传引用时不提供入口',
    (status) => {
      const request = proposed.requests[0]
      const [have, want] = request.items
      wrap(
        <TaskDataPanel
          task={TASK}
          data={{
            ...proposed,
            requests: [
              {
                ...request,
                items: [have, { ...want, status }],
              },
            ],
          }}
        />,
      )
      expect(screen.queryByRole('button', { name: '传好了，重新查' })).toBeNull()
      expect(screen.queryByRole('link', { name: '去 knowbase 上传' })).toBeNull()
      expect(calls.some((call) => call.method === 'POST')).toBe(false)
    },
  )

  it('不限主体的采不来条目不给直达上传，也不给重新查', () => {
    const [have, want] = proposed.requests[0].items
    wrap(
      <TaskDataPanel
        task={TASK}
        data={{
          ...proposed,
          requests: [
            {
              ...proposed.requests[0],
              items: [
                have,
                { ...want, status: 'not_collectable', key: { ...want.key, subject: null } },
              ],
            },
          ],
        }}
      />,
    )
    expect(screen.queryByRole('link', { name: '去 knowbase 上传' })).toBeNull()
    expect(screen.queryByRole('button', { name: '传好了，重新查' })).toBeNull()
  })

  it('核对后可以取消，多份同名文件分别确认，丢回包只查原号，失败只补一份', async () => {
    const makeFile = (): TaskData['delivery_files'][number] => ({
      id: crypto.randomUUID(),
      run: crypto.randomUUID(),
      status: 'workspace',
      sha256: 'a'.repeat(64),
      version: 1,
      revision: 2,
      operation: null,
      material_id: null,
      version_no: null,
      path: '文件/明细.csv',
      reason: null,
    })
    const one = makeFile(),
      two = makeFile()
    const route = (id: string) => 'POST /api/workbench/tasks/' + TASK + '/files/' + id + '/filing'
    const saved = {
      ...one,
      status: 'saved',
      operation: crypto.randomUUID(),
      material_id: crypto.randomUUID(),
      version_no: 1,
    }
    replies['GET /api/web/v1/cross-app/links'] = {
      app: 'knowbench',
      targets: { knowbase: { web_base_url: 'https://knowbase.example' } },
    }
    const preview = (file: typeof one) => ({ ...file, preview: 'f'.repeat(64), incomplete: false })
    replies[route(one.id)] = preview(one)
    replies[route(two.id)] = preview(two)
    wrap(<TaskDataPanel task={TASK} data={{ ...proposed, delivery_files: [one, two] }} />)
    const choose = () => fireEvent.click(screen.getAllByRole('button', { name: '收入个人知识' })[0])
    choose()
    fireEvent.click(await screen.findByRole('button', { name: '取消选择' }))
    expect(
      calls.filter((c) => (c.body as { operation?: string } | undefined)?.operation),
    ).toHaveLength(0)
    choose()
    await screen.findByRole('button', { name: '取消选择' })
    choose()
    const confirm = await screen.findByRole('button', { name: '确认收入所选文件（2）' })
    replies[route(one.id)] = { broken: true }
    const declined = {
      ...two,
      status: 'declined',
      operation: crypto.randomUUID(),
      reason: 'changed',
    }
    replies[route(two.id)] = declined
    fireEvent.click(confirm)
    expect(await screen.findByText(messages.expert.files.changed)).toBeVisible()
    expect(
      calls.filter((c) => (c.body as { operation?: string } | undefined)?.operation),
    ).toHaveLength(2)
    replies[route(one.id)] = saved
    fireEvent.click(screen.getByRole('button', { name: '查回原结果' }))
    const link = await screen.findByRole('link', { name: '查看个人版本' })
    expect(new URL(link.getAttribute('href')!).searchParams.get('material')).toBe(saved.material_id)
    expect(new URL(link.getAttribute('href')!).searchParams.get('version_no')).toBe('1')
    expect(
      calls.filter((c) => (c.body as { operation?: string } | undefined)?.operation),
    ).toHaveLength(2)
    replies[route(two.id)] = preview(two)
    fireEvent.click(screen.getByRole('button', { name: '重新核对这一份' }))
    const retry = await screen.findByRole('button', { name: '确认收入所选文件（1）' })
    replies[route(two.id)] = {
      ...saved,
      id: two.id,
      run: two.run,
      material_id: crypto.randomUUID(),
    }
    fireEvent.click(retry)
    await waitFor(() =>
      expect(screen.getAllByRole('link', { name: '查看个人版本' })).toHaveLength(2),
    )
    expect(
      calls
        .filter((c) => (c.body as { operation?: string } | undefined)?.operation)
        .map((c) => c.path),
    ).toEqual([one, two, two].map((x) => route(x.id).slice(5)))
  })

  it('成稿没存进 knowbase 的写明原因；没有清单的委托也显示', () => {
    const notSaved: TaskData['delivery_files'] = [
      {
        id: crypto.randomUUID(),
        status: 'failed',
        operation: null,
        version: null,
        revision: null,
        run: null,
        sha256: null,
        material_id: null,
        version_no: null,
        path: '底稿/a/成稿.md',
        reason: '成稿交付后改过，和交付时的那份对不上，没写',
      },
    ]
    const { unmount } = wrap(
      <TaskDataPanel task={TASK} data={{ ...proposed, delivery_files: notSaved }} />,
    )
    expect(screen.getByTestId('task-output-not-saved')).toHaveTextContent(
      '历史成稿未存入资料库。成稿.md，成稿交付后改过，和交付时的那份对不上，没写',
    )
    unmount()
    wrap(
      <TaskDataPanel
        task={TASK}
        data={{
          listed: false,
          confirm_in: 'here',
          waiting_for: [],
          incomplete: [],
          requests: [],
          pinned: [],
          delivery_files: notSaved,
        }}
      />,
    )
    expect(screen.getByTestId('task-output-not-saved')).toBeInTheDocument()
  })
})

describe('补采进度', () => {
  it('失败后能在原任务重新核对采单，按钮不直接确认或取数', async () => {
    wrap(
      <TaskDataPanel
        task={TASK}
        data={{
          ...proposed,
          requests: proposed.requests.map((r) => ({
            ...r,
            status: 'missing',
            missing: ['上一年报表未取到'],
          })),
        }}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: '重新核对采单' }))
    await waitFor(() =>
      expect(calls.some((c) => c.path.endsWith('/data-requests/recheck'))).toBe(true),
    )
    expect(calls.some((c) => c.path.endsWith('/data-requests/confirm'))).toBe(false)
  })

  it('重新核对遇到服务故障时不归咎于主体年份，也不自动确认', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ code: 'user_data_unavailable' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    wrap(
      <TaskDataPanel
        task={TASK}
        data={{
          ...proposed,
          requests: proposed.requests.map((r) => ({
            ...r,
            status: 'missing',
            missing: ['年报未取到'],
          })),
        }}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: '重新核对采单' }))
    expect(
      await screen.findByText(messages.expert.data.problems.user_data_unavailable),
    ).toBeInTheDocument()
    expect(screen.queryByText(messages.expert.data.problems.data_choice_invalid)).toBeNull()
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1)
    expect(vi.mocked(fetch).mock.calls[0][0]).toBe(
      `/api/workbench/tasks/${TASK}/data-requests/recheck`,
    )
    expect(screen.getByRole('button', { name: '重新核对采单' })).toBeEnabled()
  })

  it('按类型分组显示真实状态与失败原因，不重复模型的长理由', () => {
    const reason = '第六步需读年报并写明页码核对'
    const items = [
      { id: 'c1', year: '2024', status: 'ready', reason: null },
      { id: 'c2', year: '2023', status: 'fetching', reason: null },
      { id: 'c3', year: '2022', status: 'failed', reason: 'invalid_request' },
    ].map(({ year, ...item }) => ({
      ...item,
      key: {
        subject: '600519.SH',
        doc_type: 'annual_report',
        period_start: `${year}-01-01`,
        period_end: `${year}-12-31`,
      },
      readings: ['original'],
    }))
    wrap(
      <TaskDataPanel
        task={TASK}
        data={{
          ...proposed,
          status: 'waiting',
          requests: [],
          waiting_for: [reason, reason, reason],
          supply_progress: { checked_at: '2026-11-02T00:30:00Z', items },
        }}
      />,
    )
    const panel = screen.getByTestId('supply-progress')
    expect(panel).toHaveTextContent('共 3 项：就绪 1 · 处理中 1 · 部分完成 0 · 未完成 1')
    expect(panel).toHaveTextContent('交付请求不符合接口要求')
    expect(panel).toHaveTextContent('不能仅靠等待保证完成')
    expect(panel).not.toHaveTextContent(reason)
    expect(screen.getAllByText(/600519.SH · 年报/)).toHaveLength(1)
    expect(screen.queryByRole('button', { name: '确认使用这些数据' })).not.toBeInTheDocument()
  })
  it('旧任务没有逐项快照时承认未知，不虚报进度', () => {
    wrap(
      <TaskDataPanel
        task={TASK}
        data={{
          ...proposed,
          status: 'waiting',
          requests: [],
          waiting_for: ['冗长理由一', '冗长理由二'],
        }}
      />,
    )
    expect(screen.getByTestId('supply-progress')).toHaveTextContent('已提交 2 项')
    expect(screen.getByTestId('supply-progress')).toHaveTextContent('暂时没有逐项状态')
    expect(screen.getByTestId('supply-progress')).not.toHaveTextContent('冗长理由')
  })
})

describe('测试委托（SDD 0046 第三节）', () => {
  it('提出的数据去 knowlab 确认，这里不给确认按钮', () => {
    wrap(<TaskDataPanel task={TASK} data={{ ...proposed, confirm_in: 'knowlab' }} />)
    expect(screen.getByTestId('task-data-elsewhere')).toHaveTextContent(
      '这是一次测试：专家要 最近一年的年报、上一年比较，去 knowlab 的测试页确认。',
    )
    expect(screen.queryByRole('button', { name: '确认使用这些数据' })).toBeNull()
  })
})

describe('项目看板（请专家方案设计第 4.8 节）', () => {
  it('委托按列排，等你确认数据的在卡片上直接确认', async () => {
    const PROJECT = '22222222-2222-4222-8222-222222222222'
    const item = {
      id: TASK,
      task_id: TASK,
      project_id: PROJECT,
      match_id: null,
      phase: 'execution',
      session_id: '44444444-4444-4444-8444-444444444444',
      question: '分析茅台',
      expert: '财务分析与预测',
      state: 'WAITING',
      state_word: null,
      pending_ids: [],
      partial_count: 0,
      cost_verified: true,
      costs: [{ currency: 'CNY', spent: '0' }],
      last_active_at: '2026-10-28T00:00:00Z',
      created_at: '2026-10-28T00:00:00Z',
      delivered_at: null,
      ended_at: null,
    }
    replies[`GET /api/workbench/projects/${PROJECT}`] = {
      project: {
        id: PROJECT,
        environment_id: '33333333-3333-4333-8333-333333333333',
        workspace_root: '/w',
        path: 'p',
        title: '茅台',
        directory: '/w/p',
        archived: false,
        conversations: 1,
        last_active_at: null,
        environment_name: '我的电脑',
        online: true,
      },
      conversations: [],
      actor_id: PROJECT,
      filters: { title: '', kind: null },
      active_commission_id: TASK,
      commissions: [item],
      active_task_id: TASK,
    }
    replies[`GET /api/workbench/projects/${PROJECT}/board`] = {
      project_id: PROJECT,
      columns: [
        { key: 'queued', cards: [] },
        { key: 'running', cards: [] },
        {
          key: 'waiting_you',
          cards: [
            {
              ...item,
              waiting: { who: 'you', what: 'confirm_data' },
            },
          ],
        },
        { key: 'waiting_others', cards: [] },
        { key: 'done', cards: [] },
        { key: 'ended', cards: [] },
      ],
    }
    replies[`GET /api/workbench/tasks/${TASK}/data`] = proposed
    wrap(<ProjectScreen project={PROJECT} />)
    fireEvent.click(await screen.findByRole('button', { name: '看板' }))
    const board = await screen.findByTestId('project-board')
    const waiting = within(within(board).getByRole('region', { name: '等你' }))
    expect(waiting.getByText('分析茅台')).toBeInTheDocument()
    expect(waiting.getByText('等你：确认要用的数据')).toBeInTheDocument()
    fireEvent.click(await waiting.findByRole('button', { name: '确认使用这些数据' }))
    await waitFor(() =>
      expect(calls.some((each) => each.path.endsWith('/data-requests/confirm'))).toBe(true),
    )
  })
})

it('shows supplier query arguments and sends edited arguments for fresh confirmation', async () => {
  const data = structuredClone(proposed)
  const query = {
    channel: 'wind',
    service: 'financial_docs',
    tool: 'get_company_announcements',
    arguments: { query: 'synthetic annual report', top_k: 3 },
  }
  const request = data.requests[0]
  request.needs = [
    {
      ...request.needs[0],
      doc_type: 'other_text',
      period: { kind: 'none' },
      reading: 'text',
      source_query: query,
    },
  ]
  request.items = [request.items[0]]
  wrap(<TaskDataPanel task={TASK} data={data} />)
  expect(screen.getByText(/synthetic annual report/)).toBeInTheDocument()
  expect(screen.getByText(messages.expert.data.supplierEvidence)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: messages.expert.data.edit }))
  const editor = screen.getByRole('textbox', { name: messages.expert.data.supplierQuery })
  fireEvent.change(editor, { target: { value: '{"query":"changed annual report","top_k":2}' } })
  fireEvent.click(screen.getByRole('button', { name: messages.expert.data.editDone }))
  expect(screen.getByText(/changed annual report/)).toBeInTheDocument()
  expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0)
  fireEvent.click(screen.getByRole('button', { name: '保存修改并重新查找' }))
  await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true))
  const sent = calls.find((c) => c.method === 'POST')!
  expect(sent.path).toBe(`/api/workbench/tasks/${TASK}/data-requests/confirm`)
  expect((sent.body as { needs: { source_query: unknown }[] }).needs[0].source_query).toEqual({
    ...query,
    arguments: { query: 'changed annual report', top_k: 2 },
  })
})

it('两张待确认采单同时展示并确认所见修订', async () => {
  const data = structuredClone(proposed)
  const extra = structuredClone(data.requests[0])
  extra.id = 'r2'
  extra.needs = [{ ...extra.needs[0], key: 'req2_1' }]
  extra.items = [{ ...extra.items[0], ref: 'r2:first', need_key: 'req2_1' }]
  extra.needs[0].name = '第二批独立核验资料'
  data.requests.push(extra)
  wrap(<TaskDataPanel task={TASK} data={data} />)
  expect(screen.getByText('第二批独立核验资料')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: '确认使用这些数据' }))
  expect((await waitFor(onlySubmission)).body).toEqual({ view_digest: proposed.view_digest })
})
it('只改主体，确认仍保留原固定季度', async () => {
  const data = structuredClone(proposed)
  const req = data.requests[0]
  req.needs[0].period = { kind: 'fixed', start: '2025-04-01', end: '2025-06-30' }
  Object.assign(req.items[0].key, { period_start: '2025-04-01', period_end: '2025-06-30' })
  wrap(<TaskDataPanel task={TASK} data={data} />)
  fireEvent.click(screen.getAllByRole('button', { name: '改' })[0])
  fireEvent.change(screen.getByRole('textbox', { name: '主体' }), {
    target: { value: '000858.SZ' },
  })
  fireEvent.click(screen.getByRole('button', { name: '好' }))
  fireEvent.click(screen.getByRole('button', { name: '保存修改并重新查找' }))
  await waitFor(() =>
    expect((onlySubmission().body as { needs: { period: unknown }[] })?.needs[0].period).toEqual({
      kind: 'fixed',
      start: '2025-04-01',
      end: '2025-06-30',
    }),
  )
})

it('任务切换和同任务刷新分别使用正确的占位清单', async () => {
  function Probe() {
    const [which, setWhich] = useState(TASK)
    const [beat, setBeat] = useState(0)
    const result = useTaskData(which, beat)
    return (
      <>
        <button onClick={() => setWhich('another')}>switch</button>
        <button onClick={() => setBeat(beat + 1)}>refresh</button>
        <output>{result.data?.requests[0]?.id || 'loading'}</output>
      </>
    )
  }
  replies['GET /api/workbench/tasks/' + TASK + '/data'] = proposed
  wrap(<Probe />)
  expect(await screen.findByText('r1')).toBeInTheDocument()
  vi.stubGlobal(
    'fetch',
    vi.fn(() => new Promise<Response>(() => {})),
  )
  fireEvent.click(screen.getByText('refresh'))
  expect(screen.getByText('r1')).toBeInTheDocument()
  fireEvent.click(screen.getByText('switch'))
  expect(screen.getByText('loading')).toBeInTheDocument()
})

it('待核时只展示核验入口，不能借候选换版或确定本单', async () => {
  replies['GET /api/web/v1/cross-app/links'] = {
    app: 'knowbench',
    targets: { knowbase: { web_base_url: 'https://knowbase.example' } },
  }
  const row = proposed.requests[0]
  const first = row.items[0]
  const reference = TASK + '.5.0'
  const pending = {
    ...first,
    status: 'unverified' as const,
    reason: 'coverage_missing',
    verification: reference,
    chosen: [],
    candidates: [first.chosen[0], { ...first.chosen[0], version_no: 2 }],
  }
  wrap(
    <TaskDataPanel task={TASK} data={{ ...proposed, requests: [{ ...row, items: [pending] }] }} />,
  )
  const link = await screen.findByRole('link', { name: '核验依据' })
  const target = new URL(link.getAttribute('href')!)
  expect(target.pathname).toBe('/zh-CN/library')
  expect(target.searchParams.get('verification')).toBe(reference)
  expect(target.searchParams.size).toBe(2)
  expect(screen.getByText('选版依据待核')).toBeInTheDocument()
  expect(screen.queryByRole('combobox')).toBeNull()
  expect(screen.getByRole('button', { name: '确认使用这些数据' })).toBeDisabled()
  expect(calls.every((c) => c.method === 'GET')).toBe(true)
})

describe('原清单的更新核对', () => {
  const row = proposed.requests[0]
  const panel: TaskData = {
    ...proposed,
    requests: [
      {
        ...row,
        items: row.items.map((item, i) => ({
          ...item,
          chosen: [],
          verification: TASK + '.1.' + i,
          status: i ? 'awaiting_reading' : 'unverified',
        })),
      },
    ],
  }
  const path = `/api/workbench/tasks/${TASK}/data-requests/recheck`
  const check = () => screen.getByRole('button', { name: '重新核对清单' })

  it('只有公开资料且缺少读法时也能核对一次，显示实际修订，不提交确认', async () => {
    replies['POST ' + path] = { status: 'rechecked', revision: 3 }
    wrap(<TaskDataPanel task={TASK} data={panel} />)
    expect(screen.queryByRole('link', { name: '去 knowbase 上传' })).toBeNull()
    fireEvent.click(check())
    expect(await screen.findByText('已核对到清单修订 3。')).toBeVisible()
    expect(onlySubmission().path).toBe(path)
    expect(screen.getByRole('button', { name: '确认使用这些数据' })).toBeDisabled()
  })

  it('核对成功后最新清单读取失败保留回执，失权后不显示旧清单或修订', async () => {
    const read = `/api/workbench/tasks/${TASK}/data`
    replies['POST ' + path] = { status: 'rechecked', revision: 8 }
    replies['GET ' + read] = panel
    function Current() {
      const query = useTaskData(TASK)
      return query.data && <TaskDataPanel task={TASK} data={query.data} read={query} />
    }
    wrap(<Current />)
    await screen.findByRole('button', { name: '重新核对清单' })
    const route = vi.mocked(fetch).getMockImplementation()!
    let status = 503
    vi.mocked(fetch).mockImplementation(async (url, init) =>
      String(url) === read ? new Response(null, { status }) : route(url, init),
    )
    fireEvent.click(check())
    expect(await screen.findByText(messages.requestFailure.unavailable)).toBeVisible()
    expect(screen.getByText('已核对到清单修订 8。')).toBeVisible()
    expect(screen.queryByTestId('task-data-request')).toBeNull()
    status = 403
    fireEvent.click(screen.getByRole('button', { name: messages.requestFailure.retry }))
    expect(await screen.findByText(messages.requestFailure.forbidden)).toBeVisible()
    expect(screen.queryByText('已核对到清单修订 8。')).toBeNull()
    expect(screen.queryByTestId('task-data-request')).toBeNull()
    expect(onlySubmission().path).toBe(path)
  })

  it.each(['断开', '错回执'])('核对%s后只读原清单，读取又失败时不重发', async (failure) => {
    const read = `/api/workbench/tasks/${TASK}/data`
    function Current() {
      const query = useTaskData(TASK)
      return query.data && <TaskDataPanel task={TASK} data={query.data} />
    }
    replies['GET ' + read] = panel
    wrap(<Current />)
    await screen.findByRole('button', { name: '重新核对清单' })
    const route = vi.mocked(fetch).getMockImplementation()!
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (String(url) === path) {
        const result = await route(url, init)
        if (failure === '断开') throw new TypeError('connection lost')
        return result
      }
      return route(url, init)
    })
    replies['GET ' + read] = null
    fireEvent.click(check())
    expect(await screen.findByText('核对回执尚未确认，请重开原委托查看清单。')).toBeVisible()
    await waitFor(() => expect(calls.filter((c) => c.path === read)).toHaveLength(2))
    expect(onlySubmission().path).toBe(path)
    expect(check()).toBeDisabled()
  })
})
