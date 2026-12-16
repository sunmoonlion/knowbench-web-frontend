import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, expect, it, vi } from 'vitest'
import { WorkbenchProvider } from '@/lib/workbench/context'
import { ResourceHistory } from '@/features/methods/ui/resource-history'
import { MethodSkillCenterSection } from '@/features/methods'
import * as registry from '@/lib/workbench/method-skill-center'
import * as api from '@/lib/workbench/resource-history'
import zh from '@/messages/zh-CN.json'

const owner = crypto.randomUUID(),
  task = crypto.randomUUID(),
  record = crypto.randomUUID()
const t = zh.resourceHistory
const item: api.UsageRecord = {
  record_id: record,
  session_id: crypto.randomUUID(),
  task_id: task,
  attempt_id: crypto.randomUUID(),
  at: '2026-12-15T12:00:00Z',
  scene: 'expert',
  mode: 'codex',
  resource: 'mcp',
  status: 'unknown',
  name: 'Office',
  action: 'send',
  account: 'sample',
  asset_id: null,
  version: '5',
  method_id: null,
  step: 'send-notice',
  amount: null,
  currency: null,
  fee: 'unconfirmed',
  revision: 4,
  hidden: false,
  group_size: 1,
}
const page = {
  items: [item],
  as_of: item.at,
  cursor: null,
  total: 1,
  visible: 1,
  matched: 1,
  groups: 1,
}
const detail: api.UsageDetail = {
  ...item,
  project_id: crypto.randomUUID(),
  environment_id: null,
  control: 'WAITING',
  role: null,
  turn_id: 'turn-1',
  model: null,
  duration_ms: null,
  purpose: 'report',
  effect: 'send',
  evidence: null,
  reference: null,
  approval_id: null,
  authorization_id: null,
  authorization_revision: 1,
  authority: 'selection',
  decision: 'answered',
  current: 'withdrawn',
  native: 'unknown',
  cost_receipts: [],
  input_count: 1,
  output_count: null,
  delivery: null,
  cancel_pending: true,
  reason: null,
}
function fixture() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  function renderForOwner(actorId = owner, center = false) {
    return (
      <QueryClientProvider client={client}>
        <NextIntlClientProvider locale="zh-CN" messages={zh} timeZone="UTC">
          <WorkbenchProvider
            user={{ actorId, name: 'user', email: null }}
            csrfToken="csrf"
            locale="zh-CN"
          >
            {center ? <MethodSkillCenterSection /> : <ResourceHistory owner={actorId} />}
          </WorkbenchProvider>
        </NextIntlClientProvider>
      </QueryClientProvider>
    )
  }
  return renderForOwner
}
afterEach(() => vi.restoreAllMocks())
async function click(name: string) {
  fireEvent.click(await screen.findByRole('button', { name }))
}

it('keeps filters across views, expands the pinned task and distinguishes unknown from successful', async () => {
  const search = vi.spyOn(api, 'usagePage').mockResolvedValue(page)
  vi.spyOn(api, 'usageDetail').mockResolvedValue(detail)
  render(fixture()())
  await click(t.filter)
  fireEvent.change(screen.getByLabelText(t.field.status), { target: { value: 'unknown' } })
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'send' } })
  fireEvent.submit(screen.getByRole('searchbox').closest('form')!)
  await click(t.task)
  await click(t.expand)
  await waitFor(() =>
    expect(search).toHaveBeenLastCalledWith(
      expect.objectContaining({
        term: 'send',
        status: 'unknown',
        task_id: task,
        as_of: item.at,
        group: 'time',
      }),
      'csrf',
    ),
  )
  await click(t.detail)
  expect(await screen.findByText(t.cancelPending)).toBeVisible()
  fireEvent.click(screen.getByText(t.basis))
  expect(screen.getByText(t.current.withdrawn)).toBeVisible()
  expect(screen.getByText(t.decision.answered)).toBeVisible()
  expect(screen.getByRole('link', { name: t.origin })).toHaveAttribute(
    'href',
    expect.stringContaining('commission=' + task),
  )
  expect(screen.queryByText(t.status.succeeded, { selector: 'article span' })).toBeNull()
  expect(screen.getAllByText(t.status.unknown, { selector: 'article span' })).toHaveLength(2)
})
it('reuses the exact operation after a lost response without changing the evidence', async () => {
  vi.spyOn(api, 'usagePage').mockResolvedValue(page)
  vi.spyOn(api, 'usageDetail').mockResolvedValue(detail)
  const save = vi
    .spyOn(api, 'changeVisibility')
    .mockRejectedValueOnce(new Error('offline'))
    .mockImplementation(async (id, request) => ({
      ...request,
      record_id: id,
      revision: 5,
      decided_at: item.at,
    }))
  render(fixture()())
  await click(t.detail)
  await click(t.hide)
  await click(t.retry)
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2))
  expect(save.mock.calls[0]).toEqual(save.mock.calls[1])
  expect(save.mock.calls[0]).toEqual([
    record,
    expect.objectContaining({ hidden: true, revision: 4 }),
    'csrf',
  ])
})
it('drops detail, previous pages and return targets on account changes', async () => {
  const wrapper = fixture()
  vi.spyOn(registry, 'methodSkillCenterInventory').mockResolvedValue({
    installed: [],
    formal: [],
    native: [],
  })
  const lookup = vi
    .spyOn(api, 'usagePage')
    .mockResolvedValueOnce({ ...page, cursor: 'a' })
    .mockResolvedValueOnce(page)
    .mockResolvedValue({ ...page, items: [], total: 0 })
  vi.spyOn(api, 'usageDetail').mockResolvedValue(detail)
  const view = render(wrapper(owner, true))
  await click(zh.methodSkillCenter.tabs.usage)
  await click(t.next)
  await click(t.detail)
  await screen.findByText(t.cancelPending)
  view.rerender(wrapper(crypto.randomUUID(), true))
  expect(screen.queryByText(t.cancelPending)).toBeNull()
  expect(screen.queryByText('sample')).toBeNull()
  await click(zh.methodSkillCenter.tabs.usage)
  expect(await screen.findByText(t.empty)).toBeVisible()
  expect(lookup.mock.calls.at(-1)?.[0].cursor).toBeUndefined()
})
