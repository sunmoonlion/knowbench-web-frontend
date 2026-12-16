import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, expect, it, vi } from 'vitest'

import { ChangesPanel } from '@/components/workbench/changes-panel'
import { WorkbenchProvider } from '@/lib/workbench/context'
import messages from '@/messages/zh-CN.json'

const session = crypto.randomUUID()
const eventId = crypto.randomUUID()
const request = crypto.randomUUID()
const before = 'a'.repeat(40)
const after = 'b'.repeat(40)
const origin = {
  session,
  eventId,
  request,
  thread: 'thread',
  turn: 'original',
  index: 1,
  finished: true,
  at: '2026-12-16T00:00:00Z',
  cursor: 8,
  task: null,
  attempt: null,
}
const files = [
  {
    path: '/case/note.txt',
    how: 'update' as const,
    added: 1,
    removed: 1,
    diffs: [{ diff: '@@ -1 +1 @@\n-old\n+new\n', origin }],
  },
]

afterEach(() => vi.unstubAllGlobals())

function panel(extra: Record<string, unknown> = {}) {
  const target = vi.fn()
  const read = vi.fn(async () =>
    Response.json({
      session_id: session,
      source_id: eventId,
      thread_id: 'thread',
      turn_id: 'original',
      versions: [{ index: 1, before, after }],
      ...extra,
    }),
  )
  vi.stubGlobal('fetch', read)
  render(
    <NextIntlClientProvider locale="zh-CN" messages={messages}>
      <QueryClientProvider client={new QueryClient()}>
        <WorkbenchProvider
          csrfToken="fixture"
          locale="zh-CN"
          user={{ actorId: 'owner', name: 'user', email: null }}
        >
          <ChangesPanel files={files} directory="/case" onReturn={target} />
        </WorkbenchProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  )
  expect(read).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('note.txt'))
  return { read, target }
}

it('loads original content versions only on expansion and returns to the source question', async () => {
  const { read, target } = panel()
  expect(await screen.findByText(before)).toBeVisible()
  expect(screen.getByText(after)).toBeVisible()
  expect(screen.queryByText(/缺少写入前后版本/)).toBeNull()
  expect(read).toHaveBeenCalledOnce()
  expect(read).toHaveBeenCalledWith(
    '/api/workbench/sessions/' + session + '/events/' + eventId + '/file-versions',
    expect.objectContaining({ cache: 'no-store' }),
  )
  fireEvent.click(screen.getByText('回到原消息'))
  expect(target).toHaveBeenCalledWith('turn-' + request)
})

it.each([
  { session_id: crypto.randomUUID() },
  { source_id: crypto.randomUUID() },
  { thread_id: 'another' },
  { turn_id: 'another' },
  { versions: [{ index: 0, before, after }] },
  {
    versions: [
      { index: 1, before, after },
      { index: 1, before, after },
    ],
  },
  { versions: [{ index: 1, before, after: 'invalid' }] },
])('does not borrow incomplete or mismatched versions %j', async (extra) => {
  const { read } = panel(extra)
  await waitFor(() => expect(read).toHaveBeenCalledOnce())
  expect(await screen.findByText(/缺少写入前后版本/)).toBeVisible()
  expect(screen.queryByText(before)).toBeNull()
})

it('opens a report on exactly this change without sending its path', async () => {
  const { read } = panel()
  expect(await screen.findByText(before)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: '报告问题' }))
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
  expect(read).toHaveBeenLastCalledWith(
    '/api/workbench/issues?request_id=' + request + '&file_event_id=' + eventId + '&file_index=1',
    expect.objectContaining({ cache: 'no-store' }),
  )
})
