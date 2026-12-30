import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ProjectDirectoryDialog } from '@/features/projects/ui/project-directory-dialog'
import { WorkbenchProvider } from '@/lib/workbench/context'
import { forgetTicket } from '@/lib/workbench/local-agent'
import messages from '@/messages/zh-CN.json'

const t = messages.projects.create
const ENV = '33333333-3333-4333-8333-333333333333'
const PROJECT = '44444444-4444-4444-8444-444444444444'
const ROOT = 'C:\\Users\\zymun\\Desktop'
const LOCAL = 'http://127.0.0.1:47811'

type Call = {
  url: string
  method: string
  body: Record<string, unknown> | null
  auth: string | null
}
let calls: Call[] = []
let capabilities: string[]
let agentHere: boolean
let clone: (body: Record<string, unknown>) => { status: number; body: unknown }
let serviceCapabilities: string[]

beforeEach(() => {
  sessionStorage.clear()
  calls = []
  capabilities = ['local-fs-v1', 'local-project-v2']
  agentHere = true
  clone = (body) => ({ status: 200, body: { path: body.path, branch: 'main' } })
  serviceCapabilities = ['service-v1', 'service-projects-v2']
  forgetTicket(ENV)
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit = {}) => {
      const url = new URL(String(input), 'http://testserver')
      const where = url.origin + url.pathname
      const body = typeof init.body === 'string' ? JSON.parse(init.body) : null
      const headers = (init.headers ?? {}) as Record<string, string>
      calls.push({
        url: where,
        method: init.method ?? 'GET',
        body,
        auth: headers.Authorization ?? null,
      })
      const json = (status: number, value: unknown) => Response.json(value, { status })
      if (where.startsWith('http://127.0.0.1:') && !agentHere) throw new TypeError('refused')
      if (where === 'http://testserver/api/auth/web/me') return json(200, { authenticated: true })
      if (where === 'http://testserver/api/workbench/environments')
        return json(200, {
          environments: [
            {
              id: ENV,
              device_id: 'test-device',
              name: 'zymun',
              command_release: { status: 'missing', link: '0.5.9', codex: '0.170.0' },
              status: 'online',
              roots: [ROOT],
            },
          ],
        })
      if (where.endsWith('/projects/check')) return json(200, body)
      const receipt = (operation: string) => ({
        project_id: body.project_id,
        device_id: body.device_id,
        request_id: body.request_id,
        operation,
        path: body.path,
      })
      if (where.endsWith('/projects/receipt'))
        return json(200, { ...receipt(body.operation), created: true, branch: 'main' })
      if (where === `${LOCAL}/presence`)
        return json(200, {
          agent: 'sunmoon-agent',
          version: '0.4.1',
          machine_name: 'zymun',
          connected: true,
        })
      if (where === `http://testserver/api/workbench/environments/${ENV}/local-ticket`)
        return json(200, {
          ticket: 'h.e.s',
          expires_at: Math.floor(Date.now() / 1000) + 600,
          relay_user: 'u-abc',
        })
      if (where === `${LOCAL}/local/v1/info`)
        return json(200, { userId: 'u-abc', roots: [ROOT], capabilities })
      if (where === `${LOCAL}/local/v1/projects/folder`)
        return json(200, { ...receipt('folder'), created: true })
      if (where === `${LOCAL}/local/v1/projects/clone`) {
        const answer = clone(body)
        return json(
          answer.status,
          answer.status === 200 ? { ...receipt('clone'), ...(answer.body as object) } : answer.body,
        )
      }
      // 远程登录 link 的电脑（账 165）：经工作台转发给那台电脑上的本地 link
      if (where === `http://testserver/api/workbench/environments/${ENV}/service`)
        return json(200, { roots: [ROOT], capabilities: serviceCapabilities })
      if (where === `http://testserver/api/workbench/environments/${ENV}/remote/projects/folder`)
        return json(200, { ...receipt('folder'), created: true })
      if (where === `http://testserver/api/workbench/environments/${ENV}/remote/projects/clone`) {
        const answer = clone(body)
        return json(
          answer.status,
          answer.status === 200 ? { ...receipt('clone'), ...(answer.body as object) } : answer.body,
        )
      }
      if (where === `http://testserver/api/workbench/projects/${PROJECT}/directory`)
        return json(200, { id: PROJECT, title: '原项目', archived: false })
      return json(404, { code: 'not_found' })
    }),
  )
})
afterEach(() => vi.unstubAllGlobals())

function dialog(onCreated = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <NextIntlClientProvider locale="zh-CN" messages={messages}>
      <QueryClientProvider client={client}>
        <WorkbenchProvider
          csrfToken="csrf"
          locale="zh-CN"
          user={{ actorId: 'test-actor', name: 'Test', email: null }}
        >
          <ProjectDirectoryDialog project={PROJECT} onOpenChange={() => {}} onBound={onCreated} />
        </WorkbenchProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  )
  return onCreated
}
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
const posts = () => calls.filter((each) => each.method === 'POST' || each.method === 'PUT')

const expectedScope = {
  device_id: 'test-device',
  project_id: PROJECT,
  request_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
}

describe('在已有项目内单独准备目录', () => {
  it('新建文件夹：代理建好 Windows 路径的文件夹，工作台才登记', async () => {
    const onCreated = dialog()
    fireEvent.click(await screen.findByRole('button', { name: t.modeFolder }))
    fireEvent.change(await screen.findByLabelText(t.path), { target: { value: '财务预测' } })
    const submit = screen.getByRole('button', { name: t.submit })
    await waitFor(() => expect(submit).toBeEnabled())
    fireEvent.click(submit)
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(PROJECT))
    expect(posts().map((each) => [each.url, each.body])).toEqual([
      [
        `http://testserver/api/workbench/environments/${ENV}/projects/check`,
        { ...expectedScope, operation: 'folder', path: `${ROOT}\\财务预测` },
      ],
      [`${LOCAL}/local/v1/projects/folder`, { ...expectedScope, path: `${ROOT}\\财务预测` }],
      [
        `http://testserver/api/workbench/projects/${PROJECT}/directory`,
        { environment_id: ENV, workspace_root: ROOT, path: '财务预测' },
      ],
    ])
  })

  it('拉取仓库：子目录默认用仓库名；要登录时弹令牌框，令牌只发给本机代理', async () => {
    let tries = 0
    clone = (body) =>
      ++tries === 1
        ? { status: 401, body: { code: 'auth_required', message: 'auth_required' } }
        : { status: 200, body: { path: body.path, branch: 'main' } }
    const onCreated = dialog()
    fireEvent.click(await screen.findByRole('button', { name: t.modeClone }))
    type(t.repo, 'https://example.com/team/report.git')
    expect(screen.getByText(`${ROOT}\\report`)).toBeInTheDocument()
    const submit = screen.getByRole('button', { name: t.submitClone })
    await waitFor(() => expect(submit).toBeEnabled())
    fireEvent.click(submit)
    expect(await screen.findByText(t.auth.title)).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(t.problem.auth_required)
    const retry = screen.getByRole('button', { name: t.auth.retry })
    expect(retry).toBeDisabled()
    type(t.auth.token, 'tok-secret')
    fireEvent.click(screen.getByLabelText(t.auth.remember))
    fireEvent.click(retry)
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(PROJECT))
    const clones = posts().filter((each) => each.url.endsWith('/projects/clone'))
    expect(clones[0].body?.request_id).not.toBe(clones[1].body?.request_id)
    expect(clones.map((each) => each.body)).toEqual([
      { ...expectedScope, url: 'https://example.com/team/report.git', path: `${ROOT}\\report` },
      {
        ...expectedScope,
        url: 'https://example.com/team/report.git',
        path: `${ROOT}\\report`,
        auth: { token: 'tok-secret', remember: true },
      },
    ])
    // 令牌没去工作台
    for (const each of calls.filter((each) => each.url.startsWith('http://testserver')))
      expect(JSON.stringify(each.body ?? {})).not.toContain('tok-secret')
    expect(posts().at(-1)?.body).toEqual({
      environment_id: ENV,
      workspace_root: ROOT,
      path: 'report',
    })
  })

  it('拉取失败说出原因，不登记', async () => {
    clone = () => ({ status: 409, body: { code: 'target_not_empty', message: 'target_not_empty' } })
    dialog()
    fireEvent.click(await screen.findByRole('button', { name: t.modeClone }))
    type(t.repo, 'git@example.com:team/report.git')
    const submit = screen.getByRole('button', { name: t.submitClone })
    await waitFor(() => expect(submit).toBeEnabled())
    fireEvent.click(submit)
    expect(await screen.findByText(t.problem.target_not_empty)).toBeInTheDocument()
    expect(screen.queryByText(t.auth.title)).toBeNull()
    expect(calls.some((each) => each.url.endsWith('/directory'))).toBe(false)
  })

  it('这台电脑上没有本地 link：是远程登录 link 的电脑，项目经工作台转发建在那台电脑上', async () => {
    agentHere = false
    const onCreated = dialog()
    fireEvent.click(await screen.findByRole('button', { name: t.modeFolder }))
    expect(await screen.findByText(t.agent.remote)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText(t.path), { target: { value: '财务预测' } })
    const submit = screen.getByRole('button', { name: t.submit })
    await waitFor(() => expect(submit).toBeEnabled())
    fireEvent.click(submit)
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(PROJECT))
    expect(posts().map((each) => each.url)).toEqual([
      `http://testserver/api/workbench/environments/${ENV}/remote/projects/folder`,
      `http://testserver/api/workbench/projects/${PROJECT}/directory`,
    ])
  })

  it('远程拉私有仓库：先用那台电脑 git 现有的登录；要令牌时提醒令牌经云端转发', async () => {
    agentHere = false
    let tries = 0
    clone = (body) =>
      ++tries === 1
        ? { status: 401, body: { code: 'auth_required', message: 'auth_required' } }
        : { status: 200, body: { path: body.path, branch: 'main' } }
    const onCreated = dialog()
    fireEvent.click(await screen.findByRole('button', { name: t.modeClone }))
    type(t.repo, 'https://example.com/team/report.git')
    const submit = screen.getByRole('button', { name: t.submitClone })
    await waitFor(() => expect(submit).toBeEnabled())
    fireEvent.click(submit)
    expect(await screen.findByText(t.auth.remoteLead)).toBeInTheDocument()
    expect(screen.queryByText(t.auth.lead)).toBeNull()
    // 远程：令牌只用这一次、不落盘，不问记不记住（Fable 评审 P1-4）
    expect(screen.queryByLabelText(t.auth.remember)).toBeNull()
    type(t.auth.token, 'tok-secret')
    fireEvent.click(screen.getByRole('button', { name: t.auth.retry }))
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith(PROJECT))
    const clones = posts().filter((each) => each.url.endsWith('/remote/projects/clone'))
    expect(clones[0].body?.request_id).not.toBe(clones[1].body?.request_id)
    expect(clones.map((each) => each.body)).toEqual([
      { ...expectedScope, url: 'https://example.com/team/report.git', path: `${ROOT}\\report` },
      {
        ...expectedScope,
        url: 'https://example.com/team/report.git',
        path: `${ROOT}\\report`,
        auth: { token: 'tok-secret' },
      },
    ])
  })

  it('远程而那台电脑上的本地 link 是旧版：未支持回执不能建', async () => {
    agentHere = false
    serviceCapabilities = ['service-v1', 'service-projects-v1']
    dialog()
    fireEvent.click(await screen.findByRole('button', { name: t.modeFolder }))
    expect(await screen.findByText(t.agent.remoteOutdated)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: t.submit })).toBeDisabled()
    expect(posts()).toEqual([])
  })

  it('代理只有旧版目录操作：请更新代理', async () => {
    capabilities = ['local-fs-v1', 'local-project-v1']
    dialog()
    fireEvent.click(await screen.findByRole('button', { name: t.modeFolder }))
    expect(await screen.findByText(t.agent.outdated)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: t.submit })).toBeDisabled()
  })
})

it('点击取消后迟到的目录回执不登记项目、不再跳转', async () => {
  const original = globalThis.fetch
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const entered = vi.fn()
  vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>) => {
    if (String(args[0]).endsWith('/local/v1/projects/folder')) {
      entered()
      await gate
    }
    return original(...args)
  })
  const navigate = dialog()
  fireEvent.click(await screen.findByRole('button', { name: t.modeFolder }))
  const submit = await screen.findByRole('button', { name: t.submit })
  await waitFor(() => expect(submit).toBeEnabled())
  fireEvent.click(submit)
  await waitFor(() => expect(entered).toHaveBeenCalledOnce())
  fireEvent.click(screen.getByRole('button', { name: t.cancel }))
  release()
  await waitFor(() => expect(submit).toBeEnabled())
  expect(navigate).not.toHaveBeenCalled()
  expect(posts().map((r) => r.url)).not.toContain(
    `http://testserver/api/workbench/projects/${PROJECT}/directory`,
  )
})

it('clears credentials when entering another repository', async () => {
  clone = () => ({ status: 401, body: { code: 'auth_required', message: 'auth_required' } })
  dialog()
  fireEvent.click(await screen.findByRole('button', { name: t.modeClone }))
  type(t.repo, 'https://example.test/team/a.git')
  const submit = screen.getByRole('button', { name: t.submitClone })
  await waitFor(() => expect(submit).toBeEnabled())
  fireEvent.click(submit)
  await screen.findByText(t.auth.title)
  type(t.auth.token, 'fixture')
  fireEvent.click(screen.getByLabelText(t.auth.remember))
  type(t.repo, 'https://example.test/other/b.git')
  fireEvent.click(submit)
  await screen.findByText(t.auth.title)
  expect(screen.getByLabelText(t.auth.token)).toHaveValue('')
  expect(screen.getByLabelText(t.auth.remember)).not.toBeChecked()
})

it('目录已建但登记回包丢失，下一次只核对目录', async () => {
  const original = fetch
  let attempts = 0
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    if (input.endsWith('/directory') && ++attempts === 1) throw new TypeError('reply lost')
    return original(input, init)
  })
  const done = dialog()
  fireEvent.click(await screen.findByRole('button', { name: t.modeFolder }))
  type(t.path, 'new')
  const submit = screen.getByRole('button', { name: t.submit })
  await waitFor(() => expect(submit).toBeEnabled())
  fireEvent.click(submit)
  await screen.findByRole('alert')
  fireEvent.click(await screen.findByRole('button', { name: t.bind }))
  await waitFor(() => expect(done).toHaveBeenCalledWith(PROJECT))
  expect(posts().filter((call) => call.url.endsWith('/folder'))).toHaveLength(1)
  expect(attempts).toBe(2)
})

it.each([true, false])('创建回包失联后重开只查原请求，核对后才绑定 (本机 %s)', async (local) => {
  agentHere = local
  const before = fetch
  let lost = 0,
    lookups = 0
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const r = await before(input, init)
    if (input.endsWith('/projects/folder')) {
      lost++
      throw new TypeError('connection lost')
    }
    if (input.endsWith('/projects/receipt') && !lookups++) {
      return Response.json({ ...(await r.json()), device_id: 'wrong' })
    }
    return r
  })
  dialog()
  fireEvent.click(await screen.findByRole('button', { name: t.modeFolder }))
  type(t.path, 'review')
  const create = screen.getByRole('button', { name: t.submit })
  await waitFor(() => expect(create).toBeEnabled())
  fireEvent.click(create)
  await screen.findByText(t.problem.unknownResult)
  expect(lost).toBe(1)
  cleanup()
  const done = dialog()
  const lookup = await screen.findByRole('button', { name: t.lookupReceipt })
  await waitFor(() => expect(lookup).toBeEnabled())
  fireEvent.click(lookup)
  await screen.findByText(t.problem.unknownResult)
  expect(screen.queryByRole('button', { name: t.bind })).toBeNull()
  await waitFor(() => expect(lookup).toBeEnabled())
  fireEvent.click(lookup)
  const bind = await screen.findByRole('button', { name: t.bind })
  expect(done).not.toHaveBeenCalled()
  expect(screen.getByLabelText(t.path)).toHaveValue('review')
  expect(posts().filter((c) => c.url.endsWith('/directory'))).toHaveLength(0)
  const original = posts().find((c) => c.url.endsWith('/projects/folder'))!.body
  const receipts = posts().filter((c) => c.url.endsWith('/projects/receipt'))
  expect(receipts).toHaveLength(2)
  for (const call of receipts) expect(call.body).toEqual({ ...original, operation: 'folder' })
  fireEvent.click(bind)
  await waitFor(() => expect(done).toHaveBeenCalledWith(PROJECT))
  expect(lost).toBe(1)
})

it('拉取结果不明时只保存目录和请求身份，查询不重送地址或凭据', async () => {
  const before = fetch
  let attempts = 0
  clone = () => ({ status: 401, body: { code: 'auth_required' } })
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const response = await before(input, init)
    if (input.endsWith('/projects/clone') && ++attempts === 2) throw new TypeError('lost')
    return response
  })
  dialog()
  fireEvent.click(await screen.findByRole('button', { name: t.modeClone }))
  type(t.repo, 'https://example.test/private/synthetic.git')
  const submit = screen.getByRole('button', { name: t.submitClone })
  await waitFor(() => expect(submit).toBeEnabled())
  fireEvent.click(submit)
  await screen.findByText(t.auth.title)
  type(t.auth.token, 'secret-for-tests')
  fireEvent.click(screen.getByRole('button', { name: t.auth.retry }))
  await screen.findByText(t.problem.unknownResult)
  expect(JSON.stringify(sessionStorage)).not.toMatch(/secret-for-tests|example.test|private/)
  fireEvent.click(screen.getByRole('button', { name: t.lookupReceipt }))
  await screen.findByRole('button', { name: t.bind })
  const receipt = posts().find((c) => c.url.endsWith('/projects/receipt'))!
  expect(receipt.body).toMatchObject({
    operation: 'clone',
    request_id: posts().filter((c) => c.url.endsWith('/projects/clone'))[1].body!.request_id,
  })
  expect(JSON.stringify(receipt.body)).not.toMatch(/secret-for-tests|example.test|private/)
  expect(attempts).toBe(2)
})

it('换浏览器后仅按项目、设备、动作和目录查原回执，不用再提供仓库或凭据', async () => {
  agentHere = false
  const oldId = '77777777-7777-4777-8777-777777777777'
  const real = fetch
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const response = await real(input, init)
    if (input.endsWith('/projects/receipt'))
      return Response.json({ ...(await response.json()), request_id: oldId })
    return response
  })
  const done = dialog()
  fireEvent.click(await screen.findByRole('button', { name: t.modeClone }))
  type(t.path, 'review')
  const lookup = screen.getByRole('button', { name: t.discoverReceipt })
  await waitFor(() => expect(lookup).toBeEnabled())
  expect(screen.getByRole('button', { name: t.submitClone })).toBeDisabled()
  fireEvent.click(lookup)
  await screen.findByText(new RegExp(oldId))
  expect(done).not.toHaveBeenCalled()
  expect(posts().map((c) => c.body)).toEqual([
    { device_id: 'test-device', project_id: PROJECT, operation: 'clone', path: ROOT + '\\review' },
  ])
  expect(screen.getByRole('button', { name: t.bind })).toBeEnabled()
})

it('没有可核对的设备编号时不能向 Link 派发目录操作', async () => {
  const real = fetch
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const response = await real(input, init)
    if (input.endsWith('/environments')) {
      const state = await response.json()
      state.environments[0].device_id = null
      return Response.json(state)
    }
    return response
  })
  dialog()
  fireEvent.click(await screen.findByRole('button', { name: t.modeFolder }))
  await screen.findByText(t.problem.machine_not_connected)
  expect(screen.getByRole('button', { name: t.submit })).toBeDisabled()
  expect(posts()).toHaveLength(0)
})

it.each(['offline', 'unidentified'])(
  '绑定已有目录前核实原电脑，刷新仅查状态并保留输入 (%s)',
  async (reason) => {
    let restored = false
    const real = fetch
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      const response = await real(input, init)
      if (input.endsWith('/environments') && !restored) {
        const state = await response.json()
        if (reason === 'offline') state.environments[0].status = 'offline'
        else state.environments[0].device_id = null
        return Response.json(state)
      }
      return response
    })
    const done = dialog()
    const bind = await screen.findByRole('button', { name: t.bind })
    await screen.findByText(t.problem.machine_not_connected)
    type(t.path, 'original')
    expect(bind).toBeDisabled()
    restored = true
    fireEvent.click(screen.getByRole('button', { name: t.retryMachines }))
    await waitFor(() => expect(bind).toBeEnabled())
    expect(screen.getByDisplayValue('original')).toBeInTheDocument()
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([])
    expect(done).not.toHaveBeenCalled()
  },
)
