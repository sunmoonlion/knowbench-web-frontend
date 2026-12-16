import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ProjectListScreen, ProjectScreen } from '@/features/projects'
import { WorkbenchProvider } from '@/lib/workbench/context'
import messages from '@/messages/zh-CN.json'

const push = vi.fn()
const replace = vi.fn()
let projectParams = ''
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace }),
  useSearchParams: () => new URLSearchParams(projectParams),
  usePathname: () => '/zh-CN/workbench/projects',
}))

const fixtures = join(process.cwd(), 'preview/fixtures')
let scenario = 'full'
let unidentified = false
let withdrawn = false
function manifestOf(name: string) {
  return JSON.parse(readFileSync(join(fixtures, name, 'manifest.json'), 'utf8')) as {
    pages: { title: string; path: string }[]
    responses: { method: string; path: string; query: string; file: string }[]
  }
}
function sample(path: string, query: string): unknown {
  const found = manifestOf(scenario).responses.find(
    (each) => each.method === 'GET' && each.path === path && each.query === query,
  )
  return found ? JSON.parse(readFileSync(join(fixtures, scenario, found.file), 'utf8')) : null
}

type Call = { method: string; path: string; body: Record<string, unknown> }
let calls: Call[] = []

beforeEach(() => {
  calls = []
  scenario = 'full'
  unidentified = false
  withdrawn = false
  push.mockReset()
  replace.mockReset()
  projectParams = ''
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit = {}) => {
      const [path, query = ''] = String(input).split('?')
      const method = init.method ?? 'GET'
      const json = (value: unknown) =>
        new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } })
      // 这台电脑上的代理（0024：新建项目先请它建好文件夹）
      if (path === 'http://127.0.0.1:47811/presence')
        return json({
          agent: 'sunmoon-agent',
          version: '0.4.1',
          machine_name: 'demo',
          connected: true,
        })
      if (/^\/api\/workbench\/environments\/[^/]+\/local-ticket$/.test(path))
        return json({
          ticket: 'h.e.s',
          expires_at: Math.floor(Date.now() / 1000) + 600,
          relay_user: 'u-demo',
        })
      if (path === 'http://127.0.0.1:47811/local/v1/info')
        return json({
          userId: 'u-demo',
          roots: ['/home/demo/research'],
          capabilities: ['local-fs-v1', 'local-project-v1'],
        })
      if (path === 'http://127.0.0.1:47811/local/v1/projects/folder') {
        const body = JSON.parse(String(init.body))
        calls.push({ method, path, body })
        return json({ path: body.path, created: true })
      }
      if (method !== 'GET') {
        calls.push({ method, path, body: JSON.parse(String(init.body ?? '{}')) })
        return new Response(
          JSON.stringify({
            id: '33333333-3333-4333-8333-333333333333',
            title: '新项目',
            archived: false,
          }),
          {
            status: 201,
            headers: { 'Content-Type': 'application/json' },
          },
        )
      }
      const body = sample(path, query)
      if (withdrawn && path === '/api/workbench/environments') {
        const { environments } = body as { environments: { roots: string[] }[] }
        environments[0].roots = environments[0].roots.map((root) => root + '-other')
      }
      if (unidentified && path === '/api/workbench/environments') {
        const { environments } = body as { environments: { device_id: string | null }[] }
        environments[0].device_id = null
      }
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
        <WorkbenchProvider csrfToken="csrf-for-test" locale="zh-CN">
          {children}
        </WorkbenchProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  )
}

describe('项目列表', () => {
  it('按工作区分组；归档的默认不显示，勾上才显示', async () => {
    page(<ProjectListScreen />)
    const research = within(
      await screen.findByRole('region', { name: '办公室的电脑 /home/demo/research' }),
    )
    expect(research.getAllByRole('link')).toHaveLength(9)
    expect(research.getByText('/home/demo/research/恒瑞医药')).toBeInTheDocument()
    // 另一个工作区里还没有项目：也列出来，写明是空的
    const notes = within(screen.getByRole('region', { name: '办公室的电脑 /home/demo/notes' }))
    expect(notes.getByText('这个工作区里还没有项目。')).toBeInTheDocument()
    expect(screen.queryByText('已归档')).toBeNull()
    fireEvent.click(screen.getByRole('checkbox', { name: '显示归档的' }))
    expect(await screen.findByText('已归档')).toBeInTheDocument()
  })

  it.each(['full', 'empty'])('只按项目名创建，发一个请求，不操作本地文件（%s）', async (state) => {
    scenario = state
    page(<ProjectListScreen />)
    fireEvent.click(await screen.findByRole('button', { name: '新建项目' }))
    const dialog = within(await screen.findByRole('dialog'))
    expect(dialog.getByRole('button', { name: '创建项目' })).toBeDisabled()
    fireEvent.change(dialog.getByLabelText('项目名'), { target: { value: ' 新项目 ' } })
    fireEvent.click(dialog.getByRole('button', { name: '创建项目' }))
    await waitFor(() =>
      expect(push).toHaveBeenCalledWith(
        '/zh-CN/workbench/projects/33333333-3333-4333-8333-333333333333',
      ),
    )
    expect(calls).toEqual([
      {
        method: 'POST',
        path: '/api/workbench/projects',
        body: { title: '新项目', request_id: expect.stringMatching(/^[a-f0-9-]{36}$/) },
      },
    ])
  })
  it('没有工作区也可打开新建，取消不申请电脑和沙箱', async () => {
    scenario = 'empty'
    page(<ProjectListScreen />)
    expect(await screen.findByText(messages.projects.list.empty)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '新建项目' }))
    expect(await screen.findByText(messages.projects.new.hint)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    expect(calls).toHaveLength(0)
  })
})

describe('项目页', () => {
  const idOf = (name: string, title: string) =>
    manifestOf(name)
      .pages.find((each) => each.title.startsWith(title))!
      .path.split('/')[4]

  it('对话、专家交回；三种开始的办法', async () => {
    const id = idOf('full', '项目页')
    page(<ProjectScreen project={id} />)
    expect(await screen.findByRole('button', { name: '恒瑞医药' })).toBeInTheDocument()
    expect(screen.getByText(messages.projects.page.lead)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '新聊天' })).toHaveAttribute(
      'href',
      `/zh-CN/workbench?mode=chat&project=${id}`,
    )
    expect(screen.getByRole('link', { name: '请专家' })).toHaveAttribute(
      'href',
      `/zh-CN/workbench/projects/${id}/expert/new`,
    )
    const conversations = within(screen.getByRole('region', { name: '对话' }))
    expect(conversations.getAllByRole('link')).toHaveLength(3)
    // 专家交回：专家的名字、终态的白话、花了多少；点开回到那段对话。没有代号
    const dossiers = within(screen.getByRole('region', { name: '专家委托' }))
    expect(dossiers.getAllByRole('link')[0].getAttribute('href')).toMatch(
      /\/projects\/.+\/c\/.+\?commission=.+/,
    )
    expect(dossiers.getByText('财报体检')).toBeInTheDocument()
    expect(dossiers.getByText('已交付')).toBeInTheDocument()
    expect(dossiers.getByText('¥0.400')).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('FIN_REVIEW')
    // 项目页也有右栏：看这个项目的文件，不用先进某段对话（所有者 2026-10-18）；终端 10-23 去掉
    const rail = screen.getByRole('complementary', { name: '结果' })
    expect(within(rail).getByRole('button', { name: '文件' })).toBeInTheDocument()
    expect(within(rail).queryByRole('button', { name: '终端' })).toBeNull()
    expect(within(rail).queryByRole('button', { name: '改动' })).toBeNull()
  })

  it('旧登记标在线但缺设备号时保留聊天，工作和专家引回电脑设置', async () => {
    unidentified = true
    const id = idOf('full', '项目页')
    page(<ProjectScreen project={id} />)
    expect(await screen.findByRole('button', { name: '新工作' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '请专家' })).toBeDisabled()
    expect(screen.getByRole('link', { name: '新聊天' })).toHaveAttribute(
      'href',
      `/zh-CN/workbench?mode=chat&project=${id}`,
    )
    expect(screen.getByRole('link', { name: '接入电脑' })).toHaveAttribute(
      'href',
      '/zh-CN/workbench/settings/computer',
    )
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([])
  })

  it('电脑在线但原目录已撤回，保留聊天并引导检查目录，不再开工作或专家', async () => {
    withdrawn = true
    const id = idOf('full', '项目页')
    page(<ProjectScreen project={id} />)
    expect(await screen.findByRole('button', { name: '新工作' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '请专家' })).toBeDisabled()
    expect(screen.getByRole('link', { name: '新聊天' })).toHaveAttribute(
      'href',
      '/zh-CN/workbench?mode=chat&project=' + id,
    )
    expect(screen.getByText(/目录授权/)).toBeVisible()
    expect(screen.getByRole('link', { name: '接入电脑' })).toBeVisible()
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([])
  })

  it('机器离线：可以看、可以聊天，不能新建工作、不能请专家', async () => {
    scenario = 'offline'
    page(<ProjectScreen project={idOf('offline', '项目页')} />)
    expect(await screen.findByText(messages.projects.page.offlineNote)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '新聊天' })).not.toHaveAttribute(
      'aria-disabled',
      'true',
    )
    expect(screen.getByRole('button', { name: '新工作' })).toBeDisabled()
    expect(screen.getByRole('button', { name: '请专家' })).toBeDisabled()
  })

  it('归档：先问一句，说明归档之后怎样；确认才归档', async () => {
    const id = idOf('full', '项目页')
    page(<ProjectScreen project={id} />)
    fireEvent.click(await screen.findByRole('button', { name: '归档' }))
    expect(await screen.findByText('归档这个项目？')).toBeInTheDocument()
    expect(screen.getByText(/你电脑上的文件不受影响/)).toBeInTheDocument()
    expect(calls).toHaveLength(0)
    const dialog = within(screen.getByRole('dialog'))
    fireEvent.click(dialog.getByRole('button', { name: '归档' }))
    await waitFor(() => expect(calls).toHaveLength(1))
    expect(calls[0]).toMatchObject({
      method: 'PATCH',
      path: `/api/workbench/projects/${id}`,
      body: { archived: true },
    })
  })
})

it('shows a failed project list query and allows retry', async () => {
  const original = vi.mocked(fetch).getMockImplementation()!
  let failing = true
  vi.stubGlobal('fetch', async (url: RequestInfo | URL, init?: RequestInit) => {
    if (failing && String(url).split('?')[0].endsWith('/projects'))
      return Response.json({}, { status: 503 })
    return original(url, init)
  })
  page(<ProjectListScreen />)
  const message = await screen.findByRole('alert')
  expect(message).toHaveTextContent(messages.projects.list.loadFailed)
  failing = false
  fireEvent.click(screen.getByRole('button', { name: messages.projects.list.retryList }))
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
})

it('opens the workspace creation link on the mounted list and retains the workspace when closed', async () => {
  function ListWithNavigation() {
    const [, setRevision] = useState(0)
    return (
      <>
        <button
          onClick={() => {
            projectParams = 'new=1&workspace=demo'
            setRevision(1)
          }}
        >
          navigate
        </button>
        <ProjectListScreen />
      </>
    )
  }
  page(<ListWithNavigation />)
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'navigate' }))
  const dialog = await screen.findByRole('dialog')
  fireEvent.keyDown(dialog, { key: 'Escape' })
  await waitFor(() =>
    expect(replace).toHaveBeenCalledWith('/zh-CN/workbench/projects?workspace=demo'),
  )
})

it('丢回包后只读原请求，确认使用前不跳转也不重建', async () => {
  const current = fetch
  const post = vi.fn()
  const lookup = vi.fn()
  const id = crypto.randomUUID()
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    if (input === '/api/workbench/projects' && init?.method === 'POST') {
      post(JSON.parse(String(init.body)))
      throw new TypeError('response lost')
    }
    if (input.startsWith('/api/workbench/projects/requests/')) {
      lookup(input)
      return Response.json({ id, title: '只建一次', archived: false })
    }
    return current(input, init)
  })
  page(<ProjectListScreen />)
  fireEvent.click(await screen.findByRole('button', { name: '新建项目' }))
  fireEvent.change(await screen.findByLabelText('项目名'), { target: { value: '只建一次' } })
  fireEvent.click(screen.getByRole('button', { name: '创建项目' }))
  const use = await screen.findByRole('button', { name: '使用此项目' })
  expect(push).not.toHaveBeenCalled()
  expect(post).toHaveBeenCalledTimes(1)
  expect(lookup).toHaveBeenCalledWith(
    '/api/workbench/projects/requests/' + post.mock.calls[0][0].request_id,
  )
  fireEvent.click(use)
  await waitFor(() => expect(push).toHaveBeenCalledWith('/zh-CN/workbench/projects/' + id))
  expect(post).toHaveBeenCalledTimes(1)
})
