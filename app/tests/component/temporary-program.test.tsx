import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, expect, it, vi } from 'vitest'
import { ConversationMarkdown } from '@/components/workbench/temporary-program'
import { WorkbenchProvider } from '@/lib/workbench/context'
import { commandStep } from '@/lib/workbench/items'
import { conversationEventSchema } from '@/contracts/workbench-v2'
import { thread } from '@/features/chat/model/thread'
import { timeline } from '@/lib/workbench/timeline'
import messages from '@/messages/zh-CN.json'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('reviews only the selected Python block locally and forgets it on account change', async () => {
  const send = vi.fn()
  vi.stubGlobal('fetch', send)
  const client = new QueryClient()
  const sample = [
    '`python`',
    '```sh',
    'python app.py',
    '```',
    '```python',
    'print(1)',
    '```',
    '```py',
    'print("甲<2 &&")',
    '```',
  ].join('\n')
  function page(actorId: string, personal = true) {
    return (
      <NextIntlClientProvider messages={messages} locale="zh-CN">
        <QueryClientProvider client={client}>
          <WorkbenchProvider
            user={{ actorId, name: 'A', email: null }}
            csrfToken="test"
            locale="zh-CN"
          >
            <ConversationMarkdown personal={personal}>{sample}</ConversationMarkdown>
          </WorkbenchProvider>
        </QueryClientProvider>
      </NextIntlClientProvider>
    )
  }
  const { rerender } = render(page('first', false))
  const t = messages.temporaryProgram
  expect(screen.queryByText(t.open)).toBeNull()
  rerender(page('first'))
  const buttons = screen.getAllByRole('button', { name: t.open })
  expect(buttons).toHaveLength(2)
  fireEvent.click(buttons[1])
  const code = await screen.findByLabelText(t.code, {}, { timeout: 5000 })
  expect(code).toHaveValue('print("甲<2 &&")\n')
  fireEvent.change(code, { target: { value: ' ' } })
  expect(screen.getByRole('button', { name: t.next })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: t.cancel }))
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.click(buttons[0])
  expect(await screen.findByLabelText(t.code)).toHaveValue('print(1)\n')
  rerender(page('other'))
  rerender(page('first'))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(send).not.toHaveBeenCalled()
})

const item = {
  id: 'test',
  type: 'commandExecution',
  status: 'completed',
  exitCode: 0,
  command: "python3 - <<'PY'\nprint(42)\nPY",
  aggregatedOutput: 'secret',
}

it('only offers verbatim code from a successful literal Python command', () => {
  const step = (data: object) => commandStep({ ...item, ...data }, false, true).python
  expect(step({})).toBe('print(42)\n')
  expect(step({ command: "python -c 'print(42)'" })).toBe('print(42)')
  expect(commandStep(item, true, true).python).toBeUndefined()
  expect(commandStep(item, false).python).toBeUndefined()
  for (const change of [
    { exitCode: 1 },
    { status: 'failed' },
    { commandActions: [{ command: 'python' }] },
    { command: item.command + '\necho nope\nPY' },
    { command: 'python - <<PY\nprint($HOME)\nPY' },
    { command: "python -c 'print(1)' && echo done" },
    { command: 'cat x.py' },
  ])
    expect(step(change)).toBeUndefined()
})

it('both views exclude incomplete and formal turns even when a message lacks a task number', () => {
  const event = (type: string, payload: object, cursor: number) =>
    conversationEventSchema.parse({
      id: crypto.randomUUID(),
      session_id: '00000000-0000-4000-8000-000000000000',
      cursor,
      kind: 'native',
      type,
      payload,
      task_id: null,
      attempt_id: null,
      created_at: '2026-12-21T00:00:00Z',
    })
  const ids = { threadId: 'th', turnId: 'one' }
  const events = [
    event('turn/requested', { request_id: 'first', text: 'check' }, 1),
    event('turn/accepted', { ...ids, request_id: 'first' }, 2),
    event('item/completed', { ...ids, item }, 3),
    event(
      'item/completed',
      { ...ids, item: { id: 'answer', type: 'agentMessage', text: 'example' } },
      4,
    ),
    event('turn/completed', { ...ids, turn: { id: 'one', status: 'completed' } }, 5),
  ]
  function check(rows: typeof events, yes: boolean) {
    const chat = thread(rows)[0]
    expect(chat.answer?.personal).toBe(yes)
    const code = yes ? 'print(42)\n' : undefined
    expect(chat.steps[0]).toMatchObject({ python: code })
    const work = timeline(rows).entries
    expect(work.find((e) => e.kind === 'model')).toMatchObject({ personal: yes })
    expect(work.find((e) => e.kind === 'phase')?.steps[0]).toMatchObject({ python: code })
  }
  check(events, true)
  check(events.slice(0, -1), false)
  check(
    events.map((e) => (e.cursor === 2 ? { ...e, task_id: crypto.randomUUID() } : e)),
    false,
  )
  check([...events, events[4]], false)
})
