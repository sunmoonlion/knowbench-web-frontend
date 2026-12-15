import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, expect, it, vi } from 'vitest'
import {
  ConversationEventsProvider,
  useConversationEvents,
} from '@/lib/workbench/conversation-events'
import { sessionRecovery } from '@/lib/auth/session-recovery'

const streams: FakeSource[] = []
class FakeSource extends EventTarget {
  onopen = null
  onmessage: ((e: { data: string }) => void) | null = null
  onerror = null
  close = vi.fn()
  constructor(public url: string) {
    super()
    streams.push(this)
  }
}
afterEach(() => {
  cleanup()
  sessionRecovery.recover()
  vi.unstubAllGlobals()
  streams.length = 0
})
it('closes the conversation stream on expired identity and resumes with read-only catch-up', async () => {
  const fetcher = vi.fn(async () => Response.json({ events: [], next_cursor: null }))
  vi.stubGlobal('fetch', fetcher)
  vi.stubGlobal('EventSource', FakeSource)
  render(
    <ConversationEventsProvider conversation="00000000-0000-4000-8000-000000000002">
      <span>content</span>
    </ConversationEventsProvider>,
  )
  await waitFor(() => expect(streams).toHaveLength(1))
  act(() => sessionRecovery.expire())
  await waitFor(() => expect(streams[0].close).toHaveBeenCalledTimes(1))
  expect(fetcher).toHaveBeenCalledTimes(1)
  act(() => sessionRecovery.recover())
  await waitFor(() => expect(streams).toHaveLength(2))
  expect(fetcher).toHaveBeenCalledTimes(2)
  expect(
    fetcher.mock.calls.every(
      (call) => (call as unknown as [string, RequestInit])[1].method === 'GET',
    ),
  ).toBe(true)
})

it('replays a malformed frame before accepting later frames', async () => {
  const fetcher = vi.fn(async (url: string) => {
    expect(url).toContain('/events?')
    return Response.json({ events: [], next_cursor: null })
  })
  vi.stubGlobal('fetch', fetcher)
  vi.stubGlobal('EventSource', FakeSource)
  render(
    <ConversationEventsProvider conversation="00000000-0000-4000-8000-000000000002">
      <span>test</span>
    </ConversationEventsProvider>,
  )
  await waitFor(() => expect(streams).toHaveLength(1))
  const deliver = (cursor: number) =>
    JSON.stringify({
      id: '00000000-0000-4000-8000-000000000001',
      session_id: '00000000-0000-4000-8000-000000000002',
      kind: 'x',
      task_id: null,
      attempt_id: null,
      type: 'turn/requested',
      cursor,
      payload: {},
      created_at: '2026-11-28T00:00:00Z',
    })
  act(() => {
    streams[0].onmessage?.({ data: deliver(1) })
    streams[0].onmessage?.({ data: 'incomplete' })
    streams[0].onmessage?.({ data: deliver(3) })
  })
  expect(streams[0].close).toHaveBeenCalledTimes(1)
  await waitFor(() => expect(streams).toHaveLength(2), { timeout: 3500 })
  expect(String(fetcher.mock.calls[1][0])).toContain('after=1')
})

it('stops on login revocation, then ignores the old stream after sign-in', async () => {
  const fetcher = vi.fn(async () => Response.json({ events: [], next_cursor: null }))
  vi.stubGlobal('fetch', fetcher)
  vi.stubGlobal('EventSource', FakeSource)
  render(
    <ConversationEventsProvider conversation="00000000-0000-4000-8000-000000000002">
      <span>content</span>
    </ConversationEventsProvider>,
  )
  await waitFor(() => expect(streams).toHaveLength(1))
  act(() => {
    streams[0].dispatchEvent(new Event('session-expired'))
  })
  expect(streams[0].close).toHaveBeenCalledTimes(1)
  expect(sessionRecovery.snapshot()).toBe(true)
  act(() => sessionRecovery.recover())
  await waitFor(() => expect(streams).toHaveLength(2))
  act(() => {
    streams[0].dispatchEvent(new Event('session-expired'))
  })
  expect(sessionRecovery.snapshot()).toBe(false)
  expect(streams[1].close).not.toHaveBeenCalled()
  expect(fetcher).toHaveBeenCalledTimes(2)
})

it.each(['stream', 'catchup'])(
  'removes the inaccessible conversation without logging out on %s',
  async (mode) => {
    const fetcher = vi.fn(async () =>
      mode === 'stream'
        ? Response.json({ events: [], next_cursor: null })
        : Response.json({}, { status: 404 }),
    )
    vi.stubGlobal('fetch', fetcher)
    vi.stubGlobal('EventSource', FakeSource)
    const ui = render(
      <NextIntlClientProvider locale="zh-CN" messages={{ chat: { unavailable: '不可查看' } }}>
        <ConversationEventsProvider conversation="00000000-0000-4000-8000-000000000002">
          <span>private</span>
        </ConversationEventsProvider>
      </NextIntlClientProvider>,
    )
    if (mode === 'stream') {
      await waitFor(() => expect(streams).toHaveLength(1))
      act(() => {
        streams[0].dispatchEvent(new Event('conversation-unavailable'))
      })
      expect(streams[0].close).toHaveBeenCalledTimes(1)
    }
    await ui.findByText('不可查看')
    expect(ui.queryByText('private')).toBeNull()
    expect(sessionRecovery.snapshot()).toBe(false)
    expect(fetcher).toHaveBeenCalledTimes(1)
  },
)

it('re-reads authorized history on idle revocation and ignores late frames from the old scope', async () => {
  const conversation = crypto.randomUUID()
  const first = crypto.randomUUID()
  const second = crypto.randomUUID()
  const event = (id: string, cursor: number) => ({
    id,
    session_id: conversation,
    task_id: null,
    attempt_id: null,
    kind: 'interaction',
    type: 'interaction/opened',
    cursor,
    payload: { interaction_id: id },
    created_at: '2026-12-15T10:00:00Z',
  })
  const previous = event(first, 2)
  const retained = event(second, 7)
  let calls = 0
  const fetcher = vi.fn(async (uri: string) => {
    expect(uri).not.toContain('after=')
    calls++
    return Response.json({
      events: calls === 1 ? [retained, previous, retained] : [retained],
      next_cursor: 7,
      access_revision: (calls === 1 ? 'a' : 'b').repeat(64),
    })
  })
  vi.stubGlobal('fetch', fetcher)
  vi.stubGlobal('EventSource', FakeSource)
  function Timeline() {
    const { events } = useConversationEvents()
    return <div>{events.map((e) => e.id).join(',')}</div>
  }
  const ui = render(
    <ConversationEventsProvider conversation={conversation}>
      <Timeline />
    </ConversationEventsProvider>,
  )
  await ui.findByText(first + ',' + second)
  expect(streams[0].url).toContain('after=7&access_revision=' + 'a'.repeat(64))
  act(() => {
    streams[0].dispatchEvent(new Event('access-changed'))
    streams[0].onmessage?.({ data: JSON.stringify({ ...previous, cursor: 8 }) })
  })
  expect(ui.queryByText(first + ',' + second)).toBeNull()
  await ui.findByText(second)
  expect(streams[0].close).toHaveBeenCalledTimes(1)
  expect(streams[1].url).toContain('after=7&access_revision=' + 'b'.repeat(64))
  expect(sessionRecovery.snapshot()).toBe(false)
  expect(calls).toBe(2)
})

it('drops cached answers before a failed recheck and replays only after recovery', async () => {
  const conversation = crypto.randomUUID()
  const pending = crypto.randomUUID()
  const client = new QueryClient()
  const review = ['workbench', 'review', pending]
  const unrelated = ['workbench', 'review', crypto.randomUUID()]
  const view = ['workbench', 'conversation', conversation]
  for (const key of [review, unrelated, view]) client.setQueryData(key, 'test')
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ events: [], next_cursor: null, access_revision: 'a'.repeat(64) }),
    )
    .mockResolvedValueOnce(Response.json({}, { status: 503 }))
    .mockResolvedValueOnce(
      Response.json({ events: [], next_cursor: null, access_revision: 'b'.repeat(64) }),
    )
  vi.stubGlobal('fetch', fetcher)
  vi.stubGlobal('EventSource', FakeSource)
  const ui = render(
    <NextIntlClientProvider
      locale="zh-CN"
      messages={{ conversation: { stream: { offline: '连接断了，正在重连' } } }}
    >
      <QueryClientProvider client={client}>
        <ConversationEventsProvider conversation={conversation}>
          <span>loaded</span>
        </ConversationEventsProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  )
  await waitFor(() => expect(streams).toHaveLength(1))
  act(() =>
    streams[0].onmessage?.({
      data: JSON.stringify({
        id: crypto.randomUUID(),
        cursor: 7,
        session_id: conversation,
        task_id: null,
        attempt_id: null,
        type: 'interaction/opened',
        kind: 'interaction',
        payload: { interaction_id: pending },
        created_at: '2026-12-15T11:00:00Z',
      }),
    }),
  )
  expect(client.getQueryState(view)?.isInvalidated).toBe(true)
  expect(client.getQueryState(review)?.isInvalidated).toBe(true)
  expect(client.getQueryState(unrelated)?.isInvalidated).toBe(false)
  act(() => {
    streams[0].dispatchEvent(new Event('access-changed'))
  })
  await ui.findByText('连接断了，正在重连')
  expect(ui.queryByText('loaded')).toBeNull()
  expect(client.getQueryData(review)).toBeUndefined()
  expect(client.getQueryData(unrelated)).toBe('test')
  await ui.findByText('loaded', {}, { timeout: 3200 })
  expect(streams[1].url).toContain('after=0&access_revision=' + 'b'.repeat(64))
  expect(fetcher.mock.calls.every(([, init]) => (init.method ?? 'GET') === 'GET')).toBe(true)
})

it.each(['gap', 'rebound', 'foreign', 'unlinked'])(
  'recovers only the authorized snapshot after a %s frame',
  async (reason) => {
    const conversation = crypto.randomUUID()
    const item = (cursor: number, previous: number) => ({
      id: crypto.randomUUID(),
      session_id: conversation,
      kind: 'turn',
      task_id: null,
      attempt_id: null,
      type: 'turn/accepted',
      payload: { request_id: 'one', turn: { id: 't1' } },
      cursor,
      previous_visible_cursor: previous,
      created_at: '2026-12-15T10:00:00Z',
    })
    const first = item(2, 0)
    const second = item(8, 2)
    const third = item(11, 8)
    const fourth = item(16, 11)
    let reads = 0
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      expect(init?.method ?? 'GET').toBe('GET')
      expect(url).not.toContain('after=')
      reads++
      return Response.json({
        access_revision: 'f'.repeat(64),
        linked_cursors: true,
        events: reads === 1 ? [first] : [fourth, third, second, first, second],
        next_cursor: reads === 1 ? 2 : 16,
      })
    })
    vi.stubGlobal('fetch', fetcher)
    vi.stubGlobal('EventSource', FakeSource)
    function Timeline() {
      const { events } = useConversationEvents()
      return <p>{events.map((e) => e.cursor).join(',')}</p>
    }
    const ui = render(
      <ConversationEventsProvider conversation={conversation}>
        <Timeline />
      </ConversationEventsProvider>,
    )
    await ui.findByText('2')
    const old = streams[0]
    act(() => {
      old.onmessage?.({ data: JSON.stringify(second) })
      old.onmessage?.({ data: JSON.stringify(second) })
    })
    await ui.findByText('2,8')
    expect(reads).toBe(1)
    const bad =
      reason === 'gap'
        ? fourth
        : reason === 'foreign'
          ? { ...third, session_id: crypto.randomUUID() }
          : reason === 'rebound'
            ? { ...second, payload: { ...second.payload, turn: { id: 'other' } } }
            : { ...third, previous_visible_cursor: undefined }
    act(() => {
      old.onmessage?.({ data: JSON.stringify(bad) })
      old.onmessage?.({ data: JSON.stringify(item(19, 16)) })
    })
    expect(old.close).toHaveBeenCalledTimes(1)
    await ui.findByText('2,8,11,16')
    expect(streams[1].url).toContain('after=16')
    expect(reads).toBe(2)
  },
)
