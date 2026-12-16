import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, expect, it, vi } from 'vitest'
import { ChildHandoffs } from '@/features/expert/ui/child-handoffs'
import { WorkbenchProvider } from '@/lib/workbench/context'
import * as api from '@/features/expert/api/handoffs'
import messages from '@/messages/zh-CN.json'

afterEach(() => vi.restoreAllMocks())
it('shows the returned version without output access or disposition and clears it on loss of access', async () => {
  const id = '61023ed4-24b5-414e-928f-43074ddf28b6'
  const request = {
    role: ['review'],
    attempt_id: id,
    version: 1,
  }
  const read = vi.spyOn(api, 'readHandoffs').mockResolvedValue({
    parents: [
      {
        parent_call_id: id,
        missing: [],
        children: [
          {
            child_call_id: id,
            state: 'COMPLETED',
            rounds: [
              {
                request,
                late: [],
                receipts: [
                  {
                    state: 'COMPLETED',
                    artifacts: [{ id, version: 2, digest: 'recorded-digest' }],
                    executor: {},
                    cost: null,
                    cost_pending: true,
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  })
  const cache = new QueryClient()
  const component = (actorId: string) => (
    <NextIntlClientProvider locale="zh-CN" messages={messages} timeZone="Asia/Shanghai">
      <QueryClientProvider client={cache}>
        <WorkbenchProvider
          csrfToken="fixture"
          locale="zh-CN"
          user={{ actorId, name: 'user', email: null }}
        >
          <ChildHandoffs task={id} />
        </WorkbenchProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>
  )
  const { rerender } = render(component(id))
  fireEvent.click(screen.getByText(messages.formalIntake.handoffTitle))
  fireEvent.click(await screen.findByText('第 1 次 · 方法 v1'))
  expect(screen.getByText('recorded-digest')).toBeVisible()
  expect(screen.getByText(/费用待核/)).toBeVisible()
  expect(screen.queryByRole('combobox')).toBeNull()
  expect(screen.getAllByRole('button')).toHaveLength(1)
  read.mockRejectedValueOnce(new Error('denied'))
  fireEvent.click(screen.getByText(messages.formalIntake.handoffRefresh))
  await screen.findByRole('alert')
  expect(screen.queryByText('recorded-digest')).toBeNull()
  fireEvent.click(screen.getByText(messages.formalIntake.handoffRefresh))
  await screen.findByText('recorded-digest')
  read.mockResolvedValue({ parents: [] })
  rerender(component('other'))
  expect(screen.queryByText('recorded-digest')).toBeNull()
  expect(await screen.findByText(messages.formalIntake.handoffEmpty)).toBeVisible()
  expect(read).toHaveBeenCalledTimes(4)
})
