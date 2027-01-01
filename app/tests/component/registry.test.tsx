import { WorkbenchError } from '@/lib/workbench/http'
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, within, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { PlanningMethods } from '@/components/workbench/planning-methods'
import { MethodSkillCenterSection } from '@/features/methods'
import { Program } from '@/features/methods/ui/method-skill-center-sources'
import { ProgramReferences } from '@/features/methods/ui/program-references'
import * as references from '@/lib/workbench/program-references'
import * as crossApp from '@/lib/cross-app/client'
import { ProgramRecommendation } from '@/features/methods/ui/program-recommendation'
import { WorkbenchProvider } from '@/lib/workbench/context'
import zh from '@/messages/zh-CN.json'
import * as planning from '@/lib/workbench/planning-methods'
import * as controls from '@/lib/workbench/program-controls'
import samples from '../fixtures/capabilities-v1.samples.json'
import { inspected } from '../fixtures/program-inspection'
import * as review from '@/lib/workbench/program-inspection'
import * as drafts from '@/lib/workbench/program-drafts'
import type { ListedProgram as ProgramListing } from '@/lib/workbench/method-skill-center'
import * as registry from '@/lib/workbench/method-skill-center'
import * as api from '@/lib/workbench/capabilities'
import * as records from '@/lib/workbench/resource-history'

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }))
const asset_id = '088208b5-a2b2-4f7b-a2b8-b5abdedff75d'
const methods = [
  {
    title: '发送成稿',
    reference: {
      method_id: 'fd8e0108-dfbc-46ac-9c30-895e75571c00',
      version: 1,
      digest: 'sha256:' + 'f'.repeat(64),
    },
  },
]
const item: registry.Resource = {
  id: asset_id,
  kind: 'program',
  name: '回执',
  purpose: '核对',
  version: '2',
  revision: 2,
  account: null,
  status: 'active',
  attention: false,
  changed_at: null,
}
const resources = (items: registry.Resource[]) => ({
  items,
  revision: 'b'.repeat(64),
  source_count: items.length,
  unit_count: items.length,
  skill_count: items.filter((x) => x.kind === 'skill').length,
  total: items.length,
  checked_at: '2026-12-16T11:00:00Z',
})
function page(view: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return (
    <NextIntlClientProvider locale="zh-CN" messages={zh} timeZone="Asia/Shanghai">
      <QueryClientProvider client={client}>
        <WorkbenchProvider
          user={{ actorId: asset_id, name: 'Me', email: null }}
          csrfToken="csrf"
          locale="zh-CN"
        >
          {view}
        </WorkbenchProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>
  )
}

function renderPage(view = <MethodSkillCenterSection />) {
  return render(page(view))
}

it('keeps center actions off the page until their event handlers are ready', () => {
  const markup = renderToStaticMarkup(page(<MethodSkillCenterSection />))
  expect(markup).toContain(zh.capabilities.loading)
  expect(markup).not.toContain('<button')
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('只取本人资源，切换筛选重置翻页，返回后恢复焦点', async () => {
  const list = vi.spyOn(registry, 'searchResources').mockImplementation(async (q) => ({
    ...resources([item]),
    source_count: q.kind ? 1 : 21,
    total: q.kind ? 1 : 21,
  }))
  vi.spyOn(records, 'usagePage').mockResolvedValue({
    items: [],
    total: 0,
    groups: 0,
    visible: 0,
    matched: 0,
    as_of: '2026-12-16T11:00:00Z',
    cursor: null,
  })
  const plan = vi.spyOn(planning, 'listPlanningMethods')
  vi.spyOn(registry, 'programVersions').mockResolvedValue([])
  renderPage()
  const t = zh.methodSkillCenter
  fireEvent.click(await screen.findByRole('button', { name: t.nextPage }))
  await waitFor(() =>
    expect(list.mock.calls.at(-1)?.[0]).toMatchObject({ page: 2, revision: 'b'.repeat(64) }),
  )
  fireEvent.click(screen.getByRole('button', { name: t.kind.program }))
  await waitFor(() =>
    expect(list.mock.calls.at(-1)?.[0]).toMatchObject({
      kind: 'program',
      page: 1,
      revision: undefined,
    }),
  )
  expect(screen.queryByRole('button', { name: t.add.mcp })).toBeNull()
  const row = await screen.findByRole('button', { name: /回执/ })
  fireEvent.click(row)
  fireEvent.click(screen.getByRole('button', { name: t.tabs.usage, pressed: false }))
  fireEvent.click(screen.getByRole('button', { name: t.tabs.resources }))
  fireEvent.click(screen.getByRole('button', { name: t.back }))
  await waitFor(() => expect(row).toHaveFocus())
  expect(plan).not.toHaveBeenCalled()
})
it.each(['success', 'lost', 'delayed'])(
  '环境申请固定到当前程序版本，回执 %s 后只查询原申请',
  async (response) => {
    const row: ProgramListing = {
      units: {},
      access: 'owner',
      state: 'active',
      unread: false,
      recommended: false,
      recommendation_basis: 'b'.repeat(64),
      source_id: asset_id,
      version: 4,
      digest: 'sha256:' + 'c'.repeat(64),
      kind: 'script',
      name: '日期差',
      program_contract: {
        purpose: '计算两日期间的自然日',
        input_schema: { type: 'object', properties: {}, additionalProperties: false },
        output_schema: { type: 'object', properties: {}, additionalProperties: false },
        entrypoint: { kind: 'script_file', path: 'date-diff.py' },
        environment: {
          runtime: 'python',
          version: '3.12',
          dependencies: ['python-dateutil==2.9.0.post0'],
        },
      },
    }
    const request: registry.ProgramEnvironmentRequest = {
      request_id: '39ecab84-4f32-4fb2-8b1d-e257ac5828e1',
      source_id: row.source_id,
      version: row.version,
      digest: row.digest,
      environment: row.program_contract!.environment,
      state: 'pending',
      public_reason: null,
      revision: 1,
      submitted_at: '2026-12-20T12:00:00Z',
      updated_at: '2026-12-20T12:00:00Z',
    }
    vi.spyOn(registry, 'programVersions').mockResolvedValue([row])
    vi.spyOn(registry, 'loadSource').mockResolvedValue({ ...row, content: 'print(1)' })
    const check = vi
      .spyOn(registry, 'getProgramEnvironmentRequest')
      .mockResolvedValueOnce({ choice: null, supported: false, request: null })
      .mockResolvedValue({ choice: null, supported: false, request })
    const submit = vi.spyOn(registry, 'submitProgramEnvironmentRequest').mockResolvedValue(request)
    if (response !== 'success') submit.mockRejectedValueOnce(new Error('response lost'))
    if (response === 'delayed') {
      check
        .mockResolvedValueOnce({ choice: null, supported: false, request: null })
        .mockResolvedValueOnce({ choice: null, supported: false, request: null })
    }
    const view = (
      <Program
        pin={{ id: row.source_id, revision: row.version }}
        grants={vi.fn()}
        records={vi.fn()}
        saved={vi.fn()}
        close={vi.fn()}
      />
    )
    const initial = renderPage(view)
    await screen.findByRole('button', { name: /日期差 · v4/ })
    expect(
      await screen.findByRole('button', { name: zh.directRegistry.requestEnvironment }),
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: zh.directRegistry.requestEnvironment }))
    if (response === 'delayed') {
      await screen.findByText(zh.directRegistry.requestUnconfirmed)
      initial.unmount()
      renderPage(view)
      await screen.findByText(zh.directRegistry.requestUnconfirmed)
      expect(
        screen.queryByRole('button', { name: zh.directRegistry.requestEnvironment }),
      ).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: zh.directRegistry.recheckEnvironment }))
    }
    await screen.findByText(/环境申请：待受理/)
    expect(check).toHaveBeenCalledWith(row)
    if (response === 'lost') expect(check).toHaveBeenCalledTimes(2)
    const calls = check.mock.calls.length
    check.mockResolvedValueOnce({
      choice: null,
      supported: false,
      request: { ...request, state: 'preparing', revision: 2 },
    })
    fireEvent.click(
      await screen.findByRole('button', { name: zh.directRegistry.recheckEnvironment }),
    )
    await screen.findByText(
      zh.directRegistry.requestState.replace('{state}', zh.directRegistry.requestStates.preparing),
    )
    expect(check).toHaveBeenCalledTimes(calls + 1)
    expect(submit).toHaveBeenCalledTimes(1)
    expect(submit).toHaveBeenCalledWith(row, expect.any(String), 'csrf')
  },
)

const uses: NonNullable<controls.ProgramControl['impact']['uses']> = {
  workshop: 0,
  drafts: 0,
  trials: 0,
  retention: 0,
  skill_editions: 0,
  experts: 0,
  sessions: 0,
  discovery: [],
  presets: [],
  registration: 'active',
}
const baselineProgram: ProgramListing = {
  units: {},
  access: 'owner',
  state: 'active',
  unread: false,
  recommended: false,
  recommendation_basis: 'b'.repeat(64),
  source_id: asset_id,
  version: 1,
  digest: 'sha256:' + 'd'.repeat(64),
  kind: 'script',
  name: '日期差',
  program_contract: {
    purpose: '计算自然日差',
    input_schema: { type: 'object', properties: {}, additionalProperties: false },
    output_schema: { type: 'object', properties: {}, additionalProperties: false },
    entrypoint: { kind: 'script_file', path: 'date-diff.py' },
    environment: { runtime: 'python', version: '3.13', dependencies: [] },
  },
}

it.each([
  [false, false, 'platformView'],
  [true, false, 'platformReference'],
  [false, true, 'platformTrial'],
  [true, true, 'platformBoth'],
  [true, true, 'licenseExpired'],
] as const)('平台许可 %s/%s 只开放明确许可的动作 %s', async (reference, trial, message) => {
  const expired = message === 'licenseExpired'
  const row = {
    ...baselineProgram,
    recommendation_basis: null,
    access: {
      reference,
      trial,
      expires_at: expired ? '2001-01-01T12:00:00Z' : '2099-12-31T12:00:00Z',
    },
  }
  vi.spyOn(registry, 'programVersions').mockResolvedValue([row])
  const source = vi.spyOn(registry, 'loadSource')
  const env = vi.spyOn(registry, 'getProgramEnvironmentRequest')
  renderPage(
    <Program
      pin={{ id: row.source_id, revision: row.version }}
      grants={vi.fn()}
      records={vi.fn()}
      saved={vi.fn()}
      close={vi.fn()}
    />,
  )
  await screen.findByText(zh.directRegistry[message])
  expect(
    !!screen.queryByRole('button', { name: zh.programTrial.title.replace('{version}', '1') }),
  ).toBe(trial && !expired)
  for (const name of [
    zh.directRegistry.viewSource,
    zh.directRegistry.revise,
    zh.directRegistry.requestEnvironment,
  ]) {
    expect(screen.queryByRole('button', { name })).toBeNull()
  }
  expect(source).not.toHaveBeenCalled()
  expect(env).not.toHaveBeenCalled()
})

it('offers a frozen tool comparison even without a live draft and keeps method and program versions distinct', async () => {
  const t = zh.directRegistry.references
  const { source_id, version, digest } = baselineProgram
  const pin = { source_id, version, digest }
  vi.spyOn(crossApp, 'fetchCrossAppLinks').mockResolvedValue({
    app: 'knowbench',
    targets: { knowlab: { web_base_url: 'https://lab.example.test' } },
  })
  vi.spyOn(references, 'programReferences').mockResolvedValue({
    ...pin,
    page: 1,
    presets: [],
    total: 1,
    revision: 'a'.repeat(64),
    items: [
      {
        kind: 'tool',
        id: methods[0].reference.method_id,
        version: '7',
        title: '核对库存',
        via: null,
        via_id: null,
        via_kind: null,
        via_version: null,
        defaults: [],
        session_kind: null,
        skill_uses: [],
        program_scope: null,
        project_id: null,
      },
    ],
  })
  vi.spyOn(references, 'draftReferences').mockResolvedValue({ ...pin, items: [], after: null })
  renderPage(
    <ProgramReferences
      source={baselineProgram}
      versions={[baselineProgram, ...[2, 3].map((version) => ({ ...baselineProgram, version }))]}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: t.show.replace('{version}', '1') }))
  expect(await screen.findByText(t.emptyDrafts)).toBeVisible()
  const link = await screen.findByRole('link', { name: t.reviewFrozen })
  expect(link.getAttribute('href')).toContain('/studio/' + methods[0].reference.method_id + '?')
  expect(link.getAttribute('href')).not.toContain('candidate=')
  fireEvent.change(screen.getByRole('combobox', { name: t.tryVersion }), { target: { value: '3' } })
  const choice = screen.getByRole('link', { name: t.try.replace('{version}', '3') })
  expect(Object.fromEntries(new URL(choice.getAttribute('href')!).searchParams)).toEqual({
    from: 'knowbench',
    program: asset_id,
    bound: '1',
    candidate: '3',
    frozen: '7',
  })
})

it('keeps visible references when the workshop is offline and distinguishes a verified empty list', async () => {
  const t = zh.directRegistry.references
  const { source_id, version, digest } = baselineProgram
  const pin = { source_id, version, digest }
  vi.spyOn(references, 'programReferences').mockResolvedValue({
    ...pin,
    page: 1,
    presets: [],
    total: 1,
    revision: 'a'.repeat(64),
    items: [
      {
        kind: 'skill',
        id: asset_id,
        version: '3',
        title: '分仓核对',
        via: null,
        via_id: null,
        via_kind: null,
        via_version: null,
        defaults: ['chat'],
        session_kind: null,
        skill_uses: [],
        program_scope: null,
        project_id: null,
      },
    ],
  })
  const lookup = vi
    .spyOn(references, 'draftReferences')
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({ ...pin, items: [], after: null })
  renderPage(<ProgramReferences source={baselineProgram} versions={[baselineProgram]} />)
  expect(lookup).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: t.show.replace('{version}', '1') }))
  expect(await screen.findByText(t.draftsUnknown)).toBeVisible()
  expect(screen.queryByText(t.emptyDrafts)).toBeNull()
  expect(await screen.findByText('分仓核对')).toBeVisible()
  expect(screen.getByText(t.defaults + ' ' + t.chat)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: t.refresh }))
  expect(await screen.findByText(t.emptyDrafts)).toBeVisible()
  expect(screen.queryByText(t.draftsUnknown)).toBeNull()
  expect(lookup).toHaveBeenCalledTimes(2)
})

it('holds deletion while charges are unresolved and follows a lost reply through cleanup', async () => {
  const t = zh.directRegistry.control
  const { source_id, version, digest } = baselineProgram
  const pin = { source_id, version, digest }
  let view: controls.ProgramControl = {
    ...pin,
    revision: 0,
    state: 'active',
    suspended: false,
    environment_suspended: false,
    allowed: ['withdraw'],
    impact_digest: 'a'.repeat(64),
    deletion_blocks: ['unsettled', 'retention'],
    unread: false,
    latest: null,
    impact: {
      uses,
      frozen: 0,
      guaranteed: 0,
      tasks: 0,
      calls: 0,
      requests: 0,
      unsettled: 1,
      unverified: false,
    },
  }
  vi.spyOn(registry, 'programVersions').mockImplementation(async () => [
    { ...baselineProgram, state: view.state, unread: view.unread },
  ])
  const load = vi
    .spyOn(registry, 'loadSource')
    .mockResolvedValue({ ...baselineProgram, content: 'private source' })
  vi.spyOn(registry, 'getProgramEnvironmentRequest').mockResolvedValue({
    choice: null,
    supported: true,
    request: null,
  })
  vi.spyOn(controls, 'reviewProgram').mockImplementation(async () => view)
  const read = vi.spyOn(controls, 'readProgramReceipt').mockImplementation(async (_, id) => {
    if (!view.latest || view.latest.operation_id !== id) throw Error()
    return view.latest
  })
  const change = vi
    .spyOn(controls, 'controlProgram')
    .mockImplementation(async (_, action, operation_id) => {
      if (action !== 'delete') throw Error()
      const latest: controls.ProgramReceipt = {
        ...pin,
        operation_id,
        revision: 1,
        state: 'deleting',
        action,
        impact: view.impact,
        changed_at: '2026-12-20T08:00:00Z',
      }
      view = {
        ...view,
        state: 'deleting',
        revision: 1,
        latest,
        allowed: [],
        unread: true,
        impact_digest: 'c'.repeat(64),
      }
      throw Error('lost')
    })
  const click = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }))
  const pane = (
    <Program
      pin={{ id: source_id, revision: 1 }}
      grants={vi.fn()}
      records={vi.fn()}
      saved={vi.fn()}
      close={vi.fn()}
    />
  )
  const first = renderPage(pane)
  await click(zh.directRegistry.viewSource)
  await screen.findByText('private source')
  await click('管理 v1')
  await screen.findByText(t.blocks.unsettled)
  expect(screen.getByText(t.blocks.retention)).toBeVisible()
  expect(screen.queryByRole('button', { name: t.actions.delete })).toBeNull()
  view = {
    ...view,
    deletion_blocks: [],
    allowed: ['delete'],
    impact: { ...view.impact, unsettled: 0 },
    impact_digest: 'b'.repeat(64),
  }
  await click(t.refresh)
  await click(t.actions.delete)
  await screen.findByText(/工坊工作稿 0 份，中心草稿 0 份/)
  await click(t.cancel)
  expect(change).not.toHaveBeenCalled()
  await click(t.actions.delete)
  await click('确认删除 v1')
  await screen.findByText(t.cleanup)
  expect(read).toHaveBeenCalledTimes(1)
  expect(screen.queryByText('private source')).toBeNull()
  expect(screen.queryByRole('button', { name: t.actions.delete })).toBeNull()
  const op = view.latest!.operation_id
  first.unmount()
  view = { ...view, state: 'deleted', latest: { ...view.latest!, state: 'deleted' } }
  renderPage(pane)
  await click('管理 v1')
  await screen.findByText(t.removed)
  expect(screen.getByText(/date-diff\.py/)).toBeVisible()
  expect(screen.queryByText('private source')).toBeNull()
  expect(screen.getByText(op)).toBeVisible()
  expect(screen.queryByRole('button', { name: zh.directRegistry.revise })).toBeNull()
  expect(change).toHaveBeenCalledTimes(1)
  expect(load).toHaveBeenCalledTimes(1)
})

it.each(['success', 'lost', 'delayed', 'changed'])(
  '按指定版本核对影响并停用，%s 时不重发',
  async (outcome) => {
    const earlier = { ...baselineProgram }
    const newest = { ...earlier, version: 2 }
    const pin = { source_id: earlier.source_id, version: 1, digest: earlier.digest }
    const t = zh.directRegistry.control
    let view: controls.ProgramControl = {
      ...pin,
      suspended: false,
      environment_suspended: false,
      state: 'active',
      revision: 0,
      impact_digest: 'e'.repeat(64),
      unread: false,
      latest: null,
      allowed: ['disable', 'withdraw'],
      deletion_blocks: ['frozen', 'skill_editions', 'tasks', 'calls', 'unsettled', 'unverified'],
      impact: {
        uses: { ...uses, skill_editions: 2, workshop: null, sessions: 3, discovery: ['chat'] },
        frozen: 2,
        guaranteed: 0,
        calls: 1,
        tasks: 1,
        requests: 0,
        unsettled: 1,
        unverified: true,
      },
    }
    let saved: controls.ProgramReceipt | null = null
    let ready = outcome !== 'delayed'
    const check = vi.spyOn(controls, 'reviewProgram').mockImplementation(async () => view)
    vi.spyOn(registry, 'programVersions').mockImplementation(async () => [newest, earlier])
    vi.spyOn(registry, 'loadSource').mockImplementation(async (row) => ({
      ...(row.version === newest.version ? newest : earlier),
      content: 'example',
    }))
    vi.spyOn(registry, 'getProgramEnvironmentRequest').mockResolvedValue({
      choice: null,
      supported: true,
      request: null,
    })
    vi.spyOn(controls, 'readProgramReceipt').mockImplementation(async (_, id) => {
      if (!saved || !ready || saved.operation_id !== id) throw new Error('No receipt yet')
      return saved
    })
    const change = vi
      .spyOn(controls, 'controlProgram')
      .mockImplementation(async (_, action, operation_id) => {
        saved = {
          ...pin,
          action,
          operation_id,
          revision: 1,
          state: 'disabled',
          impact: view.impact,
          changed_at: '2026-12-20T10:40:00Z',
        }
        if (!ready) throw new Error('waiting')
        earlier.state = 'disabled'
        earlier.unread = true
        view = {
          ...view,
          state: 'disabled',
          revision: 1,
          latest: saved,
          unread: true,
          allowed: ['resume', 'withdraw'],
          impact_digest: 'a'.repeat(64),
        }
        if (outcome === 'lost') throw new Error('lost')
        return saved
      })
    const pane = (
      <Program
        pin={{ id: pin.source_id, revision: 2 }}
        grants={vi.fn()}
        records={vi.fn()}
        saved={vi.fn()}
        close={vi.fn()}
      />
    )
    const click = async (name: string | RegExp) =>
      fireEvent.click(await screen.findByRole('button', { name }))
    const first = renderPage(pane)
    await click(/日期差 · v1/)
    await click('管理 v1')
    await click(t.actions.disable)
    await screen.findByText(/在途或待核调用 1 次/)
    await screen.findByText(t.unverified)
    expect(screen.getByText(t.blocks.skill_editions)).toBeVisible()
    expect(screen.getByText(t.discovery.chat)).toBeVisible()
    expect(screen.getByText(t.checkWorkshop)).toBeVisible()
    expect(screen.getByText(/工坊工作稿 待核，/)).toBeVisible()
    await click(t.cancel)
    expect(change).not.toHaveBeenCalled()
    await click(t.actions.disable)
    if (outcome === 'changed') {
      view = { ...view, impact_digest: 'c'.repeat(64), impact: { ...view.impact, tasks: 4 } }
      await click(t.refresh)
      await waitFor(() => expect(screen.queryByRole('button', { name: '确认停用 v1' })).toBeNull())
      await click(t.actions.disable)
      await screen.findByText(/相关未完任务 4 项/)
      expect(change).not.toHaveBeenCalled()
      return
    }
    await click('确认停用 v1')
    if (outcome === 'delayed') {
      await screen.findByText(t.pending)
      first.unmount()
      renderPage(pane)
      await click(/日期差 · v1/)
      await click('管理 v1')
      await screen.findByText(t.pending)
      expect(screen.queryByRole('button', { name: t.actions.disable })).toBeNull()
      ready = true
      view = {
        ...view,
        state: 'disabled',
        revision: 1,
        latest: saved,
        unread: true,
        allowed: ['resume', 'withdraw'],
        impact_digest: 'a'.repeat(64),
      }
      await click(t.refresh)
    }
    await screen.findByText(/第 1 次变更后为已停用/)
    view = { ...view, impact: { ...view.impact, uses: { ...uses, registration: 'disabled' } } }
    await click(t.refresh)
    fireEvent.click(await screen.findByText(t.now))
    expect(await screen.findByText(t.registration.disabled)).toBeVisible()
    fireEvent.click(screen.getByText(/第 1 次变更 · 停用前的影响/))
    expect(screen.getByText(t.registration.active)).toBeVisible()
    expect(screen.getByText(/相关 Skill 版本 2 个/)).toBeVisible()
    await screen.findByRole('button', { name: t.actions.resume })
    expect(check).toHaveBeenCalled()
    expect(change).toHaveBeenCalledTimes(1)
    expect(change).toHaveBeenCalledWith(
      expect.objectContaining({ version: 1 }),
      'disable',
      expect.any(String),
      'csrf',
    )
    expect(newest.state).toBe('active')
  },
)

it.each([false, true])('从旧版起草须先确认后续版本，已申请删除 %s', async (removed) => {
  const row = baselineProgram
  const latest = {
    ...row,
    version: 2,
    digest: 'sha256:' + 'e'.repeat(64),
    state: removed ? ('deleting' as const) : ('active' as const),
    program_contract: {
      ...row.program_contract!,
      input_schema: {
        type: 'object',
        properties: { cutoff: { type: 'string' } },
        required: ['cutoff'],
        additionalProperties: false,
      },
    },
  }
  const pin = { source_id: row.source_id, version: 1, digest: row.digest }
  const head = { source_id: row.source_id, version: 2, digest: latest.digest, removed }
  vi.spyOn(registry, 'programVersions').mockResolvedValue([latest, row])
  vi.spyOn(registry, 'getProgramEnvironmentRequest').mockResolvedValue({
    choice: null,
    supported: true,
    request: null,
  })
  vi.spyOn(review, 'inspectProgram').mockResolvedValue(inspected)
  const read = vi
    .spyOn(registry, 'loadSource')
    .mockImplementation(async (s) =>
      s.version === 1 ? { ...row, content: 'print(1)' } : { ...latest, content: 'print(2)' },
    )
  const write = vi
    .spyOn(drafts, 'writeDraft')
    .mockImplementation(async (draft_id, revision, origin, fields, _, compared) => ({
      draft_id,
      revision: revision + 1,
      stamp: 'b'.repeat(64),
      origin,
      fields,
      compared,
      latest: head,
      updated_at: '2026-12-21T08:00:00Z',
      saved: null,
      operation_id: null,
    }))
  const close = vi
    .spyOn(drafts, 'decideDraft')
    .mockImplementation(async (draft, _, operation_id) => ({
      ...draft,
      fields: null,
      latest: null,
      operation_id,
      saved: { ...row, version: 3 },
    }))
  const saved = vi.fn()
  render(
    page(
      <Program
        pin={{ id: row.source_id, revision: 2 }}
        records={vi.fn()}
        grants={vi.fn()}
        saved={saved}
        close={vi.fn()}
      />,
    ),
  )
  const button = (name: string | RegExp) => screen.findByRole('button', { name })
  fireEvent.click(await button(/日期差 · v1/))
  if (!removed) {
    fireEvent.change(screen.getByRole('combobox', { name: /将 v1/ }), { target: { value: '2' } })
    expect(screen.getByText(/cutoff · 新增/)).toBeVisible()
    expect(read).not.toHaveBeenCalled()
    fireEvent.click(await button('查看代码差异'))
    await screen.findByText('print(2)')
    expect(read).toHaveBeenCalledTimes(2)
    fireEvent.click(await button('收起代码差异'))
  }
  expect(write).not.toHaveBeenCalled()
  fireEvent.click(await button(zh.directRegistry.viewSource))
  fireEvent.click(await button(zh.directRegistry.revise))
  await waitFor(() => expect(write).toHaveBeenCalledTimes(1), { timeout: 3000 })
  const confirm = await button(/已核对 v2，继续/)
  const register = await button('保存私有版本 v3')
  expect(register).toBeDisabled()
  expect(write.mock.calls[0][2]).toEqual(pin)
  expect(write.mock.calls[0][3].content).toBe('print(1)')
  expect(close).not.toHaveBeenCalled()
  if (removed) {
    expect(screen.getByText(/v2 已申请删除/)).toBeVisible()
    expect(read.mock.calls.every(([s]) => s.version === 1)).toBe(true)
  }
  fireEvent.click(confirm)
  await waitFor(() => expect(register).toBeEnabled())
  fireEvent.click(register)
  await waitFor(() => expect(saved).toHaveBeenCalledTimes(1))
  expect(close).toHaveBeenCalledTimes(1)
  expect(close.mock.calls[0][0]).toMatchObject({
    origin: pin,
    compared: head,
    fields: { content: 'print(1)' },
  })
})

it('回包丢失后切换版本只查原推荐操作，不自动改推新版本', async () => {
  const change = vi.spyOn(controls, 'recommendProgram').mockRejectedValue(new Error('offline'))
  const read = vi.spyOn(controls, 'readRecommendation')
  const first = renderPage(<ProgramRecommendation selected={baselineProgram} busy={false} />)
  fireEvent.click(screen.getByRole('button', { name: '推荐 v1' }))
  expect(change).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: '确认推荐 v1' }))
  await screen.findByRole('button', { name: '查回原推荐操作' })
  const operation = change.mock.calls[0][3]
  first.unmount()
  read.mockResolvedValue({
    source_id: asset_id,
    version: 1,
    digest: baselineProgram.digest,
    basis: 'b'.repeat(64),
    operation_id: operation,
    generation: 1,
    recommend: true,
    decided_at: '2026-12-21T01:00:00Z',
  })
  renderPage(<ProgramRecommendation selected={{ ...baselineProgram, version: 2 }} busy={false} />)
  expect(screen.queryByRole('button', { name: '推荐 v2' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '查回原推荐操作' }))
  await screen.findByText('第 1 次操作已推荐 v1。')
  expect(read).toHaveBeenCalledWith(asset_id, operation)
  expect(change).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('button', { name: '推荐 v2' })).toBeEnabled()
})

it.each([false, true])('保存新版本后只刷新资源列表，查回登记归属，回包丢失 %s', async (lost) => {
  const branch = { code: 'ind_0021', label: '银行', active: true, parent: null }
  vi.spyOn(registry, 'resourceVocabulary').mockResolvedValue({
    classification_revision: 7,
    industries: [branch],
    specialties: [],
  })
  const read = vi.spyOn(drafts, 'readDraft')
  const unitOperation = crypto.randomUUID()
  const c = zh.methodSkillCenter
  const row = { ...baselineProgram, name: item.name, version: 2 }
  const versions = vi.spyOn(registry, 'programVersions').mockResolvedValue([row])
  vi.spyOn(registry, 'loadSource').mockResolvedValue({ ...row, content: 'print(1)' })
  vi.spyOn(registry, 'getProgramEnvironmentRequest').mockResolvedValue({
    choice: null,
    supported: true,
    request: null,
  })
  let current = item
  let failure = 0
  const list = vi.spyOn(registry, 'searchResources').mockImplementation(async () => {
    if (failure) throw new WorkbenchError('unavailable', failure)
    return resources([current])
  })
  vi.spyOn(review, 'inspectProgram').mockResolvedValue(inspected)
  vi.spyOn(drafts, 'writeDraft').mockImplementation(async (draft_id, revision, origin, fields) => ({
    draft_id,
    revision: revision + 1,
    origin,
    latest: origin && { ...origin, removed: false },
    compared: null,
    fields,
    saved: null,
    operation_id: null,
    stamp: 'b'.repeat(64),
    updated_at: '2026-12-20T08:00:00Z',
  }))
  const save = vi
    .spyOn(drafts, 'decideDraft')
    .mockImplementation(async (draft, action, operation_id) => {
      expect(action).toBe('register')
      current = { ...item, revision: 3, version: '3' }
      const result = {
        ...draft,
        fields: null,
        latest: null,
        operation_id,
        saved: { ...row, version: 3 },
        classifications: {
          'date-diff.py': {
            operation: unitOperation,
            classification_revision: 7,
            revision: 1,
            affiliations: { ind_0021: [] },
            paths: ['银行'],
          },
        },
      }
      if (lost) {
        failure = 503
        read.mockResolvedValueOnce(result)
        throw new Error('reply lost')
      }
      return result
    })
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: /回执/ }))
  fireEvent.click(await screen.findByRole('button', { name: zh.directRegistry.viewSource }))
  fireEvent.click(await screen.findByRole('button', { name: zh.directRegistry.revise }))
  const supported = screen.getByRole('combobox', { name: zh.directRegistry.callers.title })
  expect(supported).toHaveValue('both')
  fireEvent.change(
    await within(screen.getByRole('complementary')).findByLabelText(zh.specialty.addService),
    {
      target: { value: 'ind_0021' },
    },
  )
  expect(screen.getByText(zh.directRegistry.launch.existing)).toBeVisible()
  expect(
    await screen.findByRole('button', { name: '保存私有版本 v3' }, { timeout: 2600 }),
  ).toBeDisabled()
  fireEvent.change(supported, { target: { value: 'codex' } })
  await waitFor(
    () => expect(vi.mocked(drafts.writeDraft).mock.calls.at(-1)?.[3].caller_limit).toBe('codex'),
    { timeout: 3000 },
  )
  const register = await screen.findByRole('button', { name: '保存私有版本 v3' })
  await waitFor(() => expect(register).toBeEnabled())
  fireEvent.click(register)
  const receipt = await screen.findByText(new RegExp(unitOperation))
  const [draft, , operation] = save.mock.calls[0]
  expect(receipt).toHaveTextContent(operation)
  expect(receipt).toHaveTextContent('date-diff.py · 银行')
  expect(draft.fields?.launch.classification?.service_industries).toEqual(['ind_0021'])
  if (lost) {
    expect(read).toHaveBeenCalledWith(draft.draft_id)
    expect(read).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2))
    failure = 403
    fireEvent.click(screen.getByRole('button', { name: c.refresh }))
    expect(await screen.findByText(zh.resourceSpecialties.revoked)).toBeVisible()
    expect(screen.queryByText(new RegExp(unitOperation))).toBeNull()
  } else {
    await screen.findByRole('button', { name: /回执.*v3/ })
    expect(read).not.toHaveBeenCalled()
  }
  expect(save).toHaveBeenCalledTimes(1)
  expect(draft.fields?.caller_limit).toBe('codex')
  expect(versions).toHaveBeenCalledTimes(1)
})
it('使用执行服务公布的环境支持状态，不重复维护版本判断', async () => {
  const row = baselineProgram
  vi.spyOn(registry, 'programVersions').mockResolvedValue([row])
  vi.spyOn(registry, 'loadSource').mockResolvedValue({ ...row, content: 'print(1)' })
  const check = vi
    .spyOn(registry, 'getProgramEnvironmentRequest')
    .mockResolvedValue({ choice: null, supported: true, request: null })
  const submit = vi.spyOn(registry, 'submitProgramEnvironmentRequest')
  renderPage(
    <Program
      pin={{ id: row.source_id, revision: row.version }}
      grants={vi.fn()}
      records={vi.fn()}
      saved={vi.fn()}
      close={vi.fn()}
    />,
  )
  await screen.findByRole('button', { name: /日期差 · v1/ })
  await waitFor(() => expect(check).toHaveBeenCalledWith(row))
  expect(screen.queryByRole('button', { name: zh.directRegistry.requestEnvironment })).toBeNull()
  expect(submit).not.toHaveBeenCalled()
})

it.each(['selected', 'delayed', 'revoked', 'changed'])(
  '选择已核验环境需核对原版与最新版，%s 后不自动重发',
  async (outcome) => {
    const environment = {
      runtime: 'python' as const,
      version: '3.13.0',
      dependencies: ['idna==3.11'],
    }
    const row = {
      ...baselineProgram,
      program_contract: { ...baselineProgram.program_contract!, environment },
    }
    const request: registry.ProgramEnvironmentRequest = {
      request_id: '39ecab84-4f32-4fb2-8b1d-e257ac5828e1',
      source_id: row.source_id,
      version: 1,
      digest: row.digest,
      environment,
      state: 'ready',
      revision: 5,
      public_reason: null,
      submitted_at: '2026-12-20T12:00:00Z',
      updated_at: '2026-12-20T12:04:00Z',
    }
    const choice: registry.EnvironmentChoice = {
      suspended: false,
      available: true,
      resolved: environment,
      fingerprint: '8'.repeat(64),
      latest_version: 3,
      latest_digest: 'sha256:' + 'a'.repeat(64),
      changed: ['content', 'environment'],
      selected_version: null,
    }
    const current = { request, choice, supported: false }
    const selected = { ...row, version: 4 }
    const saved = vi.fn()
    vi.spyOn(registry, 'programVersions').mockResolvedValue([row])
    vi.spyOn(registry, 'loadSource').mockResolvedValue({ ...row, content: 'print(1)' })
    const check = vi.spyOn(registry, 'getProgramEnvironmentRequest').mockResolvedValue(current)
    const select = vi.spyOn(registry, 'selectEnvironment').mockResolvedValue(selected)
    const view = (
      <Program
        pin={{ id: row.source_id, revision: 1 }}
        records={vi.fn()}
        grants={vi.fn()}
        close={vi.fn()}
        saved={saved}
      />
    )
    const page = renderPage(view)
    const button = (name: string) => screen.findByRole('button', { name })
    const t = zh.directRegistry
    await button(t.reviewEnvironment)
    fireEvent.click(await button(t.reviewEnvironment))
    await screen.findByText(/申请来自 v1，最新为 v3。两版差异涉及正文 · 环境要求/)
    fireEvent.click(await button(t.cancel))
    expect(select).not.toHaveBeenCalled()
    fireEvent.click(await button(t.reviewEnvironment))
    const confirm = '确认另存为 v4'
    if (outcome === 'revoked' || outcome === 'changed') {
      check.mockResolvedValue({
        ...current,
        choice:
          outcome === 'revoked'
            ? { ...choice, available: false }
            : { ...choice, latest_version: 4 },
      })
      fireEvent.click(await button(t.recheckEnvironment))
      if (outcome === 'revoked') await screen.findByText(t.noAccess)
      else {
        fireEvent.click(await button(t.reviewEnvironment))
        await button('确认另存为 v5')
      }
      expect(screen.queryByRole('button', { name: confirm })).toBeNull()
      expect(select).not.toHaveBeenCalled()
      return
    }
    if (outcome === 'delayed') select.mockRejectedValueOnce(new Error('reply lost'))
    fireEvent.click(await button(confirm))
    await waitFor(() =>
      expect(select).toHaveBeenCalledWith(request, choice, expect.any(String), 'csrf'),
    )
    if (outcome === 'selected') {
      await waitFor(() => expect(saved).toHaveBeenCalledWith(selected))
    } else {
      await screen.findByText(t.unknownSelection)
      page.unmount()
      renderPage(view)
      await screen.findByText(t.unknownSelection)
      expect(screen.queryByRole('button', { name: t.reviewEnvironment })).toBeNull()
      check.mockResolvedValue({
        ...current,
        choice: { ...choice, selected_version: 4, latest_version: 4 },
      })
      fireEvent.click(await button(t.recheckEnvironment))
      await screen.findByText(/已为 v4 固定此环境/)
      expect(saved).not.toHaveBeenCalled()
    }
    expect(select).toHaveBeenCalledTimes(1)
  },
)

it('uses the current question and hands its exact version to the planning draft on selection', async () => {
  const pick = vi.fn()
  const { reference, title } = methods[0]
  const query = vi.spyOn(planning, 'listPlanningMethods').mockResolvedValue({
    items: [
      {
        method_id: reference.method_id,
        latest_version: reference.version,
        digest: reference.digest,
        title,
        summary: '按原行核对',
        method_kind: 'tool',
      },
    ],
    next: null,
  })
  const facets = [
    {
      code: 'financial.reconciliation',
      name: '报表勾稽',
      group: 'financial',
      group_name: '财务核验',
      count: 1,
    },
  ]
  const response = {
    categories: facets,
    total: 1,
    next: null,
    items: [
      {
        method_id: reference.method_id,
        latest_version: reference.version,
        digest: reference.digest,
        method_kind: 'tool' as const,
        title,
        summary: '核对',
        category: 'financial.reconciliation',
        usable: true,
      },
    ],
  }
  const browse = vi.spyOn(planning, 'browsePlanningDirectory').mockResolvedValue(response)
  renderPage(<PlanningMethods forQuestion="核对原行" onPick={pick} />)
  const choose = await screen.findByRole('button', { name: zh.planningMethods.chooseVersion })
  expect(query).toHaveBeenCalledWith(0, { stage: 'composition', question: '核对原行' }, 'csrf')
  expect(pick).not.toHaveBeenCalled()
  fireEvent.click(choose)
  expect(pick).toHaveBeenCalledWith({ reference, title })
  fireEvent.change(screen.getByLabelText(zh.directoryFacets.kind), { target: { value: 'tool' } })
  await screen.findByRole('option', { name: '财务核验' })
  fireEvent.change(screen.getByLabelText(zh.directoryFacets.group), {
    target: { value: 'financial' },
  })
  await screen.findByRole('option', { name: '报表勾稽' })
  fireEvent.change(screen.getByLabelText(zh.directoryFacets.category), {
    target: { value: 'financial.reconciliation' },
  })
  expect(await screen.findByText('共 1 项')).toBeVisible()
  expect(browse).toHaveBeenLastCalledWith(
    { kind: 'tool', group: 'financial', category: 'financial.reconciliation' },
    0,
    { stage: 'composition', question: '核对原行' },
    'csrf',
  )

  let deny!: () => void
  browse.mockImplementationOnce(
    () =>
      new Promise((_, reject) => {
        deny = () => reject(new Error('access withdrawn'))
      }),
  )
  try {
    focusManager.setFocused(false)
    focusManager.setFocused(true)
    await waitFor(() => expect(deny).toBeTypeOf('function'))
    await waitFor(() => expect(screen.queryByText('共 1 项')).toBeNull())
    expect(screen.queryByRole('button', { name: zh.planningMethods.chooseVersion })).toBeNull()
    deny()
    await screen.findByRole('alert')
    expect(screen.queryByText('共 1 项')).toBeNull()
    expect(screen.queryByRole('button', { name: zh.planningMethods.chooseVersion })).toBeNull()
  } finally {
    focusManager.setFocused(undefined)
  }
})

it('拒绝详情返回的其他账号和修订', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({
        asset: null,
        services: [],
        requirements: [],
        units: {},
        operation_evidence: {},
        authorization: null,
        runtime_enabled: true,
        script_execution_enabled: false,
      }),
    ),
  )
  try {
    await expect(api.openInstallation('connection', { id: asset_id, revision: 1 })).rejects.toThrow(
      'Unexpected installation',
    )
  } finally {
    vi.unstubAllGlobals()
  }
})

it('清单请求失败时仍能单独查询使用记录', async () => {
  vi.spyOn(registry, 'searchResources').mockRejectedValue(new Error('inventory offline'))
  const usage = vi.spyOn(records, 'usagePage').mockResolvedValue({
    items: [],
    total: 0,
    groups: 0,
    visible: 0,
    matched: 0,
    as_of: '2026-12-16T11:00:00Z',
    cursor: null,
  })
  renderPage()
  await screen.findByRole('alert')
  fireEvent.click(screen.getByRole('button', { name: zh.methodSkillCenter.tabs.usage }))
  expect(await screen.findByText(zh.resourceHistory.empty)).toBeVisible()
  expect(usage).toHaveBeenCalledOnce()
})

it('按问题找到专家后将冻结的检索问题随版本带到首页', async () => {
  const { reference, title } = methods[0]
  const question = '核对当前季度与去年同期的收入'
  vi.spyOn(planning, 'listPlanningMethods').mockImplementation(async (_, basis) => ({
    items:
      basis.stage === 'directory'
        ? []
        : [
            {
              method_id: reference.method_id,
              latest_version: reference.version,
              digest: reference.digest,
              method_kind: 'expert',
              title,
              summary: '核对季度数据',
            },
          ],
    next: null,
  }))
  renderPage(<PlanningMethods />)
  fireEvent.change(screen.getByRole('textbox'), { target: { value: question } })
  fireEvent.click(screen.getByRole('button', { name: zh.planningMethods.searchExperts }))
  const link = await screen.findByRole('link', { name: zh.planningMethods.askVersion })
  const params = new URL(link.getAttribute('href')!, 'https://example.test').searchParams
  expect(JSON.parse(params.get('formal_method')!)).toEqual(reference)
  expect(
    new URLSearchParams(
      new URL(link.getAttribute('href')!, 'https://example.test').hash.slice(1),
    ).get('question'),
  ).toBe(question)
})

it('checks tools only on demand and keeps browser and desktop availability separate', async () => {
  vi.spyOn(registry, 'searchResources').mockResolvedValue(resources([]))
  const t = zh.linkInventory
  const device = 'a675f510-54cd-47c7-b3a6-c284a421a23b'
  const machine = {
    id: asset_id,
    name: 'Test device',
    command_release: { status: 'missing', link: '0.5.9', codex: '0.170.0' },
    status: 'online',
    device_id: device,
    roots: [],
  }
  const calls: string[] = []
  const inventory: string[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, options) => {
    const path = String(url)
    calls.push(path)
    if (path.endsWith('/environments'))
      return Response.json({
        environments: [
          machine,
          {
            ...machine,
            id: '22222222-2222-4222-8222-222222222222',
            name: 'Offline',
            status: 'offline',
          },
          {
            ...machine,
            id: '33333333-3333-4333-8333-333333333333',
            name: 'Changed',
            first_host: 'one',
            host: 'two',
          },
        ],
      })
    if (path.endsWith('/' + asset_id + '/ui-inventory') && options?.method === 'POST') {
      inventory.push(String(options.body))
      return Response.json({
        status: 'inspected',
        driver: 'cua-driver',
        version: '0.76.8',
        browser: true,
        desktop: false,
      })
    }
    throw new Error('unexpected request')
  })
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: zh.methodSkillCenter.kind.mcp }))
  const summary = await screen.findByText(t.title)
  expect(calls.some((u) => u.endsWith('/environments'))).toBe(false)
  fireEvent.click(summary)
  expect(await screen.findByText(t.offline)).toBeVisible()
  expect(screen.getByText(t.unpaired)).toBeVisible()
  expect(inventory).toEqual([])
  fireEvent.click(screen.getByRole('button', { name: /Test device/ }))
  expect(await screen.findByText(t.browser + ' · ' + t.found)).toBeVisible()
  expect(screen.getByText(t.desktop + ' · ' + t.incomplete)).toBeVisible()
  expect(inventory).toEqual([JSON.stringify({ device_id: device })])
})

it('专业分类回执丢失只查原号，刷新失败保留原路径，失权后撤下结果', async () => {
  const t = zh.resourceSpecialties
  const url = '/api/workbench/method-skill-center/resources/'
  const unit = {
    entry: 'sample.py',
    definition: '9'.repeat(64),
    revision: 1,
    purpose: '私有程序说明',
    suggestion: null,
    public_classification: null,
    classification: null,
  }
  let operation = ''
  let writes = 0,
    reads = 0,
    failed = false,
    revoke = false
  const branch = { code: 'ind_bank', label: '某行业', parent: null, active: true }
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    if (path === url + 'specialties' && init.method === 'GET')
      return Response.json({ classification_revision: 7, industries: [branch], specialties: [] })
    if (path === url + 'search') {
      if (failed) return new Response(null, { status: 503 })
      const byUnit = JSON.parse(String(init.body)).view === 'units'
      return Response.json(resources([{ ...item, ...(byUnit ? { unit } : {}) }]))
    }
    const target = {
      asset_id: item.id,
      kind: item.kind,
      entry: unit.entry,
      revision: 1,
      definition: unit.definition,
    }
    if (path === url + 'specialties' && init.method === 'POST') {
      writes++
      const body = JSON.parse(String(init.body))
      operation = body.operation
      expect(body).toEqual({
        operation,
        target,
        expected_revision: 0,
        classification_revision: 7,
        service_industries: ['ind_bank'],
        specialties: [],
      })
      return new Response('{', { status: 200 })
    }
    if (operation && path === url + 'specialties/' + operation && init.method === 'GET') {
      reads++
      if (revoke) return new Response(null, { status: 403 })
      failed = true
      return Response.json({
        target,
        classification: {
          operation,
          revision: 1,
          classification_revision: 7,
          affiliations: { ind_bank: [] },
          paths: ['旧路径'],
        },
      })
    }
    throw new Error(path)
  })
  const view = renderPage()
  fireEvent.click(await screen.findByRole('button', { name: t.units }))
  const edit = await screen.findByRole('button', { name: t.edit })
  await waitFor(() => expect(edit).toBeEnabled())
  fireEvent.click(edit)
  fireEvent.change(
    within(screen.getByRole('group', { name: t.edit })).getByLabelText(zh.specialty.addService),
    {
      target: { value: branch.code },
    },
  )
  fireEvent.click(screen.getByRole('button', { name: t.save }))
  await waitFor(() => expect(writes).toBe(1))
  expect(await screen.findByText(operation)).toBeVisible()
  view.unmount()
  renderPage()
  expect(await screen.findByText(operation)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: t.lookup }))
  expect(await screen.findByText(/旧路径/)).toBeVisible()
  expect(await screen.findByRole('alert')).toBeVisible()
  expect(screen.getByText(operation)).toBeVisible()
  revoke = true
  fireEvent.click(screen.getByRole('button', { name: t.lookup }))
  expect(await screen.findByText(t.revoked)).toBeVisible()
  expect(screen.queryByText(/旧路径/)).toBeNull()
  expect(screen.queryByText(operation)).toBeNull()
  expect(screen.queryByText(unit.purpose)).toBeNull()
  expect([writes, reads]).toEqual([1, 2])
})

it('手机详情中失权仍可见提示，刷新后只恢复获准的列表', async () => {
  const t = zh.methodSkillCenter
  let denied = false
  const list = vi.spyOn(registry, 'searchResources').mockImplementation(async () => {
    if (denied) throw new WorkbenchError('denied', 403)
    return resources([item])
  })
  vi.spyOn(registry, 'programVersions').mockResolvedValue([])
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: /回执/ }))
  expect(await screen.findByRole('button', { name: t.back })).toBeVisible()
  denied = true
  fireEvent.click(screen.getByRole('button', { name: t.refresh }))
  const notice = await screen.findByText(zh.resourceSpecialties.revoked)
  expect(notice.closest('.hidden')).toBeNull()
  expect(screen.queryByText(item.name)).toBeNull()
  expect(screen.queryByRole('button', { name: t.back })).toBeNull()
  denied = false
  fireEvent.click(screen.getByRole('button', { name: t.refresh }))
  expect(await screen.findByRole('button', { name: /回执/ })).toBeVisible()
  expect(screen.queryByRole('button', { name: t.back })).toBeNull()
  expect(list).toHaveBeenCalledTimes(3)
})
it('连续切换能力筛选共用当前词表，明确刷新时重新查版本', async () => {
  const t = zh.resourceSpecialties
  const branch = { code: 'ind_bank', label: '某行业', parent: null, active: true }
  const vocabulary = vi
    .spyOn(registry, 'resourceVocabulary')
    .mockResolvedValue({ classification_revision: 7, industries: [branch], specialties: [] })
  vi.spyOn(registry, 'searchResources').mockImplementation(async (q) =>
    resources([
      {
        ...item,
        ...(q.view === 'units'
          ? {
              unit: {
                entry: 'sample.py',
                definition: '9'.repeat(64),
                revision: 1,
                purpose: '说明',
                suggestion: null,
                public_classification: null,
                classification: null,
              },
            }
          : {}),
      },
    ]),
  )
  renderPage()
  expect(await screen.findByLabelText(zh.specialty.addService)).toBeVisible()
  fireEvent.click(await screen.findByRole('button', { name: t.units }))
  await waitFor(() => expect(screen.getByRole('button', { name: t.edit })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: zh.methodSkillCenter.kind.program }))
  await waitFor(() => expect(screen.getByRole('button', { name: t.edit })).toBeEnabled())
  expect(vocabulary).toHaveBeenCalledTimes(1)
  fireEvent.click(screen.getByRole('button', { name: zh.methodSkillCenter.refresh }))
  await waitFor(() => expect(vocabulary).toHaveBeenCalledTimes(2))
})

it('从旧版入口进详情展开命中版，详情只显示该版的归属', async () => {
  const t = zh.resourceSpecialties
  const branch = { code: 'ind_bank', label: '银行', active: true, parent: null }
  vi.spyOn(registry, 'resourceVocabulary').mockResolvedValue({
    classification_revision: 7,
    industries: [branch],
    specialties: [],
  })
  const unit = {
    entry: 'date-diff.py',
    definition: '9'.repeat(64),
    purpose: '计算自然日差',
    revision: 1,
    suggestion: null,
    public_classification: null,
    classification: {
      operation: asset_id,
      revision: 1,
      classification_revision: 7,
      affiliations: { ind_bank: [] },
      paths: ['银行'],
    },
  }
  const latest = { ...unit, revision: 2, definition: '8'.repeat(64), classification: null }
  vi.spyOn(registry, 'searchResources').mockImplementation(async (q) =>
    resources([{ ...item, ...(q.view === 'units' ? { unit } : {}) }]),
  )
  const load = vi.spyOn(registry, 'programVersions').mockResolvedValue([
    { ...baselineProgram, version: 2, units: { [unit.entry]: latest } },
    { ...baselineProgram, units: { [unit.entry]: unit } },
  ])
  vi.spyOn(registry, 'getProgramEnvironmentRequest').mockResolvedValue({
    choice: null,
    supported: true,
    request: null,
  })
  const write = vi.spyOn(registry, 'saveSpecialty')
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: t.units }))
  await waitFor(() => expect(screen.getByRole('button', { name: t.edit })).toBeEnabled())
  fireEvent.click(screen.getByRole('button', { name: /^回执/ }))
  const detail = within(await screen.findByRole('complementary'))
  expect(await detail.findByRole('button', { name: /日期差 · v1/ })).toHaveAttribute(
    'aria-expanded',
    'true',
  )
  expect(load).toHaveBeenCalledWith(item.id, 2)
  expect(detail.getByText(/银行/)).toBeVisible()
  fireEvent.click(detail.getByRole('button', { name: t.edit }))
  fireEvent.click(detail.getByRole('button', { name: zh.specialty.cancel }))
  fireEvent.click(detail.getByRole('button', { name: /日期差 · v2/ }))
  expect(detail.queryByText(/银行/)).toBeNull()
  expect(detail.getByText(zh.specialty.unclassified)).toBeVisible()
  expect(write).not.toHaveBeenCalled()
})

it('查回 Skill 安装原号后，列表临时失败保留归属回执，撤权后撤下', async () => {
  const result = api.skillImportResult.parse(samples.SkillImportResult)
  const t = zh.methodSkillCenter
  const read = vi.spyOn(api, 'skillImportReceipt').mockResolvedValue(result)
  const confirm = vi.spyOn(api, 'confirmSkill')
  vi.spyOn(api, 'openInstallation').mockResolvedValue(
    api.installationSchema.parse(samples.InstallationView),
  )
  let reject = 503
  const list = vi.spyOn(registry, 'searchResources').mockImplementation(async (q) => {
    if (q.asset_id === result.id) throw new WorkbenchError('unavailable', reject)
    return resources([])
  })
  vi.stubGlobal('fetch', async () => Response.json({ code: 'unavailable' }, { status: 503 }))
  const key = 'skill-import:' + asset_id + ':center'
  sessionStorage.setItem(key, result.operation_id)
  try {
    renderPage()
    fireEvent.click(await screen.findByRole('button', { name: t.add.skill }))
    fireEvent.click(await screen.findByRole('button', { name: zh.skillImport.check }))
    const receipt = await screen.findByText(/Bank \/ Loans/)
    expect(receipt).toHaveTextContent(result.operation_id)
    await waitFor(() => expect(list.mock.calls.some(([f]) => f.asset_id === result.id)).toBe(true))
    expect(receipt).toBeVisible()
    expect(read).toHaveBeenCalledOnce()
    expect(read.mock.calls[0][0]).toBe(result.operation_id)
    expect(sessionStorage.getItem(key)).toBeNull()
    reject = 403
    fireEvent.click(screen.getByRole('button', { name: t.refresh }))
    expect(await screen.findByText(zh.resourceSpecialties.revoked)).toBeVisible()
    expect(screen.queryByText(new RegExp(result.operation_id))).toBeNull()
    expect(screen.queryByText(/Bank \/ Loans/)).toBeNull()
    expect(confirm).not.toHaveBeenCalled()
  } finally {
    sessionStorage.removeItem(key)
  }
})

it('公共分类可作为个人调整起点，不展示维护回执', async () => {
  const t = zh.resourceSpecialties
  const branch = { code: 'ind_bank', label: '银行', parent: null, active: true }
  vi.spyOn(registry, 'resourceVocabulary').mockResolvedValue({
    classification_revision: 7,
    industries: [branch],
    specialties: [],
  })
  const unit = {
    entry: 'cli',
    definition: '9'.repeat(64),
    revision: 1,
    purpose: '公开接口',
    classification: null,
    suggestion: null,
    public_classification: {
      revision: 2,
      classification_revision: 7,
      affiliations: { ind_bank: [] },
      paths: ['银行'],
    },
  }
  vi.spyOn(registry, 'searchResources').mockImplementation(async (q) =>
    resources([{ ...item, ...(q.view === 'units' ? { unit } : {}) }]),
  )
  const write = vi.spyOn(registry, 'saveSpecialty')
  renderPage()
  fireEvent.click(await screen.findByRole('button', { name: t.units }))
  expect(await screen.findByText(/银行.*公共分类/)).toBeVisible()
  expect(screen.queryByRole('button', { name: t.lookup })).toBeNull()
  fireEvent.click(await screen.findByRole('button', { name: t.edit }))
  const group = screen.getByRole('group', { name: t.edit })
  expect(within(group).getByRole('button', { name: '移除服务行业 银行' })).toBeVisible()
  fireEvent.click(within(group).getByRole('button', { name: zh.specialty.cancel }))
  expect(write).not.toHaveBeenCalled()
})

it('建议标明来源，打开再取消不会确认分类或生成操作号', async () => {
  const t = zh.resourceSpecialties
  const bank = { code: 'ind_bank', label: '银行', parent: null, active: true }
  vi.spyOn(registry, 'resourceVocabulary').mockResolvedValue({
    classification_revision: 7,
    industries: [bank],
    specialties: [
      { code: 'spc_loan', label: '授信评估', industry: bank.code, active: true, parent: null },
    ],
  })
  const unit: registry.ResourceUnit = {
    entry: 'sample.py',
    definition: '5'.repeat(64),
    revision: 2,
    purpose: '银行 / 授信评估',
    classification: null,
    public_classification: null,
    suggestion: {
      source: 'purpose',
      classification_revision: 7,
      affiliations: { ind_bank: ['spc_loan'] },
      paths: ['银行 / 授信评估'],
    },
  }
  vi.spyOn(registry, 'searchResources').mockImplementation(async (q) =>
    resources([{ ...item, ...(q.view === 'units' ? { unit } : { suggested: true }) }]),
  )
  const write = vi.spyOn(registry, 'saveSpecialty')
  renderPage()
  expect(await screen.findByText('回执 · 建议')).toBeVisible()
  fireEvent.click(await screen.findByRole('button', { name: t.units }))
  expect(await screen.findByText('建议 · 依据用途')).toBeVisible()
  expect(screen.queryByRole('button', { name: t.lookup })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: t.edit }))
  const group = within(screen.getByRole('group', { name: t.edit }))
  expect(group.getByRole('button', { name: '移除专业 银行 / 授信评估' })).toBeVisible()
  fireEvent.click(group.getByRole('button', { name: zh.specialty.cancel }))
  expect(write).not.toHaveBeenCalled()
  expect(screen.queryByText(t.recorded)).toBeNull()
})
