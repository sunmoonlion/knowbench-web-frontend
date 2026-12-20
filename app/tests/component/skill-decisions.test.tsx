import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { expect, it, vi } from 'vitest'
import { SkillNotice } from '@/features/methods/ui/skill-decisions'
import { WorkbenchProvider } from '@/lib/workbench/context'
import zh from '@/messages/zh-CN.json'

it('distinguishes the pinned step and original approval from the latest call result', () => {
  const t = zh.skillVersions
  const step = {
    asset_id: crypto.randomUUID(),
    task_id: crypto.randomUUID(),
    session_id: crypto.randomUUID(),
    version: 'v2',
    step: '分仓 / 履约核对',
    call_id: null,
    status: 'pinned',
  }
  const call = {
    ...step,
    step: 'direct',
    call_id: crypto.randomUUID(),
    status: 'awaiting_approval',
  }
  const saved = {
    operation_id: crypto.randomUUID(),
    action: 'disable' as const,
    installation_id: crypto.randomUUID(),
    asset_id: crypto.randomUUID(),
    previous_id: crypto.randomUUID(),
    revision: 3,
    changed_at: '2026-12-21T05:00:00Z',
    uses: [step, call],
    current_uses: [{ ...call, status: 'not_dispatched' }],
  }
  const view = (receipt: Omit<typeof saved, 'action'> & { action: 'disable' | 'enable' }) => (
    <NextIntlClientProvider locale="zh-CN" messages={zh} timeZone="UTC">
      <QueryClientProvider client={new QueryClient()}>
        <WorkbenchProvider csrfToken="csrf" locale="zh-CN">
          <SkillNotice saved={receipt} finished={vi.fn()} />
        </WorkbenchProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>
  )
  const { rerender } = render(view(saved))
  expect(screen.getByText(t.atDecision)).toBeVisible()
  expect(screen.getByText(t.currentCalls)).toBeVisible()
  const [planned, approval, result] = screen.getAllByRole('listitem')
  expect(planned).toHaveTextContent(step.step)
  expect(planned).toHaveTextContent(t.progress.pinned)
  expect(approval).toHaveTextContent(t.direct)
  expect(approval).toHaveTextContent(t.progress.awaiting_approval)
  expect(result).toHaveTextContent(t.progress.not_dispatched)
  for (const entry of [approval, result]) expect(entry).toHaveTextContent(call.call_id.slice(0, 8))

  rerender(
    view({
      ...saved,
      action: 'enable',
      uses: [{ ...step, status: 'review_required' }],
      current_uses: [],
    }),
  )
  expect(screen.getByText(t.enabledScope)).toBeVisible()
  expect(screen.getByRole('listitem')).toHaveTextContent(t.progress.review_required)
  expect(screen.queryByText(t.inflight)).not.toBeInTheDocument()
  expect(screen.queryByText(t.currentCalls)).not.toBeInTheDocument()
})
