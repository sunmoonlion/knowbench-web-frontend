import { WorkbenchError } from '@/lib/workbench/http'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, expect, it, vi } from 'vitest'
import { WorkbenchProvider } from '@/lib/workbench/context'
import { ResourceHistory } from '@/components/workbench/resource-history'
import { MethodSkillCenterSection } from '@/features/methods'
import * as access from '@/lib/workbench/resource-grants'
import * as registry from '@/lib/workbench/method-skill-center'
import * as api from '@/lib/workbench/resource-history'
import zh from '@/messages/zh-CN.json'

const push = vi.fn()
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push }),
}))
const owner = crypto.randomUUID(),
  task = crypto.randomUUID(),
  record = crypto.randomUUID()
const t = zh.resourceHistory
const item: api.UsageRecord = {
  record_id: record,
  session_id: crypto.randomUUID(),
  task_id: task,
  attempt_id: crypto.randomUUID(),
  at: '2026-12-15T12:00:00Z',
  scene: 'expert',
  mode: 'codex',
  resource: 'mcp',
  status: 'unknown',
  name: 'Office',
  action: 'send',
  account: 'sample',
  asset_id: null,
  version: '5',
  method_id: null,
  step: 'send-notice',
  amount: null,
  currency: null,
  fee: 'unconfirmed',
  revision: 4,
  hidden: false,
  group_size: 1,
}
const page = {
  items: [item],
  as_of: item.at,
  cursor: null,
  total: 1,
  visible: 1,
  matched: 1,
  groups: 1,
}
const detail: api.UsageDetail = {
  ...item,
  project_id: crypto.randomUUID(),
  environment_id: null,
  control: 'WAITING',
  role: null,
  turn_id: 'turn-1',
  model: null,
  duration_ms: null,
  purpose: 'report',
  effect: 'send',
  evidence: null,
  reference: null,
  approval_id: null,
  authorization_id: null,
  decision_id: null,
  approval: null,
  read_withdrawn: false,
  skill_read_id: null,
  authorization_revision: 1,
  authority: 'selection',
  decision: 'answered',
  current: 'withdrawn',
  native: 'unknown',
  native_permission_id: null,
  cost_receipts: [],
  billing_receipts: [],
  billing_pending: true,
  pending_script_currency: null,
  provider_fee: null,
  input_count: 1,
  output_count: null,
  delivery: null,
  cancel_pending: true,
  reason: null,
}
function fixture() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  function renderForOwner(actorId = owner, center = false) {
    return (
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="zh-CN" messages={zh} timeZone="UTC">
          <WorkbenchProvider
            user={{ actorId, name: 'user', email: null }}
            csrfToken="csrf"
            locale="zh-CN"
          >
            {center ? <MethodSkillCenterSection /> : <ResourceHistory owner={actorId} />}
          </WorkbenchProvider>
        </NextIntlClientProvider>
      </QueryClientProvider>
    )
  }
  return renderForOwner
}
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
async function click(name: string) {
  fireEvent.click(await screen.findByRole('button', { name }))
}

function mockAccountDirectory() {
  const fetcher = vi.fn(async () =>
    Response.json({
      app: 'knowbench',
      targets: { knowservice: { web_base_url: 'https://account.example.test' } },
    }),
  )
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}

it('checks a pending program charge by original call without displaying an acknowledged bill', async () => {
  const debit = crypto.randomUUID()
  const call = { ...item, resource: 'program', status: 'succeeded' } as const
  const row = api.detail.parse({
    ...detail,
    ...call,
    cost_receipts: [debit],
    pending_script_currency: 'CNY',
  })
  for (const other of [
    { cost_receipts: [] },
    { resource: 'mcp' },
    { billing_pending: false },
    { task_id: null },
    { attempt_id: null },
    { status: 'running' },
    { fee: 'confirmed' },
    { amount: '0.04' },
    { pending_script_currency: 'ABC' },
  ]) {
    expect(api.detail.safeParse({ ...row, ...other }).success).toBe(false)
  }
  vi.spyOn(api, 'usagePage').mockResolvedValue({ ...page, items: [call] })
  vi.spyOn(api, 'usageDetail').mockResolvedValue(row)
  const fetcher = mockAccountDirectory()
  render(fixture()())
  await click(t.detail)
  fireEvent.click(await screen.findByText(t.checkCosts))
  expect(screen.getByText(t.billingPending)).toBeVisible()
  expect(screen.queryByRole('link', { name: /查原账项/ })).toBeNull()
  const link = await screen.findByRole('link', { name: /按原调用核查程序费用/ })
  const url = new URL(link.getAttribute('href')!)
  expect(url.origin).toBe('https://account.example.test')
  expect(url.searchParams.get('usage_ref')).toBe(record)
  expect(url.searchParams.get('currency')).toBe('CNY')
  expect(url.href).not.toContain(debit)
  expect(fetcher).toHaveBeenCalledTimes(1)
})

it('links the acknowledged usage of this turn without exposing ledger IDs or losing pending items', async () => {
  const reference = crypto.randomUUID()
  const debit = crypto.randomUUID()
  const receipt = { reference, currency: 'CNY', kind: 'conversation', occurred: item.at } as const
  const row = api.detail.parse({ ...detail, cost_receipts: [debit], billing_receipts: [receipt] })
  expect(api.detail.safeParse({ ...row, turn_id: null }).success).toBe(false)
  expect(api.detail.safeParse({ ...row, billing_receipts: [receipt, receipt] }).success).toBe(false)
  for (const kind of ['script', 'instruction']) {
    expect(api.detail.safeParse({ ...row, billing_receipts: [{ ...receipt, kind }] }).success).toBe(
      false,
    )
  }
  vi.spyOn(api, 'usagePage').mockResolvedValue(page)
  vi.spyOn(api, 'usageDetail').mockResolvedValue(row)
  const fetcher = mockAccountDirectory()
  render(fixture()())
  await click(t.detail)
  fireEvent.click(await screen.findByText(t.checkCosts))
  expect(screen.getByText(t.turnCosts)).toBeVisible()
  expect(screen.getByText(t.billingPending)).toBeVisible()
  const link = await screen.findByRole('link', { name: /查原账项 · 会话/ })
  const url = new URL(link.getAttribute('href')!)
  expect(url.origin).toBe('https://account.example.test')
  expect(url.searchParams.get('usage_ref')).toBe(reference)
  expect(url.searchParams.get('currency')).toBe('CNY')
  expect(url.href).not.toContain(debit)
  expect(fetcher).toHaveBeenCalledTimes(1)
})

it('keeps the original call visible without inventing a charge for an unacknowledged debit', async () => {
  vi.spyOn(api, 'usagePage').mockResolvedValue(page)
  vi.spyOn(api, 'usageDetail').mockResolvedValue({
    ...detail,
    cost_receipts: [crypto.randomUUID()],
  })
  render(fixture()())
  await click(t.detail)
  fireEvent.click(await screen.findByText(t.checkCosts))
  expect(screen.getByText(t.billingPending)).toBeVisible()
  expect(screen.queryByRole('link', { name: /查原账项/ })).toBeNull()
})

it('keeps filters across views, expands the pinned task and distinguishes unknown from successful', async () => {
  const search = vi.spyOn(api, 'usagePage').mockResolvedValue(page)
  vi.spyOn(api, 'usageDetail').mockResolvedValue(detail)
  render(fixture()())
  await click(t.filter)
  fireEvent.change(screen.getByLabelText(t.field.status), { target: { value: 'unknown' } })
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'send' } })
  fireEvent.submit(screen.getByRole('searchbox').closest('form')!)
  await click(t.task)
  await click(t.expand)
  await waitFor(() =>
    expect(search).toHaveBeenLastCalledWith(
      expect.objectContaining({
        term: 'send',
        status: 'unknown',
        task_id: task,
        as_of: item.at,
        group: 'time',
      }),
      'csrf',
    ),
  )
  await click(t.detail)
  expect(await screen.findByText(t.cancelPending)).toBeVisible()
  fireEvent.click(screen.getByText(t.basis))
  expect(screen.getByText(t.current.withdrawn)).toBeVisible()
  expect(screen.getByText(t.decision.answered)).toBeVisible()
  const commission = crypto.randomUUID()
  const reference = crypto.randomUUID()
  const body = {
    basis: 'usage',
    target_id: record,
    task_id: task,
    session_id: item.session_id,
    attempt_id: item.attempt_id,
  }
  const post = vi.fn(async () =>
    Response.json({
      ...body,
      reference,
      actor_id: owner,
      commission_id: commission,
      project_id: detail.project_id,
      expires_at: item.at,
    }),
  )
  vi.stubGlobal('fetch', post)
  await click(t.origin)
  await waitFor(() =>
    expect(push).toHaveBeenCalledWith(
      expect.stringContaining('commission=' + commission + '&resource=' + reference),
    ),
  )
  expect(post).toHaveBeenCalledWith(
    '/api/workbench/method-skill-center/returns',
    expect.objectContaining({ method: 'POST', body: JSON.stringify(body) }),
  )
  expect(screen.queryByText(t.status.succeeded, { selector: 'article span' })).toBeNull()
  expect(screen.getAllByText(t.status.unknown, { selector: 'article span' })).toHaveLength(2)
})
it('reuses the exact operation after a lost response without changing the evidence', async () => {
  vi.spyOn(api, 'usagePage').mockResolvedValue(page)
  vi.spyOn(api, 'usageDetail').mockResolvedValue(detail)
  const save = vi
    .spyOn(api, 'changeVisibility')
    .mockRejectedValueOnce(new Error('offline'))
    .mockImplementation(async (id, request) => ({
      ...request,
      record_id: id,
      revision: 5,
      decided_at: item.at,
    }))
  render(fixture()())
  await click(t.detail)
  await click(t.hide)
  await click(t.retry)
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2))
  expect(save.mock.calls[0]).toEqual(save.mock.calls[1])
  expect(save.mock.calls[0]).toEqual([
    record,
    expect.objectContaining({ hidden: true, revision: 4 }),
    'csrf',
  ])
})
it('drops detail, previous pages and return targets on account changes', async () => {
  const wrapper = fixture()
  vi.spyOn(registry, 'searchResources').mockResolvedValue({
    items: [],
    source_count: 0,
    unit_count: 0,
    skill_count: 0,
    total: 0,
    revision: 'a'.repeat(64),
    checked_at: '2026-12-15T12:00:00Z',
  })
  const lookup = vi
    .spyOn(api, 'usagePage')
    .mockResolvedValueOnce({ ...page, cursor: 'a' })
    .mockResolvedValueOnce(page)
    .mockResolvedValue({ ...page, items: [], total: 0 })
  vi.spyOn(api, 'usageDetail').mockResolvedValue(detail)
  const view = render(wrapper(owner, true))
  await click(zh.methodSkillCenter.tabs.usage)
  await click(t.next)
  await click(t.detail)
  await screen.findByText(t.cancelPending)
  view.rerender(wrapper(crypto.randomUUID(), true))
  expect(screen.queryByText(t.cancelPending)).toBeNull()
  expect(screen.queryByText('sample')).toBeNull()
  await click(zh.methodSkillCenter.tabs.usage)
  expect(await screen.findByText(t.empty)).toBeVisible()
  expect(lookup.mock.calls.at(-1)?.[0].cursor).toBeUndefined()
})

it('counts one decision covering two paths, opens its exact receipts and resets on account switch', async () => {
  const wrapper = fixture()
  const grant = crypto.randomUUID()
  vi.spyOn(registry, 'searchResources').mockResolvedValue({
    items: [],
    source_count: 0,
    unit_count: 0,
    skill_count: 0,
    total: 0,
    revision: 'a'.repeat(64),
    checked_at: '2026-12-15T12:00:00Z',
  })
  const path: access.Grant['paths'][number] = {
    state: 'active',
    name: 'Example mail',
    account: 'test account',
    asset_id: crypto.randomUUID(),
    version: '3',
    entry: 'send',
    step: 'Review',
    purpose: 'Report',
    fields: [],
    dependencies: [],
    delegated: false,
    verified_zero: false,
    changed_at: null,
    context: null,
    destination: null,
    expires_at: null,
    effect: 'send',
  }
  const original: access.Grant = {
    basis: 'decision',
    grant_id: grant,
    revision: '2',
    decided_at: item.at,
    expires_at: null,
    reference: null,
    task_id: task,
    session_id: item.session_id,
    paths: [path, { ...path, state: 'withdrawn', step: 'Notify' }],
  }
  const lookup = vi.spyOn(access, 'grantPage').mockResolvedValue({
    items: [original],
    gaps: [],
    unverified: 0,
    matched: 1,
    checked_at: item.at,
    cursor: null,
  })
  const search = vi.spyOn(api, 'usagePage').mockResolvedValue(page)
  vi.spyOn(api, 'usageDetail').mockResolvedValue({
    ...detail,
    decision_id: grant,
    asset_id: path.asset_id,
    version: path.version,
  })
  const view = render(wrapper(owner, true))
  const g = zh.resourceGrants
  await click(zh.methodSkillCenter.tabs.grants)
  await click(g.detail)
  expect(screen.getByText(g.state.withdrawn)).toBeVisible()
  expect(screen.getByText(g.state.active)).toBeVisible()
  await click(g.history)
  await click(t.detail)
  expect(search).toHaveBeenCalledWith(
    expect.objectContaining({ decision_id: grant, task_id: task, visibility: 'all' }),
    'csrf',
  )
  fireEvent.click(await screen.findByText(t.basis))
  await click(t.grants)
  await click(g.detail)
  expect(lookup).toHaveBeenCalledWith(
    expect.objectContaining({
      basis: 'decision',
      grant_id: grant,
      view: 'all',
      asset_id: path.asset_id,
      version: path.version,
    }),
    'csrf',
  )
  await click(g.history)
  await click(t.detail)
  expect(search.mock.lastCall?.[0]).toMatchObject({
    decision_id: grant,
    task_id: task,
    asset_id: path.asset_id,
    version: path.version,
  })
  await click(t.filter)
  const edition = screen.getByLabelText(t.field.version)
  expect(edition).toHaveAttribute('readonly')
  fireEvent.change(edition, { target: { value: '7' } })
  fireEvent.submit(edition.closest('form')!)
  await waitFor(() => expect(search.mock.lastCall?.[0].version).toBe(path.version))
  await click(t.clear)
  await waitFor(() => expect(search.mock.lastCall?.[0].asset_id).toBeUndefined())
  expect(search.mock.lastCall?.[0].decision_id).toBeUndefined()
  view.rerender(wrapper(crypto.randomUUID(), true))
  expect(screen.queryByText(/Example mail/)).toBeNull()
  expect(screen.queryByText(new RegExp(grant))).toBeNull()
})

it('opens only the account that needs authorization from the current grants view', async () => {
  const account = crypto.randomUUID()
  const queries = vi.spyOn(registry, 'searchResources').mockResolvedValue({
    items: [],
    source_count: 0,
    unit_count: 0,
    skill_count: 0,
    total: 0,
    revision: 'b'.repeat(64),
    checked_at: item.at,
  })
  const requests: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    requests.push(String(url))
    return Response.json({
      checked_at: item.at,
      matched: 0,
      unverified: 0,
      cursor: null,
      items: [],
      gaps: [
        {
          name: 'Office',
          account: 'Project inbox',
          asset_id: account,
          task_id: null,
          state: 'reauth_required',
        },
      ],
    })
  })
  render(fixture()(owner, true))
  await click(zh.methodSkillCenter.tabs.grants)
  expect(await screen.findByText(/Project inbox/)).toBeVisible()
  await click(zh.resourceGrants.openAccount)
  await waitFor(() =>
    expect(queries.mock.lastCall?.[0]).toMatchObject({
      kind: 'mcp',
      asset_id: account,
      page: 1,
      term: '',
      attention: false,
    }),
  )
  expect(screen.getByRole('button', { name: zh.methodSkillCenter.tabs.resources })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  expect(await screen.findByRole('alert')).toHaveTextContent(zh.methodSkillCenter.changed)
  expect(requests).toHaveLength(1)
  expect(requests[0]).toMatch(/grants\/search$/)
})

it.each(['read', 'used'] as const)(
  'keeps the %s Skill and each downstream receipt distinct',
  async (status) => {
    const load = {
      ...item,
      action: 'skill_read',
      resource: 'skill' as const,
      status,
      name: 'Guide',
      account: null,
    }
    const search = vi
      .spyOn(api, 'usagePage')
      .mockResolvedValueOnce({ ...page, items: [load] })
      .mockResolvedValue(page)
    vi.spyOn(api, 'usageDetail').mockResolvedValue({ ...detail, ...load })
    render(fixture()())
    await click(t.detail)
    expect(
      await screen.findByText(status === 'read' ? t.readEvidence : t.usedEvidence),
    ).toBeVisible()
    expect(search).toHaveBeenCalledTimes(1)
    await click(t.skillCalls)
    await screen.findByText(t.status.unknown)
    expect(search.mock.lastCall).toEqual([
      expect.objectContaining({ skill_read_id: record, visibility: 'all' }),
      'csrf',
    ])
  },
)

it.each(['direct', 'codex'] as const)(
  'matches expert %s filters, summary and execution evidence',
  async (mode) => {
    const scene = 'expert'
    const search = vi
      .spyOn(api, 'usagePage')
      .mockResolvedValue({ ...page, items: [{ ...item, scene, mode }] })
    vi.spyOn(api, 'usageDetail').mockResolvedValue({
      ...detail,
      scene,
      mode,
      turn_id: mode === 'codex' ? 'turn-1' : null,
    })
    render(fixture()())
    await click(t.filter)
    fireEvent.change(screen.getByLabelText(t.field.scene), { target: { value: scene } })
    fireEvent.change(screen.getByLabelText(t.field.mode), { target: { value: mode } })
    fireEvent.submit(screen.getByRole('searchbox').closest('form')!)
    await waitFor(() =>
      expect(search).toHaveBeenLastCalledWith(expect.objectContaining({ scene, mode }), 'csrf'),
    )
    await click(t.detail)
    fireEvent.click(await screen.findByText(t.execution))
    expect(
      screen.getByText([t.scene.expert, t.mode[mode], item.account, item.step].join(' · ')),
    ).toBeVisible()
    for (const [field, value] of [
      [t.field.scene, t.scene.expert],
      [t.field.mode, t.mode[mode]],
    ]) {
      expect(screen.getByText(field, { selector: 'dt' }).nextElementSibling).toHaveTextContent(
        value,
      )
    }
  },
)

it('shows the original provider terms after withdrawal and keeps unresolved fees separate', async () => {
  vi.spyOn(api, 'usagePage').mockResolvedValue(page)
  const row = api.detail.parse({ ...detail, provider_fee: 'no_increment' })
  expect(api.detail.safeParse({ ...row, resource: 'program' }).success).toBe(false)
  vi.spyOn(api, 'usageDetail').mockResolvedValue(row)
  render(fixture()())
  await click(t.detail)
  expect(await screen.findByText(zh.capabilities.zeroActionCost)).toBeVisible()
  fireEvent.click(screen.getByText(t.checkCosts))
  expect(screen.getByText(t.billingPending)).toBeVisible()
  expect(screen.queryByText(/0\.00 CNY/)).toBeNull()
})

it('shows the original package version and asset next to its receipt after removal', async () => {
  const script = {
    ...detail,
    scene: 'work' as const,
    resource: 'program' as const,
    status: 'succeeded' as const,
    action: 'skill_run',
    asset_id: crypto.randomUUID(),
    name: '多仓订单履约核对',
    version: '3.2',
    cancel_pending: false,
  }
  vi.spyOn(api, 'usagePage').mockResolvedValue({ ...page, items: [script] })
  vi.spyOn(api, 'usageDetail').mockResolvedValue(script)
  render(fixture()())
  await click(t.detail)
  fireEvent.click(await screen.findByText(t.execution))
  expect(
    screen.getByText(t.field.version, { selector: 'dt' }).nextElementSibling,
  ).toHaveTextContent('3.2')
  expect(
    screen.getByText(t.field.asset_id, { selector: 'dt' }).nextElementSibling,
  ).toHaveTextContent(script.asset_id)
  fireEvent.click(screen.getByText(t.basis))
  expect(screen.getByText(t.current.withdrawn)).toBeVisible()
})

it('retrieves only the Skill read tied to this call', async () => {
  const id = crypto.randomUUID()
  const search = vi.spyOn(api, 'usagePage').mockResolvedValue(page)
  vi.spyOn(api, 'usageDetail').mockResolvedValue({ ...detail, skill_read_id: id })
  render(fixture()())
  await click(t.detail)
  await click(t.skillSource)
  await waitFor(() =>
    expect(search.mock.lastCall).toEqual([
      expect.objectContaining({ record_id: id, visibility: 'all' }),
      'csrf',
    ]),
  )
})

it('刷新分开处理暂时失败、撤权和恢复，不能重复发起资源操作', async () => {
  const pages = vi
    .spyOn(api, 'usagePage')
    .mockResolvedValueOnce(page)
    .mockRejectedValueOnce(new WorkbenchError('backend_unavailable', 503))
    .mockRejectedValueOnce(new WorkbenchError('forbidden', 403))
    .mockRejectedValueOnce(new WorkbenchError('backend_unavailable', 503))
    .mockResolvedValue(page)
  const write = vi.spyOn(api, 'changeVisibility')
  render(fixture()())
  await screen.findByText('Office · 5')
  await click(t.refresh)
  expect(await screen.findByText(/上次核对时间/)).toHaveTextContent(record)
  expect(screen.queryByText(/Office/)).toBeNull()
  await click(t.refresh)
  await waitFor(() => expect(screen.queryByText(/上次核对时间/)).toBeNull())
  await click(t.refresh)
  await waitFor(() => expect(pages).toHaveBeenCalledTimes(4))
  expect(screen.queryByText(/上次核对时间/)).toBeNull()
  await click(t.refresh)
  await screen.findByText('Office · 5')
  expect(write).not.toHaveBeenCalled()
})
