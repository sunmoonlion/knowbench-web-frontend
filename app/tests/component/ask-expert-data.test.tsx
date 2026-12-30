import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AskExpertScreen } from '@/features/expert'
import { ExpertDuty } from '@/features/expert/ui/expert-continuity'
import { prepareVisitDraft } from '@/lib/workbench/visit-draft'
import { WorkbenchProvider } from '@/lib/workbench/context'
import messages from '@/messages/zh-CN.json'

const push = vi.fn()
let search = ''

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  useSearchParams: () => new URLSearchParams(search),
  usePathname: () => '/zh-CN/workbench/expert',
}))

const full = join(process.cwd(), 'preview/fixtures/full')
const manifest = JSON.parse(readFileSync(join(full, 'manifest.json'), 'utf8')) as {
  user: { actor_id: string }
  pages: { title: string; path: string }[]
  responses: { method: string; path: string; query: string; file: string }[]
}
function sample(path: string): unknown {
  const found = manifest.responses.find((each) => each.method === 'GET' && each.path === path)
  return found ? JSON.parse(readFileSync(join(full, found.file), 'utf8')) : null
}
const project = manifest.pages.find((page) => page.title.startsWith('项目页'))!.path.split('/')[4]

type Call = { method: string; path: string; body: Record<string, unknown> }
let calls: Call[] = []
let unified = true

beforeEach(() => {
  unified = true
  calls = []
  search = ''
  push.mockReset()
  window.sessionStorage.clear()
  window.sessionStorage.setItem('workbench.question', '看看这家公司这几年的年报')
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit = {}) => {
      const path = String(input).split('?')[0]
      if (path === '/api/workbench/expert/entry') return Response.json({ unified })
      const method = init.method ?? 'GET'
      const json = (body: unknown, status = 200) =>
        new Response(JSON.stringify(body), {
          status,
          headers: { 'Content-Type': 'application/json' },
        })
      if (method !== 'GET') {
        calls.push({ method, path, body: JSON.parse(String(init.body ?? '{}')) })
        return json(
          {
            task_id: '11111111-1111-4111-8111-111111111111',
            session_id: '22222222-2222-4222-8222-222222222222',
          },
          201,
        )
      }
      if (path === '/api/web/v1/cross-app/links')
        return json({
          app: 'knowbench',
          targets: {
            knowlab: { web_base_url: 'https://knowlab.example.test' },
            knowmart: { web_base_url: 'https://knowmart.example.test' },
          },
        })
      if (path.startsWith('/api/workbench/find-expert/')) {
        return json({
          task_id: '11111111-1111-4111-8111-111111111111',
          project_id: project,
          question: '看看这家公司这几年的年报',
          state: 'RUNNING',
        })
      }
      const body = sample(path)
      return json(body ?? { code: 'not_found' }, body ? 200 : 404)
    }),
  )
})

afterEach(() => vi.unstubAllGlobals())

function page(children: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <NextIntlClientProvider locale="zh-CN" messages={messages} timeZone="Asia/Shanghai">
      <QueryClientProvider client={client}>
        <WorkbenchProvider
          csrfToken="csrf-for-test"
          locale="zh-CN"
          user={{ actorId: manifest.user.actor_id, name: 'Test', email: null }}
        >
          {children}
        </WorkbenchProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  )
}

describe('请专家：数据按问题定', () => {
  it('空问题只有请专家入口，不创建申请或收费任务', async () => {
    window.sessionStorage.clear()
    page(<AskExpertScreen project={project} from={null} />)
    expect(await screen.findByRole('button', { name: '请专家' })).toBeDisabled()
    expect(screen.queryByRole('link', { name: '去knowlab提交创意' })).toBeNull()
    expect(screen.queryByRole('link', { name: '自己去knowmart请专家' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'ai去knowmart请回专家' })).toBeNull()
    expect(calls).toHaveLength(0)
  })

  it('旧周期委托先核对每期上限，确认仍暂停且不自动恢复', async () => {
    const t = messages.expertContinuity
    const origin = 'ffffffff-1111-4222-b333-121212121212'
    const endpoint = '/api/workbench/find-expert/' + origin + '/duty'
    const revision = 'a'.repeat(64)
    let confirmed: { currency: string; limit: string } | null = null
    const changes: unknown[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string, init: RequestInit = {}) => {
        if (init.method === 'PUT') {
          const data = JSON.parse(String(init.body))
          changes.push([input, data])
          confirmed = data.match_budget
        }
        return Response.json({
          origin,
          current_match: origin,
          revision,
          paused: true,
          problem: null,
          approved: null,
          next_at: '2026-12-10T12:00:00Z',
          config: {
            instruction: '核对交付',
            output: 'summary',
            interval_hours: 1,
            match_budget: confirmed,
            reference: { method_id: origin, version: 1, digest: 'sha256:' + 'b'.repeat(64) },
          },
        })
      }),
    )
    page(<ExpertDuty origin={origin} task={origin} question="核对交付" />)
    fireEvent.click(screen.getByRole('button', { name: t.duty }))
    const agree = await screen.findByRole('button', { name: t.confirmCap })
    expect(agree).toBeDisabled()
    expect(screen.queryByRole('button', { name: t.resume })).toBeNull()
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '0.3' } })
    fireEvent.click(agree)
    expect(await screen.findByRole('button', { name: t.resume })).toBeEnabled()
    expect(screen.getByText(t.paused)).toBeVisible()
    expect(changes).toEqual([
      [endpoint + '/budget', { revision, match_budget: { currency: 'CNY', limit: '0.3' } }],
    ])
  })

  it('未开放的账号不读默认预算，也不提示等待', async () => {
    unified = false
    page(<AskExpertScreen project={project} from={null} />)
    await screen.findByText(messages.formalIntake.unavailableAccount)
    expect(screen.queryByText('正在读取默认预算', { exact: false })).not.toBeInTheDocument()
    expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '请专家' })).toBeDisabled()
    expect(
      vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes('/budget-default/')),
    ).toBe(false)
  })

  it('项目已有分析任务仍可查找，查找不会同时提交分析', async () => {
    const original = global.fetch
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string, init: RequestInit = {}) => {
        if (
          String(input).split('?')[0] === `/api/workbench/projects/${project}` &&
          (init.method ?? 'GET') === 'GET'
        ) {
          return new Response(
            JSON.stringify({
              ...(sample(`/api/workbench/projects/${project}`) as object),
              active_task_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
            }),
          )
        }
        return original(input, init)
      }),
    )
    page(<AskExpertScreen project={project} from={null} />)
    const question = screen.getByRole('textbox')
    expect(question).toHaveValue('')
    fireEvent.change(question, { target: { value: '看看这家公司这几年的年报' } })
    const start = screen.getByRole('button', { name: '请专家' })
    fireEvent.change(
      await screen.findByRole('spinbutton', { name: messages.formalIntake.matchCap }),
      {
        target: { value: '1.25' },
      },
    )
    await waitFor(() => expect(start).toBeEnabled())
    fireEvent.click(start)
    await waitFor(() => expect(calls).toHaveLength(1))
    expect(calls[0].path).toBe(`/api/workbench/projects/${project}/find-expert`)
  })

  it('按原问题发起一次正式匹配并写入可恢复的委托地址', async () => {
    page(<AskExpertScreen project={project} from={null} />)
    const question = screen.getByRole('textbox')
    expect(question).toHaveValue('')
    fireEvent.change(question, { target: { value: '看看这家公司这几年的年报' } })
    const find = await screen.findByRole('button', { name: '请专家' })
    fireEvent.change(
      await screen.findByRole('spinbutton', { name: messages.formalIntake.matchCap }),
      {
        target: { value: '1.25' },
      },
    )
    await waitFor(() => expect(find).toBeEnabled())
    fireEvent.click(find)
    await waitFor(() => expect(calls).toHaveLength(1))
    expect(calls[0].path).toBe(`/api/workbench/projects/${project}/find-expert`)
    expect(calls[0].body).toMatchObject({
      question: '看看这家公司这几年的年报',
      match_contract: 'knowbench/expert-match/v5',
      retain_empty: true,
    })
    await waitFor(() =>
      expect(new URL(window.location.href).searchParams.get('formalMatch')).toBe(
        '11111111-1111-4111-8111-111111111111',
      ),
    )
  })
})

const oldRound = 'aaaaaaaa-1111-4111-8111-111111111111'
const nextRound = '11111111-1111-4111-8111-111111111111'
function showClarification(
  question: string,
  superseded = false,
  prompt = '您希望核对哪项财务数据？',
) {
  search = 'formalMatch=' + oldRound
  const previousFetch = global.fetch
  vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
    if (input === '/api/workbench/find-expert/' + oldRound)
      return Response.json({
        task_id: oldRound,
        project_id: project,
        state: 'SUCCEEDED',
        question,
        ...(superseded ? { superseded_by: nextRound } : {}),
        formal: {
          review_digest: 'sha256:test',
          more: false,
          selected: null,
          scope_preview: null,
          options: [],
          match: {
            outcome: 'clarify',
            explanation: '需要明确交付目标',
            clarification: prompt,
            requirements: [],
            picks: [],
          },
        },
      })
    if (input === '/api/workbench/find-expert/' + nextRound)
      return Response.json({
        task_id: nextRound,
        project_id: project,
        state: 'RUNNING',
        question: calls.at(-1)?.body.question,
      })
    return previousFetch(input, init)
  })
  return page(<AskExpertScreen project={project} from={null} />)
}

it('在澄清问题下作答，携带原问题修订本轮，失败重试沿用同一笔匹配', async () => {
  showClarification('你好')
  const answer = await screen.findByRole('textbox', { name: '你的回答' })
  const send = screen.getByRole('button', { name: '提交回答并继续匹配' })
  expect(send).toBeDisabled()
  fireEvent.change(answer, { target: { value: '  ' } })
  expect(send).toBeDisabled()
  fireEvent.change(answer, { target: { value: '请核对资产负债表是否平衡。' } })
  expect(calls).toHaveLength(0)
  const originalFetch = global.fetch
  vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
    if (init.method === 'POST' && !calls.length) {
      calls.push({ method: 'POST', path: String(input), body: JSON.parse(String(init.body)) })
      return Response.json({}, { status: 503 })
    }
    return originalFetch(input, init)
  })
  fireEvent.change(
    await screen.findByRole('spinbutton', { name: messages.formalIntake.matchCap }),
    {
      target: { value: '1.25' },
    },
  )
  await waitFor(() => expect(send).toBeEnabled())
  fireEvent.click(send)
  await screen.findByText(messages.formalIntake.failed)
  expect(answer).toHaveValue('请核对资产负债表是否平衡。')
  fireEvent.click(send)
  await waitFor(() =>
    expect(new URL(location.href).searchParams.get('formalMatch')).toBe(nextRound),
  )
  expect(calls).toHaveLength(2)
  expect(calls[0].body).toMatchObject({
    question: '你好\n\n请核对资产负债表是否平衡。',
    revises: oldRound,
    match_budget: { limit: '1.25', currency: 'CNY' },
  })
  expect(calls[1]).toEqual(calls[0])
  expect(screen.queryByRole('textbox', { name: '你的回答' })).toBeNull()
  expect(screen.getByLabelText(messages.askExpert.question)).toHaveValue(
    '你好\n\n请核对资产负债表是否平衡。',
  )
})

it('原问题已达上限时可以明确选择用回答改写，旧轮次不可重复作答', async () => {
  const view = showClarification('长'.repeat(2000))
  fireEvent.change(await screen.findByRole('textbox', { name: '你的回答' }), {
    target: { value: '核对报表' },
  })
  const send = screen.getByRole('button', { name: '提交回答并继续匹配' })
  expect(send).toBeDisabled()
  fireEvent.click(screen.getByRole('checkbox', { name: messages.formalIntake.replyReplace }))
  fireEvent.change(
    await screen.findByRole('spinbutton', { name: messages.formalIntake.matchCap }),
    {
      target: { value: '1.25' },
    },
  )
  await waitFor(() => expect(send).toBeEnabled())
  fireEvent.click(send)
  await waitFor(() => expect(calls).toHaveLength(1))
  expect(calls[0].body).toMatchObject({ question: '核对报表', revises: oldRound })
  view.unmount()
  showClarification('你好', true)
  await screen.findByRole('link', { name: messages.formalIntake.latest })
  expect(screen.queryByRole('textbox', { name: '你的回答' })).toBeNull()
})

it.each([null, 'conversation'])(
  'keeps the question editable when storage is unavailable (from %s)',
  async (from) => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Storage denied', 'SecurityError')
    })
    try {
      page(<AskExpertScreen project={project} from={from} />)
      const box = screen.getByRole('textbox', { name: messages.askExpert.question })
      fireEvent.change(box, { target: { value: 'another question' } })
      expect(box).toHaveValue('another question')
    } finally {
      get.mockRestore()
    }
  },
)

it('只按本人勾选带入资料版本和来源消息，回包丢失时只读原操作', async () => {
  const real = global.fetch
  const from = '44444444-4444-4444-8444-444444444444'
  const event = '55555555-5555-4555-8555-555555555555'
  const chosen = {
    material_id: '66666666-6666-4666-8666-666666666666',
    version_no: 4,
    sha256: 'a'.repeat(64),
  }
  const prefix = '/api/workbench/projects/' + project
  let message = event
  let version = chosen.version_no
  let reads = 0,
    lookups = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit = {}) => {
      const url = String(input)
      if (url === '/api/workbench/sessions/' + from + '/events?latest_user_prompt=true') {
        return Response.json({
          events: [
            {
              id: message,
              session_id: from,
              task_id: null,
              attempt_id: null,
              kind: 'turn',
              type: 'turn/requested',
              cursor: 3,
              payload: { text: '来自原会话' },
              created_at: '2026-12-15T12:00:00Z',
            },
          ],
          next_cursor: 3,
        })
      }
      if (url === prefix + '/expert-source/' + from + '/materials?event_id=' + event) {
        reads++
        return Response.json({
          materials: [
            { ...chosen, version_no: version, name: '甲文件' },
            { ...chosen, material_id: from, name: '乙文件' },
          ],
        })
      }
      if (url === prefix + '/find-expert' && init.method === 'POST') {
        calls.push({ path: url, method: 'POST', body: JSON.parse(String(init.body)) })
        throw new TypeError('lost response')
      }
      if (url === prefix + '/find-expert/requests/' + calls[0]?.body.idempotency_key) {
        lookups++
        return Response.json({ task_id: nextRound, session_id: oldRound, question: '本次核对' })
      }
      return real(input, init)
    }),
  )
  const first = page(<AskExpertScreen project={project} from={from} />)
  const box = screen.getByRole('textbox')
  await waitFor(() => expect(box).toHaveValue('来自原会话'))
  expect(reads).toBe(0)
  fireEvent.change(box, { target: { value: '本次核对' } })
  fireEvent.click(screen.getByRole('button', { name: messages.askExpert.browse }))
  const item = await screen.findByRole('checkbox', { name: /甲文件/ })
  expect(item).not.toBeChecked()
  fireEvent.click(item)
  expect(prepareVisitDraft()).not.toBeNull()
  expect(JSON.stringify(sessionStorage)).not.toContain('甲文件')
  first.unmount()
  const second = page(<AskExpertScreen project={project} from={from} />)
  expect(await screen.findByRole('checkbox', { name: /甲文件/ })).toBeChecked()
  expect(screen.getByRole('textbox')).toHaveValue('本次核对')
  second.unmount()
  version++
  const third = page(<AskExpertScreen project={project} from={from} />)
  await screen.findByText(messages.askExpert.selectionChanged)
  expect(screen.getByRole('checkbox', { name: /甲文件/ })).not.toBeChecked()
  expect(screen.getByRole('button', { name: '请专家' })).toBeDisabled()
  third.unmount()
  message = nextRound
  const different = page(<AskExpertScreen project={project} from={from} />)
  await screen.findByText(messages.askExpert.sourceChanged)
  expect(screen.getByRole('textbox')).toHaveValue('本次核对')
  expect(screen.queryByRole('checkbox')).toBeNull()
  expect(screen.getByRole('button', { name: '请专家' })).toBeDisabled()
  different.unmount()
  message = event
  version--
  page(<AskExpertScreen project={project} from={from} />)
  expect(await screen.findByRole('checkbox', { name: /甲文件/ })).toBeChecked()
  expect(calls).toHaveLength(0)
  const start = screen.getByRole('button', { name: '请专家' })
  fireEvent.change(
    await screen.findByRole('spinbutton', { name: messages.formalIntake.matchCap }),
    {
      target: { value: '1.25' },
    },
  )
  await waitFor(() => expect(start).toBeEnabled())
  fireEvent.click(start)
  await waitFor(() => expect(lookups).toBe(1))
  expect(calls).toHaveLength(1)
  expect(calls[0].body).toMatchObject({
    question: '本次核对',
    source_session: from,
    source_event: event,
    source_materials: [chosen],
  })
  expect(JSON.stringify(calls[0].body)).not.toContain('乙文件')
  expect(JSON.stringify(calls[0].body)).not.toContain('来自原会话')
  await waitFor(() =>
    expect(new URL(location.href).searchParams.get('formalMatch')).toBe(nextRound),
  )
})

it('提交和回查都断线时，改稿不能绕过核对，重开只查原委托', async () => {
  const real = global.fetch
  let checks = 0
  const url = '/api/workbench/projects/' + project + '/find-expert'
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit = {}) => {
      if (String(input) === url && init.method === 'POST') {
        calls.push({ method: 'POST', path: url, body: JSON.parse(String(init.body)) })
        throw new TypeError('offline')
      }
      if (String(input) === url + '/requests/' + calls[0]?.body.idempotency_key) {
        checks++
        if (checks < 3) throw new TypeError('offline')
        return Response.json({ task_id: nextRound, session_id: oldRound, question: '仅核对原问题' })
      }
      return real(input, init)
    }),
  )
  const view = page(<AskExpertScreen project={project} from={null} />)
  const box = screen.getByRole('textbox')
  fireEvent.change(box, { target: { value: '仅核对原问题' } })
  const submit = screen.getByRole('button', { name: '请专家' })
  fireEvent.change(
    await screen.findByRole('spinbutton', { name: messages.formalIntake.matchCap }),
    {
      target: { value: '1.25' },
    },
  )
  await waitFor(() => expect(submit).toBeEnabled())
  fireEvent.click(submit)
  await screen.findByText(messages.formalIntake.receiptUnknown)
  fireEvent.change(box, { target: { value: '已编辑' } })
  expect(submit).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: messages.formalIntake.checkReceipt }))
  await waitFor(() => expect(checks).toBe(2))
  expect(submit).toBeDisabled()
  view.unmount()
  page(<AskExpertScreen project={project} from={null} />)
  const recover = await screen.findByRole('button', { name: messages.formalIntake.recover })
  expect(screen.getByRole('button', { name: '请专家' })).toBeDisabled()
  fireEvent.click(recover)
  await waitFor(() => expect(screen.getByRole('textbox')).toHaveValue('仅核对原问题'))
  expect(checks).toBe(3)
  expect(calls).toHaveLength(1)
  expect(new URL(location.href).searchParams.get('formalMatch')).toBe(nextRound)
})

it('原轮次重新打开保留澄清回答和改写选择，提示变更或换轮次不代填', async () => {
  const view = showClarification('长'.repeat(2000))
  fireEvent.change(await screen.findByRole('textbox', { name: '你的回答' }), {
    target: { value: '只核对年末数' },
  })
  fireEvent.click(screen.getByRole('checkbox', { name: messages.formalIntake.replyReplace }))
  view.unmount()
  const restored = showClarification('长'.repeat(2000))
  expect(await screen.findByRole('textbox', { name: '你的回答' })).toHaveValue('只核对年末数')
  expect(screen.getByRole('checkbox', { name: messages.formalIntake.replyReplace })).toBeChecked()
  restored.unmount()
  const changed = showClarification('长'.repeat(2000), false, '另一个问题')
  expect(await screen.findByRole('textbox', { name: '你的回答' })).toHaveValue('')
  changed.unmount()
  search = ''
  page(<AskExpertScreen project={project} from={null} />)
  expect(screen.getByRole('textbox')).toHaveValue('')
  expect(prepareVisitDraft()).toBeNull()
  expect(calls).toEqual([])
})

it('操作号无法落盘时保留问题并在发送前停下', async () => {
  page(<AskExpertScreen project={project} from={null} />)
  const box = screen.getByRole('textbox')
  const put = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('quota')
  })
  try {
    fireEvent.change(box, { target: { value: '留在原处的内容' } })
    const button = screen.getByRole('button', { name: '请专家' })
    fireEvent.change(
      await screen.findByRole('spinbutton', { name: messages.formalIntake.matchCap }),
      {
        target: { value: '1.25' },
      },
    )
    await waitFor(() => expect(button).toBeEnabled())
    fireEvent.click(button)
    await screen.findByText(messages.formalIntake.saveFailed)
    expect(box).toHaveValue('留在原处的内容')
    expect(calls).toEqual([])
  } finally {
    put.mockRestore()
  }
})
describe('周期委托与个人知识库分开办理', () => {
  const t = messages.expertContinuity
  const id = 'ad7eec69-9806-4056-8591-532ffaaf8f84'
  const execution = '9f51ecdd-3ecd-49f9-9402-0480232a8ad2'
  const pin = {
    artifact: 'd2670b68-9806-4056-8591-532ffaaf8f84',
    version: 3,
    sha256: '3'.repeat(64),
  }
  const config = {
    instruction: '核对交付',
    reference: { method_id: id, version: 2, digest: 'sha256:' + '4'.repeat(64) },
    interval_hours: 24,
    match_budget: { limit: '2', currency: 'CNY' },
    output: 'summary',
    value_slot: 'prior',
  }
  const plan = {
    origin: id,
    current_match: id,
    revision: '1'.repeat(64),
    config,
    approved: null,
    paused: false,
    problem: null,
    next_at: '2026-12-12T09:30:00Z',
  }
  const endpoint = '/api/workbench/find-expert/' + id + '/duty'
  function open() {
    page(
      <ExpertDuty
        origin={id}
        task={id}
        execution={execution}
        question="核对交付"
        delivery={{ ...pin, slots: { summary: ['prior'], report: [] } }}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: t.duty }))
  }
  it('放行丢回包只能查原计划。查回后再遇读取失败仍能看到原版，防止重复提交', async () => {
    let released = false,
      offline = false
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string, init: RequestInit = {}) => {
        if (init.method === 'PUT') {
          calls.push({ method: 'PUT', path: input, body: JSON.parse(String(init.body)) })
          released = true
          throw new TypeError('lost reply')
        }
        if (offline || input !== endpoint) throw new TypeError('offline')
        return Response.json(
          released ? { ...plan, revision: '9'.repeat(64), approved: { execution, ...pin } } : plan,
        )
      }),
    )
    open()
    const release = await screen.findByRole('button', { name: '仅向下一期放行「summary」' })
    expect(screen.getByText(/仅供.*prior.*不会存入个人知识库/)).toBeVisible()
    fireEvent.click(release)
    expect(await screen.findByText(t.uncertain)).toBeVisible()
    expect(release).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: t.checkDuty }))
    const withdraw = await screen.findByRole('button', { name: t.withdraw })
    expect(withdraw).toBeEnabled()
    offline = true
    fireEvent.click(screen.getByRole('button', { name: t.checkDuty }))
    expect(await screen.findByText(t.uncertain)).toBeVisible()
    expect(withdraw).toBeDisabled()
    expect(screen.getByText(/已放行「summary」.*v3/)).toBeVisible()
    expect(calls).toEqual([
      {
        method: 'PUT',
        path: endpoint + '/output',
        body: { ...pin, revision: plan.revision, execution_id: execution, output: 'summary' },
      },
    ])
  })
  it('下一期领单后仍能在执行前撤回上期成果，按原放行任务核对', async () => {
    const next = { ...plan, current_match: pin.artifact }
    const outstanding_input = { ...pin, execution, output: config.output, period: plan.next_at }
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string, init: RequestInit = {}) => {
        if (init.method === 'PUT') {
          calls.push({ method: 'PUT', path: input, body: JSON.parse(String(init.body)) })
          return Response.json(next)
        }
        return Response.json({ ...next, outstanding_input })
      }),
    )
    open()
    const release = await screen.findByRole('button', { name: t.withdraw })
    expect(screen.getByText(/已受理，执行前仍可撤回/)).toBeVisible()
    fireEvent.click(release)
    await waitFor(() => expect(release).not.toBeInTheDocument())
    expect(calls).toEqual([
      {
        method: 'PUT',
        path: endpoint + '/withdrawal',
        body: { execution_id: execution, revision: plan.revision },
      },
    ])
  })
  it('不默认跳过放行。选为不需要上期时撤掉已选输入并独立推进', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string, init: RequestInit = {}) => {
        if (init.method === 'PUT') {
          const body = JSON.parse(String(init.body))
          calls.push({ method: 'PUT', path: input, body })
          return Response.json({ ...plan, config: { ...config, ...body } })
        }
        return Response.json(null)
      }),
    )
    open()
    const field = await screen.findByRole('combobox')
    fireEvent.change(screen.getByRole('spinbutton', { name: messages.formalIntake.scheduledCap }), {
      target: { value: '2' },
    })
    const create = screen.getByRole('button', { name: t.create })
    expect(create).toBeDisabled()
    function select(name: string) {
      fireEvent.change(field, {
        target: { value: (screen.getByRole('option', { name }) as HTMLOptionElement).value },
      })
    }
    select('summary')
    fireEvent.change(screen.getByRole('combobox', { name: t.slot }), { target: { value: 'prior' } })
    select(t.noPrevious)
    expect(screen.queryByRole('combobox', { name: t.slot })).toBeNull()
    fireEvent.click(create)
    expect(await screen.findByText(/下一期计划时间/)).toBeVisible()
    expect(screen.queryByText(t.awaiting)).toBeNull()
    expect(calls).toEqual([
      {
        method: 'PUT',
        path: endpoint,
        body: {
          instruction: '核对交付',
          interval_hours: 24,
          match_budget: config.match_budget,
          output: null,
          value_slot: null,
        },
      },
    ])
  })
})
