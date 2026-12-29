import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AskExpertScreen, ExpertHomeScreen } from '@/features/expert'
import { WorkbenchProvider } from '@/lib/workbench/context'
import messages from '@/messages/zh-CN.json'

const push = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/zh-CN/workbench/expert',
}))

const full = join(process.cwd(), 'preview/fixtures/full')
const manifest = JSON.parse(readFileSync(join(full, 'manifest.json'), 'utf8')) as {
  pages: { title: string; path: string }[]
  responses: { method: string; path: string; query: string; file: string }[]
}
function sample(path: string): unknown {
  const found = manifest.responses.find((each) => each.method === 'GET' && each.path === path)
  return found ? JSON.parse(readFileSync(join(full, found.file), 'utf8')) : null
}
const parts = (title: string) =>
  manifest.pages.find((page) => page.title.startsWith(title))!.path.split('/')

class FakeEventSource extends EventTarget {
  onopen: (() => void) | null = null
  onmessage: ((message: { data: string }) => void) | null = null
  onerror: (() => void) | null = null
  constructor(public url: string) {
    super()
  }
  close() {}
}

type Call = { method: string; path: string; body: Record<string, unknown> }
let calls: Call[] = []

beforeEach(() => {
  calls = []
  push.mockReset()
  window.sessionStorage.clear()
  vi.stubGlobal('EventSource', FakeEventSource)
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit = {}) => {
      const path = String(input).split('?')[0]
      if (path === '/api/workbench/expert/entry') return Response.json({ unified: true })
      const method = init.method ?? 'GET'
      if (method !== 'GET') {
        calls.push({ method, path, body: JSON.parse(String(init.body ?? '{}')) })
        return new Response(
          JSON.stringify({
            task_id: '11111111-1111-4111-8111-111111111111',
            session_id: '22222222-2222-4222-8222-222222222222',
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        )
      }
      const body = sample(path)
      return new Response(JSON.stringify(body ?? { code: 'not_found' }), {
        status: body ? 200 : 404,
        headers: { 'Content-Type': 'application/json' },
      })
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
          user={{
            actorId: (
              sample('/api/workbench/projects/' + parts('项目页')[4]) as { actor_id: string }
            ).actor_id,
            name: 'Owner',
            email: null,
          }}
        >
          {children}
        </WorkbenchProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  )
}

describe('专家首页', () => {
  it('等我决定的在最上面；进行中的；两位专家；最近交回的。哪里都没有代号', async () => {
    page(<ExpertHomeScreen />)
    const waiting = within(await screen.findByRole('region', { name: '等我决定' }))
    const actions = waiting.getAllByRole('link', { name: '去处理' })
    expect(actions).toHaveLength(1)
    expect(actions[0]).toHaveAttribute('href', expect.stringContaining('?interaction='))
    expect(waiting.getByText(/第 3 步「勾稽」/)).toBeInTheDocument()
    expect(waiting.getByText('有勾稽规则不平，不往下算')).toBeInTheDocument()
    const running = within(screen.getByRole('region', { name: '进行中' }))
    expect(running.getByText('第 3 步，共 5 步')).toBeInTheDocument()
    const returned = within(screen.getByRole('region', { name: '最近交回的' }))
    expect(returned.getByText('打回')).toBeInTheDocument()
    expect(returned.getAllByText('已交付').length).toBeGreaterThan(0)
    // 代号是我们自己用的，不给用户看（AT-INV-17）
    for (const code of ['FIN_REVIEW', 'DATA_QUERY', 'SMOKE']) {
      expect(document.body.textContent).not.toContain(code)
    }
  })
})

it('正式专家匹配比较两个精确版本，改题即撤下旧选项，选择只提交确认', async () => {
  const project = parts('项目页')[4]
  const task = '22222222-2222-4222-8222-222222222222'
  const digest = 'sha256:' + 'a'.repeat(64)
  const review = 'sha256:' + 'b'.repeat(64)
  const refs = [1, 2].map((version) => ({ method_id: project, version, digest }))
  let selected: (typeof refs)[number] | null = null
  const requests: { path: string; body: unknown }[] = []
  const material = { material_id: project, version_no: 3, sha256: 'c'.repeat(64) }
  const account = { asset_id: task, revision: 4, policies_digest: digest }
  let executed = false
  let revision = 0
  const preparation = {
    revision: 0,
    bindings: { model_choices: {}, values: {}, materials: {}, accounts: {}, budget: null },
    input_types: { ledger: 'string' },
    material_slots: ['ledger'],
    account_inputs: false,
    account_issue: null,
    account_rows: [
      {
        key: digest,
        path: ['send'],
        objects: {},
        mode: 'account',
        title: '通知',
        requirement: 'mail',
        purpose: '发出报告',
        operations: ['send'],
        destination: 'test-mail',
        fields: ['to'],
      },
      {
        key: review,
        path: ['script'],
        objects: {},
        mode: 'runtime',
        title: '拟稿',
        requirement: 'script',
        purpose: '汇总资料',
        operations: ['execute'],
        destination: 'isolated',
        fields: [],
      },
    ],
    account_options: { [digest]: [{ pin: account, name: '办公室', account_label: '发件账号' }] },
    materials: [],
    material_names: {},
    invalid_materials: [],
    invalid_accounts: [],
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit = {}) => {
      const path = String(input).split('?')[0]
      if (path === '/api/workbench/expert/entry') return Response.json({ unified: true })
      if (path.endsWith('/execution-preview'))
        return Response.json({
          revision,
          task_id: task,
          dispatch_gap: revision === 1 ? 'material_authority_required' : null,
          preview_digest: review,
          resource_hours: 24,
          currency: 'CNY',
          model_rows: [],
          work_budget: {
            blocked: false,
            id: 'd8b1f128-a682-40fe-8640-1fedca2b1bdd',
            currency: 'CNY',
            decision: 'initial',
            current: '2',
            proposed: '2.00',
            used: '0.01',
            held: '0.02',
            pending: 1,
            available: '1.97',
            increase: false,
          },
          estimated_maximum: '0',
          scope_hours: 24,
          subexperts: [
            { path: ['review'], title: '复核子专家', reference: refs[0], outputs: ['checked'] },
          ],
          issues: [],
          steps: [
            {
              title: '发送结果',
              resource_id: digest,
              path: ['send'],
              human_role: 'not_required',
              ai_role: 'not_required',
              kind: 'mcp',
              reference: refs[1],
              account: '发件账号',
              permissions: [
                {
                  operations: ['send'],
                  destination: 'https://example.test',
                  fields: ['report'],
                  purpose: '递交',
                },
              ],
              from_outputs: {},
              quote: { maximum: '0', currency: 'CNY' },
            },
            {
              title: '核对回执',
              resource_id: review,
              path: ['audit'],
              human_role: 'not_required',
              ai_role: 'reviewer',
              kind: 'registered_instruction',
              reference: refs[0],
              account: null,
              permissions: [],
              independent_review_of: 'send',
              from_outputs: { receipt: { step: ['send'], output: 'receipt' } },
              quote: { maximum: '0', currency: 'CNY' },
            },
          ],
        })
      if (path.endsWith('/execution')) {
        executed = true
        requests.push({ path, body: JSON.parse(String(init.body)) })
        return Response.json({ task_id: project, revision, preview_digest: review })
      }
      if (path.endsWith('/preparation')) {
        if (init.method === 'PUT') {
          requests.push({ path, body: JSON.parse(String(init.body)) })
          return Response.json({
            ...preparation,
            revision: ++revision,
            material_names: { [project]: '交易台账' },
            bindings: {
              model_choices: {},
              values: JSON.parse(String(init.body)).values,
              accounts: { [digest]: account },
              materials: JSON.parse(String(init.body)).materials,
              budget: { currency: 'CNY', limit: '8.00' },
            },
          })
        }
        return Response.json({
          ...preparation,
          materials: String(input).includes('library=true')
            ? [{ ...material, name: '交易台账' }]
            : [],
        })
      }
      if (path.endsWith('/find-expert') || path.endsWith('/selection')) {
        const body = JSON.parse(String(init.body))
        requests.push({ path, body })
        if (path.endsWith('/selection')) {
          selected = body.reference
          return Response.json({ reference: selected, review_digest: review })
        }
        return Response.json({ task_id: task })
      }
      if (path.endsWith('/find-expert/' + task)) {
        if (executed)
          return Response.json({
            task_id: task,
            project_id: project,
            question: '需要差异表',
            state: 'SUCCEEDED',
            session_id: task,
            execution: { task_id: project },
            execution_state: 'SUCCEEDED',
            delivery: { receipt: '已接收报告' },
          })
        return Response.json({
          task_id: task,
          project_id: project,
          question: '需要差异表',
          state: 'SUCCEEDED',
          formal: {
            review_digest: review,
            selected,
            scope_preview: selected
              ? {
                  steps: [{ id: 'read', depends_on: [], required_when: null, candidate_count: 1 }],
                  inputs: [
                    {
                      name: 'ledger',
                      description: '待核对台账',
                      required_by: ['read'],
                      used_by: ['read'],
                    },
                  ],
                  outputs: [{ name: 'report', description: '对账报告', step: 'read' }],
                  requirements: [
                    {
                      id: 'mail',
                      capability: 'test-mail',
                      version: '1',
                      operations: ['send'],
                      resource_roles: ['recipient'],
                      destination: 'https://example.test',
                      fields: ['report'],
                      purpose: '发送对账报告',
                    },
                    {
                      id: 'calculate',
                      capability: 'isolated-script',
                      version: '1',
                      operations: ['execute'],
                      resource_roles: [],
                      destination: 'https://worker.example.test',
                      fields: ['report'],
                      purpose: '计算',
                    },
                  ],
                  approvals: [{ requirement_id: 'mail', operations: ['send'], when: '发送之前' }],
                }
              : null,
            more: true,
            options: refs.map((reference, i) => ({
              reference,
              declaration: {
                title: '对账',
                applies_when: ['交易'],
                excludes: [],
                promises: { result: ['逐笔差异', '汇总差异'][i] },
              },
              promise_outputs: { result: ['report'] },
            })),
            match: {
              requirements: [{ id: 'r', statement: '差异表' }],
              explanation: '请选择交付粒度',
              clarification: null,
              picks: refs.map((reference, i) => ({
                reference,
                reason: ['按每笔交易', '按科目合计'][i],
                coverage: [{ requirement: 'r', promise: 'result', quote: '差异' }],
                limitations: [],
              })),
            },
          },
        })
      }
      return Response.json(sample(path) ?? {}, { status: 200 })
    }),
  )
  page(<AskExpertScreen project={project} from={null} />)
  const question = screen.getByRole('textbox', { name: messages.askExpert.question })
  fireEvent.change(question, { target: { value: '需要差异表' } })
  fireEvent.change(
    await screen.findByRole('spinbutton', { name: messages.formalIntake.matchCap }),
    {
      target: { value: '1.25' },
    },
  )
  await waitFor(() =>
    expect(screen.getByRole('button', { name: messages.formalIntake.unifiedTitle })).toBeEnabled(),
  )
  fireEvent.click(screen.getByRole('button', { name: messages.formalIntake.unifiedTitle }))
  const options = await screen.findAllByRole('button', { name: messages.formalIntake.choose })
  expect(options).toHaveLength(2)
  expect(screen.queryByText(messages.formalIntake.scopeTitle)).toBeNull()
  expect(requests[0].body).toMatchObject({
    question: '需要差异表',
    match_budget: { limit: '1.25', currency: 'CNY' },
    match_contract: 'knowbench/expert-match/v5',
  })
  fireEvent.change(question, { target: { value: '换一个问题' } })
  expect(screen.queryByRole('button', { name: messages.formalIntake.choose })).toBeNull()
  fireEvent.change(question, { target: { value: '需要差异表' } })
  fireEvent.click(screen.getAllByRole('button', { name: messages.formalIntake.choose })[1])
  await screen.findByText(messages.formalIntake.selected)
  const scope = screen.getByRole('region', { name: messages.formalIntake.scopeTitle })
  expect(within(scope).getByText(/待核对台账/)).toBeInTheDocument()
  expect(within(scope).getByText(/发送之前/)).toBeInTheDocument()
  expect(within(scope).getByText(messages.formalIntake.pendingExecution)).toBeInTheDocument()
  expect(requests).toHaveLength(2)
  expect(requests[1]).toEqual({
    path: '/api/workbench/find-expert/' + task + '/selection',
    body: { reference: refs[1], review_digest: review },
  })
  fireEvent.click(screen.getByRole('button', { name: messages.formalIntake.prepare }))
  const save = await screen.findByRole('button', { name: messages.formalIntake.savePreparation })
  expect(save).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: messages.formalIntake.browseMaterials }))
  const choice = await screen.findByRole('option', { name: /交易台账/ })
  fireEvent.change(screen.getByLabelText(/待核对台账 的参考资料/), {
    target: { value: choice.getAttribute('value') },
  })
  expect(screen.getByText(messages.formalIntake.runtimeAccess)).toBeVisible()
  fireEvent.change(screen.getByLabelText(/mail 的执行账号/), { target: { value: task } })
  fireEvent.change(screen.getByLabelText(messages.formalIntake.rootBudget), {
    target: { value: '8' },
  })
  fireEvent.change(screen.getByLabelText('本次输入：待核对台账'), { target: { value: '当期明细' } })
  fireEvent.click(save)
  await screen.findByText(/已保存第 1 版准备清单/)
  fireEvent.click(screen.getByRole('button', { name: messages.formalIntake.checkExecution }))
  await screen.findByText(/执行费用上限为 ¥0/)
  expect(screen.getByText(/独立单轮复核 send/)).toBeVisible()
  expect(screen.queryByRole('button', { name: messages.formalIntake.confirmExecution })).toBeNull()
  fireEvent.change(screen.getByLabelText(/待核对台账 的参考资料/), { target: { value: '' } })
  fireEvent.change(screen.getByLabelText('本次输入：待核对台账'), { target: { value: '新明细' } })
  expect(screen.queryByText(/执行费用上限为 ¥0/)).toBeNull()
  expect(requests[2].body).toEqual({
    review_digest: review,
    expected_revision: 0,
    values: { ledger: '当期明细' },
    materials: { ledger: material },
    accounts: { [digest]: account },
    model_choices: {},
    budget_limit: '8',
  })
  fireEvent.click(save)
  await screen.findByText(/已保存第 2 版准备清单/)
  fireEvent.click(screen.getByRole('button', { name: messages.formalIntake.checkExecution }))
  await screen.findByText(/递交.*example.test.*report/)
  fireEvent.click(screen.getByText(messages.formalIntake.nestedExperts))
  expect(screen.getByText(/最长有效 24 小时/)).toBeVisible()
  expect(screen.getByText('复核子专家')).toBeVisible()
  const section = messages.formalIntake
  fireEvent.click(screen.getByText(section.resourcesAdvanced))
  fireEvent.click(screen.getByText(section.resourcesEdit))
  fireEvent.click(screen.getByText(section.resourcesAll))
  fireEvent.change(screen.getAllByLabelText(section.resourceTerm)[0], {
    target: { value: 'minutes' },
  })
  fireEvent.change(screen.getByRole('spinbutton', { name: section.resourceMinutes }), {
    target: { value: '45' },
  })
  fireEvent.click(screen.getByText(section.resourcesKeep))
  expect(screen.getByText(/45 分钟内/)).toBeVisible()
  expect(screen.getByText(/交给父级专家的输出.*checked/)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: messages.formalIntake.confirmExecution }))
  expect(
    await screen.findByRole('link', { name: messages.formalIntake.openExecution }),
  ).toHaveAttribute('href', `/zh-CN/workbench/projects/${project}/c/${task}`)
  expect(screen.getByText('已接收报告')).toBeInTheDocument()
  expect(requests.filter((r) => r.path.endsWith('/execution')).map((r) => r.body)).toEqual([
    {
      revision: 2,
      preview_digest: review,
      resources: [{ scope_id: digest, minutes: 45 }, { scope_id: review }],
    },
  ])
})

it('空窗口只在用户继续查找时翻页，改题从头查，查尽后撤下继续入口', async () => {
  const project = parts('项目页')[4]
  const requests: { question: string; directory_offset?: number }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit = {}) => {
      const path = String(input).split('?')[0]
      if (path === '/api/workbench/expert/entry') return Response.json({ unified: true })
      if (init.method === 'POST' && path.endsWith('/find-expert')) {
        const body = JSON.parse(String(init.body))
        requests.push(body)
        return Response.json({ empty: true, next: body.directory_offset ? null : 96 })
      }
      return Response.json(sample(path) ?? {})
    }),
  )
  page(<AskExpertScreen project={project} from={null} />)
  const question = screen.getByRole('textbox', { name: messages.askExpert.question })
  fireEvent.change(
    await screen.findByRole('spinbutton', { name: messages.formalIntake.matchCap }),
    {
      target: { value: '1.25' },
    },
  )
  const start = () => screen.getByRole('button', { name: messages.formalIntake.unifiedTitle })
  fireEvent.change(question, { target: { value: '原题' } })
  await waitFor(() => expect(start()).toBeEnabled())
  fireEvent.click(start())
  await screen.findByText(messages.formalIntake.emptyWindow)
  expect(requests).toHaveLength(1)
  fireEvent.change(question, { target: { value: '新题' } })
  expect(screen.queryByText(messages.formalIntake.emptyWindow)).toBeNull()
  await waitFor(() => expect(start()).toBeEnabled())
  fireEvent.click(start())
  await screen.findByText(messages.formalIntake.emptyWindow)
  const next = screen.getByRole('button', { name: messages.formalIntake.continueSearch })
  fireEvent.click(next)
  await screen.findByText(messages.formalIntake.empty)
  expect(screen.queryByRole('button', { name: messages.formalIntake.continueSearch })).toBeNull()
  expect(requests.map((r) => [r.question, r.directory_offset])).toEqual([
    ['原题', undefined],
    ['新题', undefined],
    ['新题', 96],
  ])
})

it('未匹配时由用户明确结束，重读回执，改题另开委托', async () => {
  const project = parts('项目页')[4]
  const task = '33333333-3333-4333-8333-333333333333'
  const fingerprint = 'sha256:' + 'a'.repeat(64)
  const starts: Record<string, unknown>[] = []
  const decisions: unknown[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit = {}) => {
      const path = String(input).split('?')[0]
      if (path === '/api/workbench/expert/entry') return Response.json({ unified: true })
      if (init.method === 'POST' && path.endsWith('/find-expert')) {
        starts.push(JSON.parse(String(init.body)))
        return Response.json({ task_id: task })
      }
      if (init.method === 'PUT' && path.endsWith('/end')) {
        const body = JSON.parse(String(init.body))
        decisions.push(body)
        return Response.json(body)
      }
      if (path.endsWith('/find-expert/' + task))
        return Response.json({
          task_id: task,
          project_id: project,
          question: '核对交易',
          state: 'SUCCEEDED',
          formal: {
            selected: null,
            scope_preview: null,
            review_digest: fingerprint,
            options: [],
            more: false,
            ended: decisions.length > 0,
            match: {
              outcome: 'no_match',
              picks: [],
              requirements: [],
              clarification: null,
              explanation: '已查专家无法核对交易',
            },
          },
        })
      return Response.json(sample(path) ?? {})
    }),
  )
  page(<AskExpertScreen project={project} from={null} />)
  const question = screen.getByRole('textbox', { name: messages.askExpert.question })
  fireEvent.change(
    await screen.findByRole('spinbutton', { name: messages.formalIntake.matchCap }),
    {
      target: { value: '1.25' },
    },
  )
  const start = () => screen.getByRole('button', { name: messages.formalIntake.unifiedTitle })
  fireEvent.change(question, { target: { value: '核对交易' } })
  await waitFor(() => expect(start()).toBeEnabled())
  fireEvent.click(start())
  const finish = await screen.findByRole('button', { name: messages.formalIntake.end })
  expect(decisions).toHaveLength(0)
  fireEvent.click(finish)
  await screen.findByText(messages.formalIntake.ended)
  expect(screen.queryByRole('button', { name: messages.formalIntake.end })).toBeNull()
  expect(decisions).toEqual([{ review_digest: fingerprint }])
  fireEvent.change(question, { target: { value: '新的问题' } })
  expect(start()).toBeDisabled()
  fireEvent.change(
    await screen.findByRole('spinbutton', { name: messages.formalIntake.matchCap }),
    {
      target: { value: '0.08' },
    },
  )
  await waitFor(() => expect(start()).toBeEnabled())
  fireEvent.click(start())
  await waitFor(() => expect(starts).toHaveLength(2))
  expect(starts[1].question).toBe('新的问题')
  expect(starts[1]).toMatchObject({ match_budget: { limit: '0.08', currency: 'CNY' } })
  expect(starts[1]).not.toHaveProperty('revises')
})

it('shows one ask action on a fresh unified entry without legacy choices', async () => {
  const project = parts('项目页')[4]
  page(<AskExpertScreen project={project} from={null} />)
  expect(
    await screen.findByRole('button', { name: messages.formalIntake.unifiedTitle }),
  ).toBeDisabled()
  expect(screen.queryByRole('link', { name: '自己去knowmart请专家' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'ai去knowmart请回专家' })).toBeNull()
  expect(screen.queryByRole('link', { name: '去knowlab提交创意' })).toBeNull()
  expect(calls).toHaveLength(0)
})

it('shows the actual change before the owner starts a separate request for an acquired revision', async () => {
  const { HandoffVersions } = await import('@/features/expert/ui/expert-continuity')
  const task = '11111111-1111-4111-8111-111111111111'
  const next = '22222222-2222-4222-8222-222222222222'
  const reference = { method_id: task, version: 2, digest: 'sha256:' + 'a'.repeat(64) }
  const candidate = {
    reference,
    declaration: {
      title: 'Receipt',
      promises: { receive: 'Review receipts' },
      applies_when: [],
      excludes: [],
    },
    promise_outputs: {},
  }
  let adopted = false
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init: RequestInit = {}) => {
      expect(String(path)).toContain(task + '/handoff/versions')
      if (init.method === 'PUT') {
        expect(JSON.parse(String(init.body))).toEqual({
          reference,
          review_digest: 'reviewed',
          match_budget: { limit: '1.25', currency: 'CNY' },
        })
        adopted = true
        return Response.json({ task_id: next })
      }
      return Response.json({
        previous: null,
        options: [
          {
            candidate,
            review_digest: 'reviewed',
            changes: { purpose: { before: 'Old scope', after: 'Revised scope' } },
          },
        ],
        adopted: adopted ? [{ task_id: next, reference }] : [],
      })
    }),
  )
  page(<HandoffVersions task={task} />)
  fireEvent.click(screen.getByRole('button', { name: messages.expertContinuity.checkVersions }))
  fireEvent.click(await screen.findByText(messages.expertContinuity.changes))
  expect(screen.getByText('Revised scope', { exact: false })).toBeInTheDocument()
  expect(adopted).toBe(false)
  fireEvent.change(
    await screen.findByRole('spinbutton', { name: messages.formalIntake.matchCap }),
    {
      target: { value: '1.25' },
    },
  )
  fireEvent.click(screen.getByRole('button', { name: messages.expertContinuity.adopt }))
  await waitFor(() =>
    expect(screen.getByRole('link')).toHaveAttribute('href', '?formalMatch=' + next),
  )
})
