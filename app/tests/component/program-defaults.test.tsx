import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, expect, it, vi } from 'vitest'
import { ConversationPrograms } from '@/components/workbench/conversation-programs'
import { WorkbenchProvider } from '@/lib/workbench/context'
import zh from '@/messages/zh-CN.json'

const t = zh.capabilities.programs
const actorId = crypto.randomUUID()
const key = 'program-defaults/' + actorId
const operation = crypto.randomUUID()
const original = {
  operation_id: operation,
  revision: 1,
  saved_at: '2026-12-20T06:00:00Z',
  choices: { chat: [], work: [] },
}
const latest = { revision: 2, chat: [], work: [] }
const pin = {
  source_id: crypto.randomUUID(),
  version: 3,
  digest: 'sha256:' + 'a'.repeat(64),
  contract_digest: 'sha256:' + 'b'.repeat(64),
  control_revision: 4,
}
const item = { pin, name: '多仓履约', purpose: '核对退货', entry: 'cli', status: 'active' }
let client: QueryClient

afterEach(() => {
  client.clear()
  sessionStorage.clear()
  vi.unstubAllGlobals()
})

const click = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }))
async function openPanel(request: (path: string, init: RequestInit) => Promise<Response>) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init: RequestInit) => {
      if (path.endsWith('/program-choices') && init.method === 'POST') {
        expect(JSON.parse(String(init.body))).toEqual({ term: '', page: 1, classification: null })
        return Response.json({ items: [item], more: false })
      }
      return request(path.replace('/api/workbench/method-skill-center/program-defaults', ''), init)
    }),
  )
  const view = render(
    <NextIntlClientProvider locale="zh-CN" messages={zh} timeZone="Asia/Shanghai">
      <QueryClientProvider client={client}>
        <WorkbenchProvider
          csrfToken="test"
          locale="zh-CN"
          user={{ actorId, name: '甲', email: null }}
        >
          <ConversationPrograms
            groups={null}
            selected={[]}
            visible
            disabled={false}
            onChange={() => {}}
          />
        </WorkbenchProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  )
  await click(t.title)
  await click(t.advanced)
  return view
}

it('keeps the original number if reading newer defaults fails after receipt recovery', async () => {
  sessionStorage.setItem(key, operation)
  const requests: string[] = []
  await openPanel(async (path, init) => {
    requests.push(init.method + path)
    if (path === '/' + operation) return Response.json(original)
    if (requests.length === 2) throw new TypeError('disconnected')
    return Response.json(latest)
  })
  await click(zh.requestFailure.retry)
  await screen.findByText(t.defaultsHint)
  expect(requests).toEqual(['GET/' + operation, 'GET', 'GET/' + operation, 'GET'])
  expect(screen.getByText('默认设置已保存，修订 1。')).toBeVisible()
  expect(sessionStorage.getItem(key)).toBeNull()
})

it('preserves an unseen receipt when leaving the panel during recovery', async () => {
  sessionStorage.setItem(key, operation)
  const reply = Promise.withResolvers<Response>()
  const view = await openPanel(async (path) => (path ? reply.promise : Response.json(latest)))
  view.unmount()
  await act(async () => {
    reply.resolve(Response.json(original))
  })
  await waitFor(() => expect(client.isFetching()).toBe(0))
  expect(sessionStorage.getItem(key)).toBe(operation)
})

it.each(['chat', 'work'] as const)(
  'saves only the reviewed %s pin and reads the resulting defaults',
  async (scene) => {
    const writes: unknown[] = []
    const choices = { ...original.choices, [scene]: [pin] }
    await openPanel(async (_, init) => {
      if (init.method === 'PUT') {
        const body = JSON.parse(String(init.body))
        writes.push(body)
        return Response.json({ ...original, operation_id: body.operation_id, revision: 3, choices })
      }
      return Response.json(writes.length ? { ...latest, revision: 3, [scene]: [item] } : latest)
    })
    await click(t[scene])
    await click('选用 v3')
    await click(t.save)
    expect(await screen.findByText('默认设置已保存，修订 3。')).toBeVisible()
    expect(writes).toEqual([{ operation_id: expect.any(String), revision: 2, ...choices }])
    expect(screen.getByRole('button', { name: t.save })).toBeDisabled()
    expect(sessionStorage.getItem(key)).toBeNull()
  },
)

it('never resends a lost save when the subsequent read of current settings also fails', async () => {
  const writes: string[] = []
  const lookups: string[] = []
  await openPanel(async (path, init) => {
    if (init.method === 'PUT') {
      writes.push(JSON.parse(String(init.body)).operation_id)
      throw new TypeError('lost response')
    }
    if (path) {
      lookups.push(path)
      return Response.json({
        ...original,
        operation_id: writes[0],
        revision: 3,
        choices: { chat: [pin], work: [] },
      })
    }
    if (lookups.length === 1) throw new TypeError('lost latest')
    return Response.json({ ...latest, revision: writes.length ? 4 : 2 })
  })
  await click('选用 v3')
  await click(t.save)
  await click(zh.requestFailure.retry)
  expect(await screen.findByText('默认设置已保存，修订 3。')).toBeVisible()
  expect(writes).toHaveLength(1)
  expect(lookups).toEqual(['/' + writes[0], '/' + writes[0]])
  expect(sessionStorage.getItem(key)).toBeNull()
  expect(screen.queryByText('多仓履约 · v3')).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: t.save })).toBeDisabled()
  expect(await screen.findByRole('button', { name: '选用 v3' })).toBeEnabled()
})

it.each(['not found', 'wrong operation', 'lost response'] as const)(
  'holds a pending operation on %s until the original is confirmed',
  async (failure) => {
    sessionStorage.setItem(key, operation)
    const requests: string[] = []
    let available = false
    await openPanel(async (path, init) => {
      requests.push(init.method + path)
      if (!path) return Response.json(latest)
      if (available) return Response.json(original)
      if (failure === 'not found') return new Response(null, { status: 404 })
      if (failure === 'wrong operation')
        return Response.json({ ...original, operation_id: crypto.randomUUID() })
      throw new TypeError('offline')
    })
    expect(await screen.findByText(t.pending)).toBeVisible()
    expect(await screen.findByRole('button', { name: '选用 v3' })).toBeDisabled()
    expect(sessionStorage.getItem(key)).toBe(operation)
    available = true
    await click(t.refresh)
    expect(await screen.findByText('默认设置已保存，修订 1。')).toBeVisible()
    expect(requests).toEqual(['GET/' + operation, 'GET', 'GET/' + operation, 'GET'])
    expect(sessionStorage.getItem(key)).toBeNull()
  },
)

it('blocks a withdrawn default until it has been explicitly removed', async () => {
  const requests: string[] = []
  await openPanel(async (path, init) => {
    requests.push(init.method + path)
    return Response.json({ ...latest, work: [{ ...item, status: 'withdrawn' }] })
  })
  await click('选用 v3')
  expect(screen.getByText(/多仓履约 · v3 · 已撤下/)).toBeVisible()
  expect(screen.getByRole('button', { name: t.save })).toBeDisabled()
  await click(t.work)
  const buttons = screen.getAllByRole('button', { name: '移除 多仓履约 · v3' })
  fireEvent.click(buttons[1])
  expect(screen.getByRole('button', { name: t.save })).toBeEnabled()
  expect(requests).toEqual(['GET'])
})

it('requires review after a stale revision rejection and never reads another account’s receipt', async () => {
  const otherKey = 'program-defaults/' + crypto.randomUUID()
  sessionStorage.setItem(otherKey, operation)
  const requests: string[] = []
  await openPanel(async (path, init) => {
    requests.push(init.method + path)
    if (init.method === 'PUT')
      return Response.json({ code: 'stale_state_version', message: 'check again' }, { status: 409 })
    return Response.json({ ...latest, revision: requests.length === 1 ? 2 : 3 })
  })
  await click('选用 v3')
  await click(t.save)
  expect(await screen.findByText(t.conflict)).toBeVisible()
  expect(screen.getByRole('button', { name: t.save })).toBeDisabled()
  expect(requests).toEqual(['GET', 'PUT', 'GET'])
  expect(sessionStorage.getItem(otherKey)).toBe(operation)
  expect(sessionStorage.getItem(key)).toBeNull()
})
