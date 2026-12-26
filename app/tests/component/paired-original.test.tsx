import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, expect, it, vi } from 'vitest'
import { ProgramOriginal } from '@/components/workbench/program-original'
import { WorkbenchProvider } from '@/lib/workbench/context'
import { originalTarget } from '@/lib/program-editor/originals'
import fixtures from '@/tests/fixtures/capabilities-v1.samples.json'
import zh from '@/messages/zh-CN.json'

const t = zh.programOriginal
const call = fixtures.LocalListing
const terms = call.detail.approval
const { workspace, workspace_revision, purpose, retention_minutes } =
  fixtures.OriginalReceipt.target
const target = originalTarget.parse({
  workspace,
  workspace_revision,
  purpose,
  retention_minutes,
  session_id: call.session_id,
  call_id: call.id,
  device_id: terms.paired.device_id,
  account: call.detail.account_label,
  source: terms.local.source,
  application_version: terms.local.application_version,
  file: call.detail.result.structuredContent.file,
  key: call.detail.arguments.order,
  location: terms.local.location,
})
const offer = { ...fixtures.OriginalReceipt, target }
const accepted = {
  ...offer,
  approved_at: '2026-12-21T01:00:00Z',
  expires_at: '2026-12-21T01:30:00Z',
}
const owner = call.owner_actor_id
const path =
  '/api/workbench/sessions/' + call.session_id + '/capability-calls/' + call.id + '/original'
let client: QueryClient

afterEach(() => {
  client.clear()
  vi.unstubAllGlobals()
})

function panel(actorId = owner) {
  return (
    <NextIntlClientProvider locale="zh-CN" messages={zh} timeZone="Asia/Shanghai">
      <QueryClientProvider client={client}>
        <WorkbenchProvider
          csrfToken="demo"
          locale="zh-CN"
          user={{ actorId, name: '甲', email: null }}
        >
          <ProgramOriginal source={target} owner={owner} />
        </WorkbenchProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>
  )
}

async function open(submit: () => Promise<Response>, lookup: () => Response) {
  client = new QueryClient()
  const calls: { method: string; path: string; decision?: unknown }[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const decision = init.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ method: init.method!, path: url, decision })
    if (init.method === 'POST') return submit()
    return calls.length === 1 ? Response.json(offer) : lookup()
  })
  const view = render(panel())
  expect(calls).toEqual([])
  fireEvent.click(screen.getByText(t.open))
  const send = await screen.findByRole('button', { name: t.select })
  return { view, calls, send }
}

const check = { path, method: 'GET' }
const confirm = { path, method: 'POST', decision: { action: 'download', basis: offer.basis } }

it.each(['revoked', 'expired', 'failed', 'unknown', 'staged'] as const)(
  'only reads the paired receipt after a lost reply and shows %s',
  async (status) => {
    const result = {
      ...accepted,
      status,
      received_at: status === 'staged' ? '2026-12-21T01:00:02Z' : null,
    }
    const { view, calls, send } = await open(
      async () => {
        throw Error('reply lost')
      },
      () => Response.json(result),
    )
    fireEvent.click(send)
    expect(await screen.findByText(t.lost)).toBeVisible()
    expect(screen.queryByText(t.select)).toBeNull()
    view.unmount()
    render(panel())
    fireEvent.click(screen.getByText(t.open))
    expect(await screen.findByText(t[status])).toBeVisible()
    expect(screen.queryByText(t.select)).toBeNull()
    if (status === 'staged') expect(screen.getByText(t.discard)).toBeVisible()
    else expect(screen.queryByText(t.discard)).toBeNull()
    expect(calls).toEqual([check, confirm, check])
  },
)

it('sends one consent when two activations arrive before the pending state paints', async () => {
  const { calls, send } = await open(
    async () => Response.json({ ...accepted, status: 'requesting' }),
    () => Response.json(offer),
  )
  fireEvent.click(send)
  fireEvent.click(send)
  expect(await screen.findByText(t.requesting)).toBeVisible()
  expect(calls).toEqual([check, confirm])
})

it('does not show a late paired receipt to a different account', async () => {
  const pending = Promise.withResolvers<Response>()
  const { calls, send, view } = await open(
    () => pending.promise,
    () => Response.json(offer),
  )
  fireEvent.click(send)
  expect(await screen.findByText(t.selecting)).toBeVisible()
  view.rerender(panel(crypto.randomUUID()))
  await act(async () => pending.resolve(Response.json({ ...accepted, status: 'unknown' })))
  expect(screen.queryByRole('region', { name: t.title })).toBeNull()
  view.rerender(panel())
  expect(screen.getByText(t.open)).toBeVisible()
  expect(screen.queryByText(t.unknown)).toBeNull()
  expect(calls).toEqual([check, confirm])
})

it('discards once and recovers the final receipt without repeating the action', async () => {
  const staged = { ...accepted, status: 'staged', received_at: '2026-12-21T01:00:02Z' }
  const cleared = { ...staged, status: 'discarded', cleared_at: '2026-12-21T01:01:02Z' }
  let received = false
  const { calls, send } = await open(
    async () => {
      if (received) throw Error('reply lost')
      received = true
      return Response.json(staged)
    },
    () => Response.json(cleared),
  )
  fireEvent.click(send)
  const discard = await screen.findByRole('button', { name: t.discard })
  const refresh = screen.getByText(t.refresh)
  fireEvent.click(discard)
  fireEvent.click(discard)
  fireEvent.click(refresh)
  expect(await screen.findByText(t.lost)).toBeVisible()
  expect(screen.queryByText(t.discard)).toBeNull()
  fireEvent.click(screen.getByText(t.refresh))
  expect(await screen.findByText(t.discarded)).toBeVisible()
  expect(calls).toEqual([
    check,
    confirm,
    { ...confirm, decision: { action: 'discard', basis: offer.basis } },
    check,
  ])
})
