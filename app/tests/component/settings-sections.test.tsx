import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PlatformProviders } from '@/components/platform/providers'
import { ResizeHandle } from '@/components/common/resize-handle'
import { SettingsScreen } from '@/features/settings'
import { LinkStatus } from '@/features/settings/ui/link-status'
import { Sidebar } from '@/features/shell/ui/sidebar'
import { PREFERENCES_KEY } from '@/lib/preferences-boot'
import { PANE_WIDTHS_KEY, usePaneWidths } from '@/lib/pane-widths'
import { readPreferences, DEFAULT_PREFERENCES, usePreferences } from '@/lib/preferences'
import { WorkbenchProvider } from '@/lib/workbench/context'
import zh from '@/messages/zh-CN.json'
import { previewSample } from '../preview-sample'
const bindingFixture = previewSample('empty', /\/prefs$/)

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/zh-CN/workbench/settings/preferences',
}))

const machines = {
  environments: [
    {
      id: '0f79a87c-7bf3-5956-be15-01e3988797ee',
      name: '办公室的电脑',
      command_release: { status: 'missing', link: '0.5.9', codex: '0.170.0' },
      status: 'online',
      roots: ['D:\\研究', 'D:\\笔记'],
      ceiling: { sandbox: 'workspace-write', network: false },
    },
  ],
}
let prefs: Record<string, unknown>
const puts: unknown[] = []
const localPuts: unknown[] = []
const posts: unknown[] = []

function page(children: React.ReactNode, user?: { name: string; email: string | null }) {
  usePreferences.getState().restore('alice')
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(children, {
    wrapper: ({ children }) => (
      <NextIntlClientProvider locale="zh-CN" messages={zh} timeZone="Asia/Shanghai">
        <QueryClientProvider client={client}>
          <WorkbenchProvider csrfToken="csrf-fixture" locale="zh-CN" user={user}>
            {children}
          </WorkbenchProvider>
        </QueryClientProvider>
      </NextIntlClientProvider>
    ),
  })
}

beforeEach(() => {
  prefs = { ...bindingFixture }
  puts.length = 0
  localPuts.length = 0
  posts.length = 0
  window.localStorage.clear()
  document.documentElement.className = ''
  delete document.documentElement.dataset.accent
  delete document.documentElement.dataset.sidebar
  usePaneWidths.setState({
    widths: { sidebar: null, side: null },
    sidebarCollapsed: false,
    ready: false,
    owner: 'alice',
  })
  usePreferences.setState({
    ready: false,
    owner: 'alice',
    preferences: usePreferences.getInitialState().preferences,
  })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit = {}) => {
      const path = String(input).split('?')[0]
      if (path === '/api/workbench/prefs' && init.method === 'PUT') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>
        puts.push(body)
        prefs = {
          ...prefs,
          revision: Number(prefs.revision) + 1,
          approval_policy: body.approval_policy ?? prefs.approval_policy,
        }
        return Response.json({
          preferences: prefs,
          receipt: {
            operation: body.operation,
            at: new Date().toISOString(),
            revision: prefs.revision,
            role_bindings: body.role_bindings,
            approval_policy: prefs.approval_policy,
            reviewer: null,
          },
        })
      }
      if (path === '/api/workbench/prefs') return Response.json(prefs)
      if (path === '/api/workbench/credentials' && init.method === 'POST') {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>
        posts.push(body)
        return Response.json(
          {
            id: '6f1c2b1e-3c5d-4a7e-9b8f-0d1e2f3a4b5c',
            operation: body.operation,
            action: 'create',
            revision: 1,
            connection_id: '6f1c2b1e-3c5d-4a7e-9b8f-0d1e2f3a4b5c',
            at: new Date().toISOString(),
          },
          { status: 201 },
        )
      }
      if (path === '/api/workbench/credentials')
        return Response.json({
          contract_version: 2,
          cursor: null,
          has_active: true,
          credentials: [
            {
              id: '6f1c2b1e-3c5d-4a7e-9b8f-0d1e2f3a4b5d',
              provider: 'kimi',
              connection_id: '6f1c2b1e-3c5d-4a7e-9b8f-0d1e2f3a4b5d',
              revision: 1,
              sandbox_id: null,
              connection_name: 'sample',
              model_names: ['kimi-k3'],
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
              revoked_at: null,
              hint: '9999',
              status: 'active',
              base_url: 'https://proxy.example.com/openai/v1',
            },
          ],
        })
      if (path === '/api/workbench/environments') return Response.json(machines)
      if (path === '/api/workbench/sandboxes/provisioned')
        return Response.json({
          status: 'ready',
          relay_user: 'u',
          identity_revision: 'a'.repeat(64),
        })
      if (path === '/api/workbench/agent/download')
        return Response.json({
          contract_version: 2,
          download: {
            url: 'https://download.example/agent.zip',
            version: '0.3.0',
            codex_version: '0.155.1',
            zip_sha256: 'a'.repeat(64),
            manifest_sha256: 'b'.repeat(64),
            size_bytes: 1,
          },
        })
      // 回环口（0022 乙案）：这台电脑上的代理
      if (path === 'http://127.0.0.1:47811/presence')
        return Response.json({
          agent: 'sunmoon-agent',
          version: '0.4.0',
          machine_name: '办公室的电脑',
          connected: true,
        })
      if (path === `/api/workbench/environments/${machines.environments[0].id}/local-ticket`)
        return Response.json({
          ticket: 'h.e.s',
          expires_at: Math.floor(Date.now() / 1000) + 600,
          relay_user: 'u-abc',
        })
      if (path === 'http://127.0.0.1:47811/local/v1/info')
        return Response.json({
          agent: 'sunmoon-agent',
          version: '0.4.0',
          userId: 'u-abc',
          roots: ['D:\\研究'],
        })
      if (path === 'http://127.0.0.1:47811/local/v1/settings' && init.method === 'PUT') {
        localPuts.push(JSON.parse(String(init.body)))
        return Response.json({ applied: true, restart: true })
      }
      if (path === 'http://127.0.0.1:47811/local/v1/settings')
        return Response.json({
          machineName: '办公室的电脑',
          roots: ['D:\\研究'],
          rootChoices: ['D:\\研究', 'D:\\笔记'],
          ceiling: { sandbox: 'workspace-write', network: false },
          autostart: true,
          version: '0.4.0',
        })
      return Response.json({ code: 'not_found' }, { status: 404 })
    }),
  )
})
afterEach(() => vi.unstubAllGlobals())

describe('设置分三类（0021）', () => {
  it('个人偏好：外观、主题色、侧边栏存浏览器本地并立刻套到页面上；语言是换地址前缀', async () => {
    page(<SettingsScreen section="preferences" />)
    fireEvent.click(await screen.findByLabelText('深色'))
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    fireEvent.click(screen.getByLabelText('蓝'))
    fireEvent.click(screen.getByLabelText('宽'))
    fireEvent.click(screen.getByLabelText('全部项目'))
    expect(document.documentElement.dataset.accent).toBe('blue')
    expect(document.documentElement.dataset.sidebar).toBe('wide')
    expect(JSON.parse(window.localStorage.getItem(`${PREFERENCES_KEY}:alice`) ?? '{}')).toEqual({
      appearance: 'dark',
      accent: 'blue',
      sidebar: 'wide',
      expand: 'project',
    })
    expect(screen.getByRole('link', { name: 'English' })).toHaveAttribute(
      'href',
      '/en/workbench/settings/preferences',
    )
  })

  it('侧边栏照偏好换宽度', async () => {
    window.localStorage.setItem(`${PREFERENCES_KEY}:alice`, JSON.stringify({ sidebar: 'narrow' }))
    page(<Sidebar />)
    const aside = await screen.findByRole('complementary', { name: zh.shell.brand })
    await waitFor(() => expect(aside.style.width).toBe('208px'))
  })

  it('侧边栏的分割线能拖、能用键盘调、双击复原；拖出来的宽度记住；在设置里选宽度就不再用拖的（所有者 2026-10-17）', async () => {
    // 宽屏：中间那一栏留够 360px 之后，两边才放得开
    Object.defineProperty(window, 'innerWidth', { value: 1600, configurable: true })
    page(<Sidebar />)
    const aside = await screen.findByRole('complementary', { name: zh.shell.brand })
    const handle = screen.getByRole('separator', { name: zh.panes.sidebar })
    expect(aside.style.width).toBe('240px')
    fireEvent.pointerDown(handle, { button: 0, clientX: 240, pointerId: 1 })
    expect(document.documentElement.classList.contains('resizing-panes')).toBe(true)
    fireEvent.pointerMove(handle, { clientX: 340, pointerId: 1 })
    fireEvent.pointerUp(handle, { clientX: 340, pointerId: 1 })
    expect(document.documentElement.classList.contains('resizing-panes')).toBe(false)
    await waitFor(() => expect(aside.style.width).toBe('340px'))
    expect(JSON.parse(window.localStorage.getItem(`${PANE_WIDTHS_KEY}:alice`)!).sidebar).toBe(340)
    fireEvent.keyDown(handle, { key: 'ArrowLeft' })
    await waitFor(() => expect(aside.style.width).toBe('324px'))
    fireEvent.keyDown(handle, { key: 'End' })
    await waitFor(() => expect(Number.parseInt(aside.style.width)).toBeLessThanOrEqual(480))
    fireEvent.pointerDown(handle, { button: 0, clientX: 300, pointerId: 1 })
    fireEvent.pointerMove(handle, { clientX: -500, pointerId: 1 })
    fireEvent.pointerUp(handle, { pointerId: 1 })
    await waitFor(() => expect(aside.style.width).toBe('180px'))
    fireEvent.doubleClick(handle)
    await waitFor(() => expect(aside.style.width).toBe('240px'))
    usePaneWidths.getState().set('sidebar', 400)
    usePreferences.getState().update({ sidebar: 'wide' })
    await waitFor(() => expect(aside.style.width).toBe('288px'))
  })

  it('侧边栏能折叠成一条窄栏、再展开；折叠状态记住（所有者 2026-10-17）', async () => {
    const view = page(<Sidebar />)
    fireEvent.click(await screen.findByRole('button', { name: zh.panes.collapseSidebar }))
    const strip = await screen.findByRole('complementary', { name: zh.shell.brand })
    expect(strip.dataset.state).toBe('collapsed')
    expect(screen.queryByRole('separator')).toBeNull()
    expect(
      JSON.parse(window.localStorage.getItem(`${PANE_WIDTHS_KEY}:alice`)!).sidebarCollapsed,
    ).toBe(true)
    view.unmount()
    usePaneWidths.setState({ ready: false, owner: 'alice', sidebarCollapsed: false })
    page(<Sidebar />)
    fireEvent.click(await screen.findByRole('button', { name: zh.panes.expandSidebar }))
    expect((await screen.findByRole('complementary', { name: zh.shell.brand })).dataset.state).toBe(
      'open',
    )
  })

  it('侧边栏底部写着登录的是谁；折叠后是一个头像字，悬停看全名（所有者 2026-10-17）', async () => {
    const tester = { name: '分身测试', email: 'tester@example.com' }
    const signedIn = zh.auth.signedInAs.replace('{name}', tester.name)
    const view = page(<Sidebar />, tester)
    const line = await screen.findByText(signedIn)
    expect(line.getAttribute('title')).toBe(tester.email)
    fireEvent.click(screen.getByRole('button', { name: zh.panes.collapseSidebar }))
    const avatar = await screen.findByLabelText(signedIn)
    expect(avatar.textContent).toBe('分')
    view.unmount()
  })

  it('模型设置按需展开业务角色，不提供未开通的模型或协作分工', async () => {
    page(<SettingsScreen section="cloud" />)
    const toggle = await screen.findByText('高级 · 角色与模型绑定')
    const details = toggle.closest('details')!
    expect(details.open).toBe(false)
    fireEvent.click(toggle)
    expect(within(details).getByText('按角色选择模型')).toBeVisible()
    expect(within(details).getAllByText('跟随默认 · kimi-k3')).toHaveLength(6)
    for (const name of ['交互者', '规划者', '执行者', '综合者', '协调者']) {
      expect(within(details).getByText(name)).toBeVisible()
    }
    expect(within(details).getByText('复核者')).toBeVisible()
    expect(within(details).queryByText('协作规划师')).toBeNull()
    expect(within(details).queryByText('成果综合分析师')).toBeNull()
    expect(puts).toHaveLength(0)
  })

  it('同名模型按连接选择，只提交改动的角色和连接引用', async () => {
    const options = ['个人', '项目'].map((connection_name, i) => ({
      connection_name,
      credential_id: '0f79a87c-7bf3-5956-be15-01e3988797e' + i,
      provider: 'kimi',
      model: 'kimi-k3',
      sandbox: true,
      review: false,
    }))
    prefs.model_options = options
    page(<SettingsScreen section="cloud" />)
    fireEvent.click(await screen.findByText('高级 · 角色与模型绑定'))
    const select = screen.getByRole('combobox', { name: '执行者' })
    const account = within(select).getByRole('option', {
      name: 'kimi-k3 · 项目',
    }) as HTMLOptionElement
    fireEvent.change(select, { target: { value: account.value } })
    expect(
      within(screen.getByRole('combobox', { name: '复核者' })).getAllByRole('option'),
    ).toHaveLength(1)
    fireEvent.click(within(select.closest('form')!).getByRole('button', { name: '保存' }))
    await waitFor(() => expect(puts).toHaveLength(1))
    expect(puts[0]).toEqual({
      operation: expect.any(String),
      revision: bindingFixture.revision,
      basis: bindingFixture.basis,
      role_bindings: {
        executor: {
          credential_id: options[1].credential_id,
          provider: 'kimi',
          model: 'kimi-k3',
        },
      },
    })
  })

  it('同名模型使用两个普通账号时列出冲突，保留未改角色', async () => {
    const [one, two] = ['e1', 'e2'].map((end) => ({
      provider: 'kimi',
      model: 'kimi-k3',
      connection_name: '个人',
      credential_id: '0f79a87c-7bf3-5956-be15-01e3988797' + end,
      sandbox: true,
      review: false,
    }))
    prefs.model_options = [one, two]
    prefs.role_models = (prefs.role_models as { ai_role: string }[]).map((row) =>
      row.ai_role === 'executor'
        ? { ...row, credential_id: one.credential_id, connection_name: one.connection_name }
        : row,
    )
    page(<SettingsScreen section="cloud" />)
    fireEvent.click(await screen.findByText('高级 · 角色与模型绑定'))
    const planner = screen.getByRole('combobox', { name: '规划者' })
    const option = within(planner).getByRole('option', { name: /797e2$/ }) as HTMLOptionElement
    fireEvent.change(planner, { target: { value: option.value } })
    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent('执行者')
    expect(alert).toHaveTextContent('规划者')
    const save = within(planner.closest('form')!).getByRole('button', { name: '保存' })
    expect(save).toBeDisabled()
    expect(puts).toHaveLength(0)
    fireEvent.change(planner, { target: { value: '' } })
    expect(save).toBeEnabled()
  })

  it('云端与模型：key 可带接入地址；MCP 开关写回偏好', async () => {
    page(<SettingsScreen section="cloud" />)
    expect(await screen.findByText(/proxy\.example\.com\/openai\/v1/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('连接名称'), { target: { value: 'test' } })
    fireEvent.change(screen.getByLabelText(/API key/), {
      target: { value: 'sk-test-1234567890abcd' },
    })
    fireEvent.change(screen.getByLabelText(/接入地址/), {
      target: { value: 'https://gateway.example.com/v1' },
    })
    fireEvent.click(screen.getByRole('button', { name: '提交 key' }))
    await waitFor(() => expect(posts).toHaveLength(1))
    expect(screen.getByLabelText(/API key/)).toHaveValue('')
    expect(await screen.findByText(/已添加连接/)).toBeInTheDocument()
    expect(posts[0]).toMatchObject({ provider: 'kimi', base_url: 'https://gateway.example.com/v1' })
    // 平台的数不给用户的沙箱（数据拓扑、待办账 111）：没有「公共数据」开关了
    expect(screen.queryByRole('switch', { name: '公共数据' })).toBeNull()
    expect(screen.queryByText('MCP 连接')).toBeNull()
  })

  it('我的电脑：代理那头的设置直接改——勾目录、开联网，保存送到那台电脑（经回环口）', async () => {
    page(<SettingsScreen section="computer" />)
    const local = (await screen.findByRole('heading', { name: '这台电脑上的设置' })).closest(
      'section',
    )!
    expect(await screen.findByText(/还没有收到完整的版本信息/)).toBeVisible()
    expect(screen.getByText('Link 0.5.9 · Codex 0.170.0')).toBeVisible()
    // 候选目录两个，勾着一个
    const research = await within(local).findByLabelText('D:\\研究')
    const notes = within(local).getByLabelText('D:\\笔记')
    expect(research).toBeChecked()
    expect(notes).not.toBeChecked()
    fireEvent.click(notes)
    fireEvent.click(within(local).getByLabelText('联网'))
    fireEvent.click(within(local).getByRole('button', { name: '保存到电脑' }))
    await waitFor(() => expect(localPuts).toHaveLength(1))
    // 只送改了的项
    expect(localPuts[0]).toEqual({
      roots: ['D:\\研究', 'D:\\笔记'],
      ceiling: { sandbox: 'workspace-write', network: true },
    })
    expect(await within(local).findByRole('status')).toHaveTextContent('已保存')
    // 文件与设置都没经工作台：工作台只被要了一张票
    const cloudPuts = puts.length
    expect(cloudPuts).toBe(0)
  })
})

it('restores defaults from null and follows subsequent system changes until fixed', () => {
  localStorage.setItem(`${PREFERENCES_KEY}:alice`, 'null')
  expect(readPreferences('alice')).toEqual(DEFAULT_PREFERENCES)
  const media = Object.assign(new EventTarget(), { matches: false })
  vi.stubGlobal('matchMedia', () => media)
  const view = render(
    <PlatformProviders>
      <div />
    </PlatformProviders>,
  )
  act(() => {
    media.matches = true
    media.dispatchEvent(new Event('change'))
  })
  expect(document.documentElement).toHaveClass('dark')
  act(() => usePreferences.getState().update({ appearance: 'light' }))
  act(() => media.dispatchEvent(new Event('change')))
  expect(document.documentElement).not.toHaveClass('dark')
  view.unmount()
})
it('restores text selection when a dragging handle is removed', () => {
  const view = render(
    <ResizeHandle
      label="宽度"
      edge="right"
      min={10}
      max={200}
      width={100}
      onResize={() => {}}
      onReset={() => {}}
    />,
  )
  fireEvent.pointerDown(screen.getByRole('separator'), { button: 0, pointerId: 1, clientX: 100 })
  expect(document.documentElement).toHaveClass('resizing-panes')
  view.unmount()
  expect(document.documentElement).not.toHaveClass('resizing-panes')
})

it('keeps sandbox status unknown while reading and when the request fails', async () => {
  let finish!: (response: Response) => void
  const pending = new Promise<Response>((resolve) => {
    finish = resolve
  })
  const original = globalThis.fetch
  const fetcher = vi.fn((url: RequestInfo | URL, init?: RequestInit) =>
    String(url).includes('/sandboxes/provisioned') ? pending : original(url, init),
  )
  vi.stubGlobal('fetch', fetcher)
  page(<LinkStatus />)
  await waitFor(() =>
    expect(fetcher.mock.calls.some(([url]) => String(url).includes('/sandboxes/provisioned'))).toBe(
      true,
    ),
  )
  const status = zh.settings.computer.status
  expect(screen.getByText(status.unknown)).toBeVisible()
  await act(async () => {
    finish(new Response('{}', { status: 503 }))
    await pending
  })
  expect(screen.getByText(status.unknown)).toBeVisible()
  expect(screen.queryByText(status.notReady)).toBeNull()
})

it('isolates shared-device preferences across login, logout and account change', () => {
  localStorage.setItem(PREFERENCES_KEY, JSON.stringify({ appearance: 'dark', accent: 'orange' }))
  localStorage.setItem(PANE_WIDTHS_KEY, JSON.stringify({ sidebar: 400, sidebarCollapsed: true }))
  const { restore, update } = usePreferences.getState()
  restore('alice')
  expect(usePreferences.getState().preferences).toEqual(DEFAULT_PREFERENCES)
  expect(usePaneWidths.getState().widths.sidebar).toBeNull()
  update({ accent: 'green', appearance: 'dark', expand: 'project' })
  usePaneWidths.getState().set('sidebar', 320)
  usePaneWidths.getState().collapseSidebar(true)
  restore('bob')
  expect(usePreferences.getState().preferences).toEqual(DEFAULT_PREFERENCES)
  expect(usePaneWidths.getState().sidebarCollapsed).toBe(false)
  expect(usePaneWidths.getState().widths.sidebar).toBeNull()
  update({ accent: 'blue' })
  restore(null)
  expect(document.documentElement.dataset.accent).toBe('ink')
  restore('alice')
  expect(document.documentElement.dataset.accent).toBe('green')
  expect(document.documentElement).toHaveClass('dark')
  expect(usePaneWidths.getState().widths.sidebar).toBe(320)
  expect(usePaneWidths.getState().sidebarCollapsed).toBe(true)
  restore('bob')
  expect(document.documentElement.dataset.accent).toBe('blue')
})

it('previews a legacy device appearance only by request without copying its layout', async () => {
  const previous = JSON.stringify({
    appearance: 'dark',
    accent: 'orange',
    sidebar: 'wide',
    expand: 'project',
  })
  localStorage.setItem(PREFERENCES_KEY, previous)
  page(<SettingsScreen section="preferences" />)
  fireEvent.click(await screen.findByText('预览此设备的旧外观'))
  expect(screen.getByRole('status')).toHaveTextContent('深色')
  expect(localStorage.getItem(`${PREFERENCES_KEY}:alice`)).toBeNull()
  expect(document.documentElement.dataset.accent).toBe('ink')
  fireEvent.click(screen.getByText('在本机采用'))
  expect(readPreferences('alice')).toEqual({
    ...DEFAULT_PREFERENCES,
    appearance: 'dark',
    accent: 'orange',
  })
  expect(readPreferences('bob')).toEqual(DEFAULT_PREFERENCES)
  expect(localStorage.getItem(PREFERENCES_KEY)).toBe(previous)
  expect(puts).toHaveLength(0)
  expect(posts).toHaveLength(0)
})
