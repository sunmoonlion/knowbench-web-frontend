import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react'
import { afterEach, it, vi, expect } from 'vitest'
import { NextIntlClientProvider } from 'next-intl'

import { MaterialReturn } from '@/components/workbench/material-return'
import { WorkbenchProvider } from '@/lib/workbench/context'
import messages from '@/messages/zh-CN.json'

const replace = vi.fn()
let search = ''
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(search),
  useRouter: () => ({ replace }),
}))
const t = messages.capabilities
const id = () => crypto.randomUUID()
const owner = id(),
  project = id(),
  session = id(),
  commission = id(),
  task = id()
const locator = { project, conversation: session }
const original = `/zh-CN/workbench/projects/${project}/c/${session}?commission=${commission}`
function example() {
  const data = {
    grant_id: id(),
    material_id: id(),
    revision: 2,
    version_no: 3,
    reference: 'knowbench:run:' + id(),
    state: 'active',
    expires_at: '2098-03-04T05:06:07Z',
    preview_id: id(),
    released: 3,
    in_flight: 1,
    independent: 2,
    other_items: 6,
    scope: 'content',
    process: 'delegation',
    withdrawal_id: null as string | null,
    revoked_at: null as string | null,
  }
  const key = [data.grant_id, data.material_id, 3].join('.')
  const location = {
    project_id: project,
    session_id: session,
    commission_id: commission,
    task_id: task,
    kind: 'expert',
    closed: false,
    receipt: data,
  }
  search = 'commission=' + commission + '&material_use=' + key
  return { data, key, location }
}
const page = (entry = false, actor = owner) =>
  render(
    <NextIntlClientProvider locale="zh-CN" messages={messages} timeZone="Asia/Shanghai">
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <WorkbenchProvider
          locale="zh-CN"
          csrfToken="test"
          user={{ actorId: actor, name: 'A', email: null }}
        >
          <MaterialReturn where={entry ? undefined : locator} />
        </WorkbenchProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  )
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  replace.mockClear()
  sessionStorage.clear()
})
const click = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }))

it.each(['recovered', 'offline', 'denied', 'changed', 'saved'])(
  '撤回和按原号查回 %s',
  async (mode) => {
    const { data, location } = example()
    const decisions: { operation_id: string; preview_id: string; revision: number }[] = []
    let checks = 0
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      if (init.method === 'POST') {
        expect(url).toBe(
          `/api/workbench/material-uses/${data.grant_id}/${data.material_id}/3/withdraw`,
        )
        const decision = JSON.parse(String(init.body))
        decisions.push(decision)
        if (mode === 'changed') {
          data.preview_id = id()
          return Response.json({ code: 'preview_changed' }, { status: 409 })
        }
        data.withdrawal_id = decision.operation_id
        data.revoked_at = '2026-12-13T10:00:00Z'
        data.state = 'revoked'
        if (mode === 'saved') return Response.json(data)
        throw new Error('lost response')
      }
      if (decisions.length) {
        checks++
        if (
          mode === 'denied' ||
          (mode === 'recovered' && checks > 1) ||
          mode === 'saved' ||
          (mode === 'offline' && checks === 1)
        )
          return Response.json({ code: 'unavailable' }, { status: mode === 'denied' ? 403 : 503 })
      }
      return Response.json(location)
    })
    page()
    await click(t.itemRevoke)
    expect(screen.getByText(t.itemImpact)).toBeVisible()
    expect(screen.getByText(/其他 6 项/)).toBeVisible()
    await click(t.materialKeep)
    expect(decisions).toHaveLength(0)
    await click(t.itemRevoke)
    await click(t.materialConfirm)
    await waitFor(() => expect(checks).toBe(1))
    const operation = decisions[0].operation_id
    if (mode === 'denied') {
      expect(await screen.findByText(t.materialDenied)).toBeVisible()
      expect(screen.queryByText(new RegExp(data.material_id))).toBeNull()
    } else if (mode === 'changed') {
      expect(await screen.findByRole('button', { name: t.itemRevoke })).toBeEnabled()
      expect(screen.queryByRole('button', { name: t.materialConfirm })).toBeNull()
    } else {
      if (mode === 'offline') {
        expect(await screen.findByText(new RegExp(operation))).toBeVisible()
        expect(screen.queryByRole('button', { name: t.itemRevoke })).toBeNull()
        expect(sessionStorage.getItem(sessionStorage.key(0)!)).toBe(operation)
        cleanup()
        page()
      }
      expect(await screen.findByText(t.itemWithdrawn)).toBeVisible()
      await waitFor(() => expect(sessionStorage.length).toBe(0))
      if (mode === 'recovered') {
        await waitFor(() =>
          expect(screen.getByRole('button', { name: t.materialCheck })).toBeEnabled(),
        )
        await click(t.materialCheck)
      }
      if (mode === 'recovered' || mode === 'saved')
        expect(await screen.findByText(t.materialUnavailable)).toBeVisible()
      expect(screen.getByText(new RegExp(operation))).toBeVisible()
      expect(screen.queryByRole('button', { name: t.itemRevoke })).toBeNull()
      expect(screen.getByRole('link', { name: t.materialGoBack })).toHaveAttribute('href', original)
    }
    expect(decisions).toHaveLength(1)
  },
)

it('原委托只读，换委托或换账号不显示原记录', async () => {
  const { location, key, data } = example()
  location.closed = true
  const get = vi.fn(async () => Response.json(location))
  vi.stubGlobal('fetch', get)
  page()
  expect(await screen.findByText(t.materialClosed)).toBeVisible()
  expect(screen.queryByRole('button', { name: t.itemRevoke })).toBeNull()
  cleanup()
  search = 'commission=' + id() + '&material_use=' + key
  page(false, id())
  await screen.findByText(t.materialDenied)
  expect(screen.queryByText(new RegExp(data.material_id))).toBeNull()
  expect(get).toHaveBeenCalledTimes(2)
})

it.each(['ok', 'duplicate', 'other', 'mixed', 'wrongVersion'])(
  '从资料库按版本定位 %s',
  async (mode) => {
    const { key, location } = example()
    const call = vi.fn(async () => Response.json(location))
    vi.stubGlobal('fetch', call)
    search = 'from=knowbase&material_use=' + key
    if (mode === 'duplicate') search += '&material_use=' + key
    if (mode === 'mixed') search += '&ref=' + task
    if (mode === 'other') search = search.replace('knowbase', 'knowmart')
    if (mode === 'wrongVersion') location.receipt.version_no = 4
    page(true)
    if (mode === 'ok') {
      await waitFor(() => expect(replace).toHaveBeenCalledWith(original + '&material_use=' + key))
      expect(call).toHaveBeenCalledTimes(1)
    } else {
      await screen.findByText(t.materialDenied)
      expect(replace).not.toHaveBeenCalled()
      expect(call).toHaveBeenCalledTimes(mode === 'wrongVersion' ? 1 : 0)
    }
  },
)
