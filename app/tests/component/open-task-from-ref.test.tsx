import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { NextIntlClientProvider } from 'next-intl'
import messages from '@/messages/zh-CN.json'
import { CommissionView } from '@/features/expert/ui/commission-view'
import { HomeScreen } from '@/features/home'
import { taskIdOf } from '@/lib/workbench/routes'
import { useOpenTaskFromRef } from '@/features/home/api/open-task'
import { WorkbenchProvider } from '@/lib/workbench/context'

const replace = vi.fn()
let params = ''
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(params),
}))

const TASK = '11111111-1111-4111-8111-111111111111'
const PROJECT = '22222222-2222-4222-8222-222222222222'
const SESSION = '33333333-3333-4333-8333-333333333333'

const ACTOR = '66666666-6666-4666-8666-666666666666'
const OTHER = '55555555-5555-4555-8555-555555555555'
const COMMISSION = '44444444-4444-4444-8444-444444444444'
const where = {
  actor_id: ACTOR,
  task_id: TASK,
  session_id: SESSION,
  project_id: PROJECT,
  kind: 'expert',
  commission_id: COMMISSION,
}
const destination = `/zh-CN/workbench/projects/${PROJECT}/c/${SESSION}?commission=${COMMISSION}`

function home(client: QueryClient, actorId: string) {
  return (
    <NextIntlClientProvider locale="zh-CN" messages={messages} timeZone="Asia/Shanghai">
      <QueryClientProvider client={client}>
        <WorkbenchProvider
          csrfToken="csrf"
          locale="zh-CN"
          user={{ actorId, name: 'Test', email: null }}
        >
          <HomeScreen />
        </WorkbenchProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>
  )
}
function show(query: string) {
  params = query
  return render(home(new QueryClient(), ACTOR))
}

beforeEach(() => {
  replace.mockReset()
  params = ''
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(where)),
  )
})
afterEach(() => vi.unstubAllGlobals())

function Probe({ value }: { value: string | null }) {
  useOpenTaskFromRef(value)
  return null
}

function mount(value: string | null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <WorkbenchProvider
        csrfToken="csrf"
        locale="zh-CN"
        user={{ actorId: ACTOR, name: 'Test', email: null }}
      >
        <Probe value={value} />
      </WorkbenchProvider>
    </QueryClientProvider>,
  )
}

describe('workbench 页认 ?ref=<委托编号>（knowbase 直达上传传完回来）', () => {
  it('从原任务定位到会话内的原委托', async () => {
    mount(TASK)
    await waitFor(() => expect(replace).toHaveBeenCalledWith(destination))
  })

  it('不像委托编号的不去问', () => {
    expect(taskIdOf('knowbench:run:x')).toBeNull()
    expect(taskIdOf(null)).toBeNull()
    expect(taskIdOf(TASK)).toBe(TASK)
    mount('../etc')
    expect(fetch).not.toHaveBeenCalled()
  })

  it('没有项目的聊天按原会话打开，工作会话不带委托参数', async () => {
    const request = vi.mocked(fetch)
    request.mockResolvedValueOnce(
      Response.json({ ...where, kind: 'chat', project_id: null, commission_id: null }),
    )
    const chat = mount(TASK)
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/zh-CN/workbench/chat/' + SESSION))
    chat.unmount()
    request.mockResolvedValueOnce(Response.json({ ...where, kind: 'work', commission_id: null }))
    mount(TASK)
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith(
        '/zh-CN/workbench/projects/' + PROJECT + '/c/' + SESSION,
      ),
    )
  })

  it.each([
    { actor_id: OTHER },
    { task_id: OTHER },
    { project_id: null },
    { commission_id: null },
    { kind: 'chat' },
    { session_id: 'invalid' },
  ])('位置回包不符合原请求时停在原处 %o', async (change) => {
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ ...where, ...change }))
    show('ref=' + TASK)
    expect(await screen.findByRole('alert')).toBeVisible()
    expect(screen.getByRole('link', { name: '返回项目列表' })).toHaveAttribute(
      'href',
      '/zh-CN/workbench/projects',
    )
    expect(replace).not.toHaveBeenCalled()
  })

  it('拒绝重复或空引用，不运行其他回跳动作', async () => {
    for (const value of ['ref=&', 'ref=' + TASK + '&ref=' + OTHER + '&']) {
      const page = show(value + 'mode=expert')
      expect(await screen.findByRole('alert')).toBeVisible()
      expect(fetch).not.toHaveBeenCalled()
      expect(replace).not.toHaveBeenCalled()
      page.unmount()
    }
  })

  it('定位失败可重试，只按任务查位置，不消费混入的模式和项目参数', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ code: 'unavailable' }, { status: 503 }))
    show('ref=' + TASK + '&mode=expert&project=' + OTHER)
    await screen.findByRole('alert')
    expect(replace).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: messages.requestFailure.retry }))
    await waitFor(() => expect(replace).toHaveBeenCalledWith(destination))
    expect(vi.mocked(fetch).mock.calls.map(([path, init]) => [path, init?.method])).toEqual([
      ['/api/workbench/tasks/' + TASK + '/location', 'GET'],
      ['/api/workbench/tasks/' + TASK + '/location', 'GET'],
    ])
  })
  it('换人后迟到的原回包不能把新账号带回旧项目', async () => {
    let finish!: (r: Response) => void
    vi.mocked(fetch)
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            finish = resolve
          }),
      )
      .mockResolvedValueOnce(Response.json({ code: 'not_found' }, { status: 404 }))
    params = 'ref=' + TASK
    const client = new QueryClient()
    const view = render(home(client, ACTOR))
    await waitFor(() => expect(fetch).toHaveBeenCalledOnce())
    view.rerender(home(client, OTHER))
    expect(await screen.findByRole('alert')).toBeVisible()
    await act(async () => {
      finish(Response.json(where))
    })
    expect(replace).not.toHaveBeenCalled()
    expect(vi.mocked(fetch).mock.calls[0][1]?.signal?.aborted).toBe(true)
    expect(screen.getByRole('alert')).toBeVisible()
  })
})

const ref = crypto.randomUUID()
const receipt = {
  actor_id: ACTOR,
  session_id: SESSION,
  project_id: PROJECT,
  commission_id: COMMISSION,
  task_id: TASK,
  attempt_id: null,
  reference: ref,
  basis: 'decision',
  target_id: crypto.randomUUID(),
  checked_at: '2026-12-15T12:00:00Z',
  expires_at: '2026-12-15T12:10:00Z',
  closed: true,
  state: 'SUCCEEDED',
  deliveries: ['Report.pdf'],
  usage: null,
}
const proof = {
  ...receipt,
  grant: {
    grant_id: receipt.target_id,
    task_id: TASK,
    session_id: SESSION,
    basis: 'decision',
    revision: '2',
    reference: null,
    decided_at: receipt.checked_at,
    expires_at: null,
    paths: [
      {
        asset_id: crypto.randomUUID(),
        state: 'withdrawn',
        name: 'Research material',
        account: null,
        version: '3',
        entry: 'lookup',
        effect: 'read',
        step: 'report',
        purpose: null,
        destination: null,
        fields: [],
        dependencies: [],
        changed_at: null,
        delegated: false,
        verified_zero: false,
        expires_at: null,
        context: null,
      },
    ],
  },
}
function pin(actorId = ACTOR, client = new QueryClient()) {
  return (
    <QueryClientProvider client={client}>
      <NextIntlClientProvider locale="zh-CN" messages={messages} timeZone="Asia/Shanghai">
        <WorkbenchProvider
          user={{ actorId, name: 'Test', email: null }}
          csrfToken="csrf"
          locale="zh-CN"
        >
          <CommissionView project={PROJECT} conversation={SESSION} />
        </WorkbenchProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>
  )
}
it('opens only the selected receipt of the executed plan, then clears it on account change', async () => {
  params = 'commission=' + COMMISSION + '&resource=' + ref
  const client = new QueryClient()
  vi.mocked(fetch)
    .mockResolvedValueOnce(Response.json(proof))
    .mockResolvedValueOnce(Response.json(proof))
  const view = render(pin(ACTOR, client))
  expect(await screen.findByText('Research material')).toBeVisible()
  expect(screen.getByText(messages.resourceReturn.closed)).toBeVisible()
  expect(screen.getByText(/Report.pdf/)).toBeVisible()
  expect(screen.getByRole('link', { name: messages.resourceReturn.open })).toHaveAttribute(
    'href',
    destination,
  )
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(fetch).toHaveBeenCalledWith(
    '/api/workbench/method-skill-center/returns/' +
      ref +
      '?project_id=' +
      PROJECT +
      '&session_id=' +
      SESSION +
      '&commission_id=' +
      COMMISSION,
    expect.objectContaining({ method: 'GET' }),
  )
  view.rerender(pin(OTHER, client))
  expect(screen.queryByText('Research material')).toBeNull()
  expect(await screen.findByRole('alert')).toHaveTextContent(messages.resourceReturn.unavailable)
})
it('does not choose another commission or run for the same resource', async () => {
  params = 'commission=' + COMMISSION + '&resource=' + ref
  vi.mocked(fetch).mockResolvedValueOnce(
    Response.json({ ...proof, grant: { ...proof.grant, task_id: OTHER } }),
  )
  render(pin())
  expect(await screen.findByRole('alert')).toBeVisible()
  expect(screen.queryByText('Research material')).toBeNull()
  expect(fetch).toHaveBeenCalledTimes(1)
})
it('does not fall back to a recent commission for ambiguous references', async () => {
  params = 'commission=' + COMMISSION + '&resource=' + ref + '&resource=' + ref
  render(pin())
  expect(await screen.findByRole('alert')).toBeVisible()
  expect(fetch).not.toHaveBeenCalled()
})
it('clears an open record on server expiry', async () => {
  params = 'commission=' + COMMISSION + '&resource=' + ref
  vi.mocked(fetch).mockResolvedValueOnce(
    Response.json({ ...proof, expires_at: '2026-12-15T12:00:00.550Z' }),
  )
  render(pin())
  expect(await screen.findByText('Research material')).toBeVisible()
  expect(await screen.findByRole('alert', {}, { timeout: 1800 })).toHaveTextContent(
    messages.resourceReturn.unavailable,
  )
  expect(screen.queryByText('Research material')).toBeNull()
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('从工单打开原报告后，按委托号查看原执行尝试', async () => {
  const id = crypto.randomUUID()
  vi.mocked(fetch).mockResolvedValueOnce(
    Response.json({
      issue_id: id,
      revision: 3,
      available: true,
      closed: true,
      pending: null,
      preview: null,
      feedback: [],
      origin: {
        kind: 'expert',
        project_id: PROJECT,
        session_id: SESSION,
        task_id: TASK,
        commission_id: COMMISSION,
        task_revision: 28,
        request_id: null,
        step: {
          number: 3,
          total: 3,
          slot: 'third',
          attempt_id: crypto.randomUUID(),
          opened_at: '2026-12-17T08:00:00Z',
        },
      },
    }),
  )
  show('report=' + id)
  const link = await screen.findByRole('link', { name: '回到报告时的第 3 步' })
  expect(link).toHaveAttribute('href', destination + '&report=' + id)
  expect(fetch).toHaveBeenCalledTimes(1)
})
it('拒绝混用报告和旧任务引用', () => {
  show('report=' + OTHER + '&ref=' + TASK)
  expect(screen.getByRole('alert')).toBeVisible()
  expect(fetch).not.toHaveBeenCalled()
})

describe('从知识库核对选段', () => {
  it.each(['&ref=' + TASK, '&project=' + PROJECT, '&reading=' + OTHER, '&from=knowmart'])(
    '冲突地址 %s 不发请求',
    async (extra) => {
      show('?reading=' + TASK + '&from=knowbase' + extra)
      expect(await screen.findByText(messages.readingDraft.invalid)).toBeVisible()
      expect(fetch).not.toHaveBeenCalled()
    },
  )
  it.each(['lines', 'standard', 'raw'])('查回准备项 %s 不调用委托或工作派发', async (mode) => {
    const read = vi.fn(async () =>
      Response.json({
        source: {
          reference: TASK,
          purpose: 'chat',
          version_no: 1,
          number: 2,
          ...(mode === 'lines'
            ? { kind: 'lines', rendition: null, sheet: 0, start: 1, end: 2 }
            : {
                kind: 'facts',
                rendition: {
                  kind: 'table',
                  row_id: OTHER,
                  layer: mode,
                  rendition_no: 3,
                  sha256: '3'.repeat(64),
                },
                sheet: null,
                start: null,
                end: null,
              }),
          expires_at: new Date(Date.now() + 120000).toISOString(),
        },
        prepared: {
          question: '核对价格',
          session_id: null,
          project_id: null,
          expected_revision: null,
        },
      }),
    )
    vi.stubGlobal('fetch', read)
    show('?reading=' + TASK + '&from=knowbase')
    expect(await screen.findByText('核对价格')).toBeVisible()
    if (mode !== 'lines') {
      expect(
        screen.getByText(new RegExp(mode === 'raw' ? '原样数据' : '标准化数据')),
      ).toHaveTextContent(OTHER)
    }
    expect(read).toHaveBeenCalledTimes(1)
    expect(read).toHaveBeenCalledWith(
      '/api/workbench/reading-references/' + TASK,
      expect.objectContaining({ method: 'GET' }),
    )
    expect(replace).not.toHaveBeenCalled()
  })
})

describe('由资料库的核验依据回原任务', () => {
  const verification = OTHER + '.2.0'
  const route = 'verification=' + verification + '&from=knowbase'
  it('重开按本人清单、修订和位置只查一次', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ ...where, verification }))
    show(route)
    await waitFor(() => expect(replace).toHaveBeenCalledWith(destination))
    expect(vi.mocked(fetch).mock.calls.map(([path, init]) => [path, init?.method])).toEqual([
      ['/api/workbench/verifications/' + verification + '/location', 'GET'],
    ])
  })
  it.each([
    route + '&ref=' + TASK,
    route + '&verification=' + verification,
    'verification=' + verification,
    'verification=bad&from=knowbase',
  ])('拒绝混淆地址 %s', async (value) => {
    show(value)
    expect(await screen.findByRole('alert')).toBeVisible()
    expect(fetch).not.toHaveBeenCalled()
    expect(replace).not.toHaveBeenCalled()
  })
  it('回包不是本人原修订不定位', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      Response.json({ ...where, verification: OTHER + '.1.0' }),
    )
    show(route)
    expect(await screen.findByRole('alert')).toBeVisible()
    expect(replace).not.toHaveBeenCalled()
  })
})
