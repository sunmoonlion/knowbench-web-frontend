import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, expect, it, vi } from 'vitest'

import { PersonalAgents } from '@/features/agents'
import { WorkbenchProvider } from '@/lib/workbench/context'
import zh from '@/messages/zh-CN.json'
import type { Change, Registration } from '@/lib/workbench/personal-agents'

const t = zh.personalAgents
const base = '/api/workbench/personal-agents'
const actorId = crypto.randomUUID()
const item: Registration = {
  agent_id: crypto.randomUUID(),
  revision: 1,
  state: 'configured',
  generation: 1,
  profile: { name: '小月', duty: '研究财务数据', scenes: ['chat', 'work'] },
  created_at: '2026-10-01T17:01:02Z',
  updated_at: '2026-10-01T17:01:02Z',
  actions: ['edit', 'copy', 'disable'],
  execution: 'not_open',
  linked_plans: 0,
  last_used_at: null,
}
const clients: QueryClient[] = []
function show(actor = actorId) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  clients.push(client)
  return render(
    <NextIntlClientProvider locale="zh-CN" messages={zh} timeZone="Asia/Shanghai">
      <QueryClientProvider client={client}>
        <WorkbenchProvider
          csrfToken="test-csrf"
          locale="zh-CN"
          user={{ actorId: actor, name: 'A', email: null }}
        >
          <PersonalAgents />
        </WorkbenchProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  )
}
const button = (name: string) => screen.findByRole('button', { name })
afterEach(() => {
  clients.splice(0).forEach((c) => c.clear())
  sessionStorage.clear()
  vi.unstubAllGlobals()
})

it('keeps failed search filters, retries, and never treats a failed read as an empty directory', async () => {
  const urls: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) => {
      urls.push(path)
      if (urls.length === 2) return new Response(null, { status: 503 })
      return Response.json({ items: [item], next: null })
    }),
  )
  show()
  await screen.findByText(item.profile.name)
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: '%研究' } })
  fireEvent.click(await button(t.find))
  await screen.findByRole('alert')
  expect(screen.queryByText(t.noMatch)).toBeNull()
  fireEvent.click(await button(zh.requestFailure.retry))
  await screen.findByText(item.profile.name)
  expect(urls.at(-1)).toBe(urls[1])
  expect(urls[1]).toContain('?q=%25')
  expect(screen.queryByRole('button', { name: '使用' })).toBeNull()
})

it('recovers a lost reply after remount with an owner scoped id and a GET only', async () => {
  const writes: Change[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init: RequestInit) => {
      if (init.method === 'POST') {
        writes.push(JSON.parse(String(init.body)))
        throw new TypeError('network error')
      }
      if (path === base) return Response.json({ items: [], next: null })
      if (path === base + '/' + item.agent_id) return Response.json(item)
      expect(path).toBe(base + '/operations/create/' + writes[0].operation_id)
      return Response.json({
        action: 'create',
        operation_id: writes[0].operation_id,
        saved: { agent_id: item.agent_id, revision: 1 },
        current: item,
      })
    }),
  )
  const app = show()
  fireEvent.click(await button(t.action.create))
  fireEvent.change(screen.getByLabelText(t.name), { target: { value: item.profile.name } })
  fireEvent.change(screen.getByLabelText(t.duty), { target: { value: item.profile.duty } })
  fireEvent.click(await button(t.save))
  await button(t.lookup)
  expect(writes[0]).toMatchObject({ expected_revision: 0, profile: item.profile })
  expect(JSON.stringify(sessionStorage)).not.toContain(item.profile.duty)
  app.unmount()
  const other = show(crypto.randomUUID())
  await screen.findByText(t.empty)
  expect(screen.queryByText(t.lookup)).toBeNull()
  other.unmount()
  show()
  fireEvent.click(await button(t.lookup))
  await screen.findByText(item.profile.name)
  expect(writes).toHaveLength(1)
  await waitFor(() => expect(sessionStorage.length).toBe(0))
})

it('shows the new revision with the local draft and requires a deliberate comparison before saving', async () => {
  const writes: Change[] = []
  const remote = { ...item, profile: { ...item.profile, name: '另一窗口' }, revision: 2 }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init: RequestInit) => {
      if (init.method === 'POST') {
        writes.push(JSON.parse(String(init.body)))
        return new Response(null, { status: 409 })
      }
      if (path === base) return Response.json({ items: [item], next: null })
      return Response.json(writes.length ? remote : item)
    }),
  )
  show()
  fireEvent.click(await button(t.manage))
  fireEvent.click(await button(t.action.edit))
  fireEvent.change(screen.getByLabelText(t.name), { target: { value: '我的草稿' } })
  fireEvent.click(await button(t.save))
  await screen.findByText(remote.profile.name)
  expect(screen.getByLabelText(t.name)).toHaveValue('我的草稿')
  expect(screen.queryByText(t.save)).toBeNull()
  fireEvent.click(await button(t.keep))
  expect(writes).toHaveLength(1)
  fireEvent.click(await button(t.save))
  await waitFor(() => expect(writes).toHaveLength(2))
  expect(writes.map((w) => w.expected_revision)).toEqual([1, 2])
  expect(writes[0].operation_id).not.toBe(writes[1].operation_id)
})
