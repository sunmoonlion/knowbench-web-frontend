import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ResourcePermissions } from '@/components/workbench/resource-permissions'
import { WorkbenchProvider } from '@/lib/workbench/context'
import type {
  ResourceDecision,
  ResourcePage,
  ResourceReceipt,
} from '@/lib/workbench/resource-permissions'
import { delegationOptionSchema } from '@/lib/workbench/capabilities'
import zh from '@/messages/zh-CN.json'
import samples from '@/tests/fixtures/capabilities-v1.samples.json'
vi.mock('next/navigation', () => ({ usePathname: () => '/zh-CN/workbench/example' }))
const s = samples.ResourceDelegationSelection
const t = zh.taskResources
const task = s.method.task_id
const root = '/api/workbench/tasks/' + task + '/resource-permissions'
const authority = {
  ...delegationOptionSchema.parse(s.method.delegation_options[0]),
  expires_at: '2098-09-15T00:00:00Z',
}
const tool = authority.tool_key
const original = '77111111-1111-4111-8111-111111111111'
const writes: ResourceDecision[] = []
const reads: string[] = []
let page: ResourcePage
let receipt: ResourceReceipt
let client: QueryClient
let disconnected: boolean
function makePage(): ResourcePage {
  const path = {
    index: 0,
    step_id: 'inspect',
    title: '复核',
    context: 'a'.repeat(64),
    delivery: ['报告'],
    depends_on: ['原件'],
    current: true,
    completed: false,
    status: 'required' as const,
    last_decision: null,
    expires_at: null,
    selected: null,
    actions: ['grant' as const, 'refuse' as const],
    delegation_options: [authority],
    calls: {},
  }
  return {
    task_id: task,
    currency: 'CNY',
    spent: '0.04',
    checked_at: '2026-12-16T03:00:00Z',
    closed: false,
    paused: false,
    completed: ['生成明细'],
    history: [],
    requests: [
      {
        request_id: 'c'.repeat(64),
        revision: 'd'.repeat(64),
        skills: {},
        requirements: structuredClone(
          s.method.access_requirements,
        ) as ResourcePage['requests'][number]['requirements'],
        options: [
          {
            kind: 'tool',
            key: tool,
            name: 'send',
            account: '复核账号',
            revision: 1,
            available: true,
            requirement_id: 'deliver-notice',
          },
        ],
        suggested: { tools: [tool], skills: [], delegations: {} },
        deadline: '2099-09-15T00:00:00Z',
        waiting: true,
        fixed: false,
        paths: [
          path,
          {
            ...path,
            step_id: 'notice',
            title: '告知',
            context: 'b'.repeat(64),
            index: 1,
            delivery: ['通知'],
            current: false,
          },
        ],
      },
    ],
  }
}
function show(actor = 'reviewer') {
  return render(
    <NextIntlClientProvider locale="zh-CN" messages={zh} timeZone="Asia/Shanghai">
      <QueryClientProvider client={client}>
        <WorkbenchProvider
          locale="zh-CN"
          csrfToken="fixture"
          user={{ actorId: actor, name: 'Example', email: null }}
        >
          <ResourcePermissions task={task} shown={1} />
        </WorkbenchProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  )
}
beforeEach(() => {
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  sessionStorage.clear()
  page = makePage()
  reads.length = 0
  writes.length = 0
  disconnected = false
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      if (init.method === 'GET') {
        reads.push(url)
        if (url === root) return Response.json(page)
        if (url === root + '/decisions/' + receipt.operation_id) return Response.json(receipt)
      }
      expect(url).toBe(root + '/decisions')
      expect(init.method).toBe('POST')
      expect(new Headers(init.headers).get('X-CSRF-Token')).toBe('fixture')
      const body: ResourceDecision = JSON.parse(String(init.body))
      writes.push(body)
      receipt = {
        operation_id: body.operation_id,
        request_id: body.request_id,
        task_id: task,
        action: body.action,
        previous: body.previous,
        decided_at: page.checked_at,
        revision: 1,
        steps: Object.fromEntries(
          body.contexts.map((k) => [k, page.requests[0].paths.find((p) => p.context === k)!.title]),
        ),
        deadlines: {},
        authorized: {},
        outstanding: [],
        expires_at: body.expires_at,
        resumed: false,
        paused: page.paused,
      }
      page.history.push(receipt)
      if (disconnected) throw new TypeError('Response lost')
      return Response.json(receipt)
    }),
  )
})
afterEach(() => {
  cleanup()
  client.clear()
  sessionStorage.clear()
  vi.unstubAllGlobals()
})
async function click(name: string | RegExp) {
  const button = await screen.findByRole('button', { name })
  await waitFor(() => expect(button).toBeEnabled())
  fireEvent.click(button)
}
it('按用途说明本步未开放的操作，不提示改绑其他账号', async () => {
  const group = page.requests[0]
  group.skills = { weekly: '1' }
  group.options.push({
    kind: 'skill',
    name: 'weekly',
    key: crypto.randomUUID(),
    revision: 1,
    account: '',
    available: true,
    requirement_id: null,
    dependencies: [
      {
        tool_name: 'milestones',
        service_url: 'https://calendar.example.test/mcp',
        descriptor_digest: null,
        origin: 'declared',
        purpose: '仅在附加里程碑时查询',
        candidates: [],
        status: 'outside_step',
      },
    ],
  })
  show()
  expect(await screen.findByText(zh.capabilities.dependencyStatus.outside_step)).toBeVisible()
  expect(screen.getByText(/仅在附加里程碑时查询/)).toBeVisible()
  expect(
    screen.queryByText(zh.capabilities.dependencyStatus.connection_required),
  ).not.toBeInTheDocument()
  expect(writes).toHaveLength(0)
})

it('groups two steps, keeps close local and grants just the selected step until the earlier expiry', async () => {
  show()
  expect(await screen.findByText('待补授权 1 项，涉及 2 个步骤')).toBeInTheDocument()
  expect(screen.getByText(/拒绝后无法取得.*报告.*通知/)).toBeInTheDocument()
  expect(screen.getByText(/0.04 CNY/)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: zh.capabilities.connections })).toBeEnabled()
  await click(t.action.grant)
  await click(t.later)
  expect(writes).toHaveLength(0)
  await click(t.open)
  await click(t.action.grant)
  fireEvent.click(screen.getByText(t.advanced))
  fireEvent.click(screen.getByRole('checkbox', { name: '告知' }))
  fireEvent.change(screen.getByLabelText(/可缩短期限/), { target: { value: '2097-01-01T10:20' } })
  fireEvent.click(screen.getByText(t.advanced))
  expect(screen.getByText(/其余交付仍需授权.*通知/)).toBeInTheDocument()
  await click(t.confirm.grant)
  expect(await screen.findByRole('status')).toHaveTextContent(/#1 · 已授权/)
  expect(writes).toMatchObject([
    {
      action: 'grant',
      contexts: ['a'.repeat(64)],
      choice: { tools: [tool], delegations: {} },
      expires_at: new Date('2097-01-01T10:20').toISOString(),
    },
  ])
})
it('sends only the selected authority reference and caps its deadline', async () => {
  show()
  await click(t.action.grant)
  fireEvent.click(screen.getByText(t.advanced))
  const select = screen.getByRole('combobox') as HTMLSelectElement
  fireEvent.change(select, { target: { value: select.options[1].value } })
  await click(t.confirm.grant)
  await waitFor(() => expect(writes).toHaveLength(1))
  expect(writes[0].choice?.delegations).toEqual({ [tool]: authority.authority })
  expect(Date.parse(writes[0].expires_at!)).toBe(Date.parse(authority.expires_at))
})
it('requires fresh review when the authority disappears or steps change while choosing', async () => {
  show()
  await click(t.action.grant)
  const group = page.requests[0]
  group.revision = '9'.repeat(64)
  group.paths.pop()
  group.paths[0].delegation_options = []
  await click(t.refresh)
  await screen.findByText(t.changed)
  expect(screen.queryByText(t.confirm.grant)).toBeNull()
  await click(t.review)
  await click(t.action.grant)
  fireEvent.click(screen.getByText(t.advanced))
  expect(screen.queryByRole('combobox')).toBeNull()
  fireEvent.change(screen.getByLabelText(/可缩短期限/), { target: { value: '2000-01-01T00:00' } })
  await click(t.confirm.grant)
  expect(await screen.findByText(t.check)).toBeInTheDocument()
  expect(writes).toHaveLength(0)
})
it('recovers a refusal after a lost reply without resubmitting it', async () => {
  disconnected = true
  show()
  await click(t.action.refuse)
  await click(t.confirm.refuse)
  await screen.findByText(new RegExp(t.found))
  expect(reads).toContain(root + '/decisions/' + writes[0].operation_id)
  expect(writes[0]).toMatchObject({ choice: null, expires_at: null, action: 'refuse' })
  expect(sessionStorage.getItem(sessionStorage.key(0)!)).toEqual(writes[0].operation_id)
  await click(t.sync)
  await waitFor(() => expect(sessionStorage.length).toBe(0))
  expect(writes).toHaveLength(1)
})
it('reopens a refusal only by its receipt and keeps a paused task paused', async () => {
  const request = page.requests[0]
  request.paths.splice(1)
  request.waiting = false
  Object.assign(request.paths[0], {
    status: 'refused',
    actions: ['reconsider'],
    last_decision: original,
  })
  page.paused = true
  show()
  await click(/重新授权 · 复核/)
  await click(t.back)
  expect(writes).toHaveLength(0)
  await click(/重新授权 · 复核/)
  await click(t.confirm.reconsider)
  expect(await screen.findByRole('status')).toHaveTextContent(/保持暂停/)
  expect(writes).toMatchObject([{ previous: original, action: 'reconsider' }])
})
it('permits only withdrawal for an issued running path', async () => {
  const request = page.requests[0]
  request.waiting = false
  for (const p of request.paths)
    Object.assign(p, { status: 'active', actions: ['withdraw'], calls: { dispatching: 1 } })
  show()
  await click(t.action.withdraw)
  expect(screen.queryByText(t.action.grant)).toBeNull()
  expect(screen.getByText(t.explain.withdraw)).toBeInTheDocument()
  await click(t.confirm.withdraw)
  await waitFor(() =>
    expect(writes).toMatchObject([{ action: 'withdraw', choice: null, expires_at: null }]),
  )
})
it('does not recover an operation for another actor or allow a closed task to decide', async () => {
  sessionStorage.setItem(['workbench', 'resource-permissions', 'other', task].join('/'), original)
  page.closed = true
  for (const p of page.requests[0].paths) p.actions = []
  show()
  await screen.findByText(t.closed)
  expect(reads).toEqual([root])
  expect(screen.queryByText(t.action.grant)).toBeNull()
})

it('补授冻结步骤沿用原账号，不能顺带替换连接', async () => {
  const group = page.requests[0]
  group.fixed = true
  group.paths = group.paths.slice(0, 1)
  group.options = []
  group.suggested = null
  group.paths[0].delegation_options = []
  show()
  await click(t.action.grant)
  expect(screen.queryByRole('link', { name: zh.capabilities.connections })).toBeNull()
  await click(t.confirm.grant)
  await waitFor(() =>
    expect(writes).toMatchObject([{ action: 'grant', choice: null, contexts: ['a'.repeat(64)] }]),
  )
})
