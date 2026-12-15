import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { webcrypto } from 'node:crypto'
import { useStart } from '@/features/home/api/start'
import { WorkbenchProvider } from '@/lib/workbench/context'
import { useRecoverTurns, useWaitingTurn } from '@/lib/workbench/turn-requests'

const path = '/api/workbench/turn-requests'
const input = {
  kind: 'work' as const,
  project: '00000000-0000-4000-8000-000000000001',
  text: 'private first question',
}
const clients: QueryClient[] = []
function mount(actor = 'user-a') {
  const client = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  })
  clients.push(client)
  return renderHook(() => ({ start: useStart(), recovered: useRecoverTurns() }), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>
        <WorkbenchProvider
          user={{ actorId: actor, name: 'user', email: null }}
          csrfToken="csrf-test"
          locale="zh-CN"
        >
          {children}
        </WorkbenchProvider>
      </QueryClientProvider>
    ),
  })
}
function receipt(body: Record<string, string>) {
  return {
    request_id: body.request_id,
    command_id: crypto.randomUUID(),
    session_id: crypto.randomUUID(),
    session_revision: 0,
    kind: body.kind,
    project_id: body.project_id,
    entry: 'first',
    status: 'accepted',
    turn_id: null,
    cursor: 2,
  }
}
afterEach(() => {
  clients.splice(0).forEach((client) => client.clear())
  localStorage.clear()
  vi.unstubAllGlobals()
})

it('项目占用不留下空会话，重试复用原号，换项目或主动再问取新号', async () => {
  vi.stubGlobal('crypto', webcrypto)
  const requests: Record<string, string>[] = []
  let held = true
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      if (init.method === 'GET') return Response.json({ code: 'not_found' }, { status: 404 })
      expect(url).toBe(path)
      const body = JSON.parse(String(init.body))
      requests.push(body)
      expect(JSON.stringify(localStorage)).not.toContain(input.text)
      return held
        ? Response.json({ code: 'project_held_by_expert', message: 'held' }, { status: 409 })
        : Response.json(receipt(body), { status: 202 })
    }),
  )
  const { result } = mount()
  for (let i = 0; i < 2; i++) {
    await act(async () => {
      await expect(result.current.start.mutateAsync(input)).rejects.toMatchObject({
        code: 'project_held_by_expert',
      })
    })
  }
  held = false
  await act(async () => {
    await result.current.start.mutateAsync(input)
  })
  expect(requests).toHaveLength(3)
  expect(new Set(requests.map((r) => r.request_id)).size).toBe(1)
  expect(requests[0]).toEqual({
    kind: 'work',
    text: input.text,
    project_id: input.project,
    request_id: expect.any(String),
  })
  await act(async () => {
    await result.current.start.mutateAsync(input)
  })
  await act(async () => {
    await result.current.start.mutateAsync({ ...input, project: crypto.randomUUID() })
  })
  expect(new Set(requests.map((r) => r.request_id)).size).toBe(3)
  expect(localStorage.length).toBe(0)
})

it('提交后断线重开只查原号，不跨账号，也不重复写入', async () => {
  vi.stubGlobal('crypto', webcrypto)
  let saved: ReturnType<typeof receipt> | undefined
  let offline = true
  const paths: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      paths.push(url)
      if (init.method === 'POST') {
        expect(localStorage.length).toBe(1)
        saved = receipt(JSON.parse(String(init.body)))
      }
      if (offline) throw new Error('reply lost')
      expect(url).toBe(path + '/' + saved?.request_id)
      return Response.json({ ...saved, status: 'started', turn_id: 'turn-1' })
    }),
  )
  const first = mount()
  await act(async () => {
    await expect(first.result.current.start.mutateAsync(input)).rejects.toThrow()
  })
  expect(saved).toBeDefined()
  expect(JSON.stringify(localStorage)).not.toContain(input.text)
  first.unmount()
  offline = false
  const before = paths.length
  const other = mount('user-b')
  await waitFor(() => expect(other.result.current.recovered.data).toEqual([]))
  expect(paths).toHaveLength(before)
  other.unmount()
  const again = mount()
  await waitFor(() => expect(again.result.current.recovered.data?.[0].row.turn_id).toBe('turn-1'))
  await act(async () => {
    expect(await again.result.current.start.mutateAsync(input)).toEqual({
      id: saved?.session_id,
      kind: 'work',
      project_id: input.project,
    })
  })
  expect(paths.filter((url) => url === path)).toHaveLength(1)
  expect(localStorage.length).toBe(0)
})

it('错回执不能当作受理成功，也不静默再发', async () => {
  vi.stubGlobal('crypto', webcrypto)
  let posts = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      if (init.method === 'POST') {
        posts++
        return Response.json(
          { ...receipt(JSON.parse(String(init.body))), request_id: crypto.randomUUID() },
          { status: 202 },
        )
      }
      return Response.json({ code: 'not_found' }, { status: 404 })
    }),
  )
  const { result } = mount()
  await act(async () => {
    await expect(result.current.start.mutateAsync(input)).rejects.toMatchObject({
      code: 'contract_invalid',
    })
  })
  expect(posts).toBe(1)
  expect(localStorage.length).toBe(1)
})

it('只在本人匹配的会话、提交和命令显示兼容等待，旧响应不进入下一单', async () => {
  const id = crypto.randomUUID()
  const first = {
    ...receipt({ request_id: id, kind: 'chat' }),
    project_id: null,
    status: 'version_hold',
  }
  const next = { ...first, command_id: crypto.randomUUID() }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  clients.push(client)
  const calls: string[] = []
  let late: () => void = () => {}
  const pending = new Promise<Response>((resolve) => {
    late = () => resolve(Response.json(first))
  })
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    calls.push(init.method + ' ' + path)
    return calls.length === 1 ? pending : Response.json(first)
  })
  const hook = renderHook(({ session, command }) => useWaitingTurn(session, id, command), {
    initialProps: { session: first.session_id, command: first.command_id },
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>
        <WorkbenchProvider
          user={{ actorId: 'user-a', name: 'user', email: null }}
          csrfToken="test"
          locale="zh-CN"
        >
          {children}
        </WorkbenchProvider>
      </QueryClientProvider>
    ),
  })
  await waitFor(() => expect(calls).toHaveLength(1))
  hook.rerender({ session: first.session_id, command: next.command_id })
  await waitFor(() => expect(client.isFetching()).toBe(0))
  await act(async () => {
    late()
    await pending
  })
  expect(hook.result.current).toBeNull()
  hook.rerender({ session: crypto.randomUUID(), command: first.command_id })
  await waitFor(() => expect(client.isFetching()).toBe(0))
  expect(hook.result.current).toBeNull()
  hook.rerender({ session: first.session_id, command: first.command_id })
  await waitFor(() => expect(hook.result.current?.status).toBe('version_hold'))
  hook.rerender({ session: first.session_id, command: '' })
  expect(hook.result.current).toBeNull()
  expect(calls).toEqual(Array(4).fill('GET ' + path + '/' + id))
})
