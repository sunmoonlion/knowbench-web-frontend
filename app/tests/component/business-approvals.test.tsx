import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, expect, it, vi } from 'vitest'
import { BusinessApprovals } from '@/features/expert/ui/business-approvals'
import { ExecutionPreview } from '@/features/expert/ui/formal-expert-execution-preview'
import { WorkbenchProvider } from '@/lib/workbench/context'
import messages from '@/messages/zh-CN.json'

const task = 'd8b1f128-a682-40fe-8640-1fedca2b1bdd'
const t = messages.formalIntake
const review = (s: string) => 'sha256:' + s.repeat(64)
function mount(children: React.ReactNode, actorId = 'A') {
  return render(
    <NextIntlClientProvider locale="zh-CN" messages={messages} timeZone="Asia/Shanghai">
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <WorkbenchProvider
          csrfToken="csrf-for-test"
          locale="zh-CN"
          user={{ actorId, name: 'test', email: null }}
        >
          {children}
        </WorkbenchProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  )
}
afterEach(() => {
  vi.unstubAllGlobals()
  sessionStorage.clear()
})

function step(title: string, scope: string, action: string, eligible = true) {
  return {
    resource_id: review(scope),
    title,
    path: [title],
    human_role: 'not_required',
    ai_role: 'not_required',
    kind: 'mcp',
    reference: { method_id: task, version: 1, digest: review('9') },
    account: '测试账号',
    permissions: [{ operations: ['read'], destination: '测试库', fields: ['id'], purpose: '核对' }],
    from_outputs: {},
    quote: { maximum: '0', currency: 'CNY' },
    approval_arguments: { id: title },
    business_approval: {
      action_id: review(action),
      scope_id: review(scope),
      reason: eligible ? 'eligible' : 'per_action',
      operation: 'read',
      effect: 'read',
    },
  }
}

it('勾选仅限本人的本单和可选范围，换序后保留原项，实际提交新版本的动作标识', async () => {
  let revision = 1
  let steps = [step('甲', '1', 'a'), step('乙', '2', 'b'), step('丙', '3', 'c', false)]
  const submissions: unknown[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit = {}) => {
      if (input.endsWith('/execution')) {
        submissions.push(JSON.parse(String(init.body)))
        return Response.json({ task_id: task })
      }
      return Response.json({
        revision,
        task_id: task,
        dispatch_gap: null,
        preview_digest: review('4'),
        resource_hours: 24,
        currency: 'CNY',
        estimated_maximum: '0',
        issues: [],
        steps,
      })
    }),
  )
  async function open(actor = 'A') {
    const view = mount(
      <ExecutionPreview task={task} revision={revision} onConfirmed={() => undefined} />,
      actor,
    )
    fireEvent.click(screen.getByText(t.checkExecution))
    await screen.findByText(t.canApprove)
    return view
  }
  let view = await open()
  expect(screen.getAllByRole('checkbox')).toHaveLength(2)
  expect(screen.getByRole('checkbox', { name: /甲/ })).not.toBeChecked()
  fireEvent.click(screen.getByText(t.selectAvailable))
  fireEvent.click(screen.getByRole('checkbox', { name: /乙/ }))
  view.unmount()
  view = await open('B')
  expect(screen.getByRole('checkbox', { name: /甲/ })).not.toBeChecked()
  view.unmount()
  revision = 2
  steps = [step('乙', '2', 'c'), step('丁', '3', 'd'), step('甲', '1', 'e')]
  view = await open()
  expect(screen.getByRole('checkbox', { name: /甲/ })).toBeChecked()
  expect(screen.getByRole('checkbox', { name: /乙/ })).not.toBeChecked()
  expect(screen.getByRole('checkbox', { name: /丁/ })).not.toBeChecked()
  fireEvent.click(screen.getByText(t.clearAvailable))
  view.unmount()
  view = await open()
  expect(screen.getByRole('checkbox', { name: /甲/ })).not.toBeChecked()
  fireEvent.click(screen.getByText(t.selectAvailable))
  view.unmount()
  revision = 3
  steps = [step('甲', '5', 'a'), step('丁', '3', 'f'), step('乙', '2', 'c', false)]
  await open()
  expect(screen.getByText(t.selectionChanged)).toBeVisible()
  expect(screen.getByRole('checkbox', { name: /甲/ })).not.toBeChecked()
  expect(screen.getByRole('checkbox', { name: /丁/ })).toBeChecked()
  fireEvent.click(screen.getByRole('button', { name: t.confirmExecution }))
  await waitFor(() =>
    expect(submissions).toEqual([
      {
        revision: 3,
        preview_digest: review('4'),
        resources: ['5', '3', '2'].map((v) => ({ scope_id: review(v) })),
        approved_actions: [review('f')],
      },
    ]),
  )
})

it('撤销只提交刚预览的原决定。取消无写入，断线重试沿用原申请，显示实际结果和已派发原因', async () => {
  const tx = messages.businessApprovals
  const items = ['甲', '乙'].map((title, index) => ({
    title,
    path: [title],
    operation: 'read',
    decision_id: String(index).repeat(64),
    call_id: null,
    status: 'approved',
    withdrawn: false,
  }))
  const confirmation = {
    request_id: task,
    snapshot: 'f'.repeat(64),
    revision: 2,
    decision_ids: items.map((r) => r.decision_id),
    preview_digest: review('3'),
  }
  const writes: unknown[] = []
  const requests: unknown[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit = {}) => {
      if (input.endsWith('withdrawal-preview')) {
        const choice = JSON.parse(String(init.body))
        requests.push(choice)
        return Response.json({
          items: choice.decision_ids ? items.slice(0, 1) : items,
          excluded: [],
          completed: 5,
          in_progress: 2,
          unknown: 1,
          confirmation: {
            ...confirmation,
            decision_ids: choice.decision_ids ?? confirmation.decision_ids,
          },
        })
      }
      if (input.endsWith('withdrawal')) {
        writes.push(JSON.parse(String(init.body)))
        if (writes.length === 1) throw new Error('offline')
        return Response.json({
          ...confirmation,
          revoked_count: 1,
          results: [
            { decision_id: items[0].decision_id, revoked: true, status: 'withdrawn' },
            { decision_id: items[1].decision_id, revoked: false, status: 'dispatching' },
          ],
        })
      }
      return Response.json({
        items:
          writes.length >= 2
            ? [
                { ...items[0], status: 'revoked', withdrawn: true },
                { ...items[1], status: 'dispatching' },
              ]
            : items,
      })
    }),
  )
  mount(<BusinessApprovals task={task} session={task} live={false} />)
  fireEvent.click((await screen.findAllByText(tx.one))[0])
  fireEvent.click(await screen.findByText(tx.cancel))
  await waitFor(() => expect(screen.queryByText(tx.cancel)).toBeNull())
  expect(writes).toEqual([])
  fireEvent.click(screen.getByRole('checkbox', { name: /甲/ }))
  fireEvent.click(screen.getByRole('button', { name: /撤销所选提前批准/ }))
  fireEvent.click(await screen.findByText(tx.cancel))
  await waitFor(() => expect(screen.queryByText(tx.cancel)).toBeNull())
  fireEvent.click(screen.getByText(tx.all))
  fireEvent.click(await screen.findByText(tx.confirm))
  fireEvent.click(await screen.findByText(tx.retryReceipt))
  expect(await screen.findByText('本次实际撤销 1 项。')).toBeVisible()
  expect(screen.getByText(/乙.*已开始派发/)).toBeVisible()
  expect(screen.getByText(tx.state.revoked)).toBeVisible()
  const single = { scope: 'selected', decision_ids: [items[0].decision_id] }
  expect(requests).toEqual([single, single, { scope: 'remaining' }])
  expect(writes).toEqual([confirmation, confirmation])
})

it.each([7, 0])('逐项核对八项预览，实际撤销 %i 项', async (total) => {
  const tx = messages.businessApprovals
  const items = Array.from({ length: 8 }, (_, index) => ({
    title: '读取' + index,
    path: ['read' + index],
    operation: 'read',
    decision_id: String(index).repeat(64),
    call_id: null,
    status: 'approved',
    withdrawn: false,
  }))
  const confirmation = {
    request_id: task,
    snapshot: 'f'.repeat(64),
    revision: 4,
    decision_ids: items.map((r) => r.decision_id),
    preview_digest: review('2'),
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      if (input.endsWith('withdrawal-preview'))
        return Response.json({
          items,
          excluded: [],
          completed: 5,
          in_progress: 2,
          unknown: 0,
          confirmation,
        })
      if (input.endsWith('withdrawal'))
        return Response.json({
          ...confirmation,
          revoked_count: total,
          results: items.map((row, i) => ({
            decision_id: row.decision_id,
            status: i < total ? 'withdrawn' : 'dispatching',
            revoked: i < total,
          })),
        })
      return Response.json({ items })
    }),
  )
  mount(<BusinessApprovals task={task} session={task} live={false} />)
  fireEvent.click(await screen.findByText(tx.all))
  expect(await screen.findByText(/可撤销 8 项/)).toBeVisible()
  expect(screen.getByText(/已完成 5 项、正在派发 2 项/)).toBeVisible()
  fireEvent.click(screen.getByText(tx.confirm))
  expect(await screen.findByText('本次实际撤销 ' + total + ' 项。')).toBeVisible()
  expect(screen.getAllByText(/读取.*已开始派发/)).toHaveLength(8 - total)
})

it('逐项授权从空选开始，期限随选择保存，提前批准、取消和换版均不扩大范围', async () => {
  let steps = [step('甲', '1', 'a'), step('乙', '2', 'b')]
  let revision = 1
  const sent: Record<string, unknown>[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit = {}) => {
      if (input.endsWith('/execution')) {
        sent.push(JSON.parse(String(init.body)))
        return Response.json({ task_id: task })
      }
      return Response.json({
        revision,
        task_id: task,
        resource_hours: 24,
        dispatch_gap: null,
        preview_digest: review('7'),
        currency: 'CNY',
        estimated_maximum: '0',
        issues: [],
        steps,
      })
    }),
  )
  async function open() {
    const view = mount(<ExecutionPreview task={task} revision={revision} onConfirmed={() => {}} />)
    fireEvent.click(screen.getByText(t.checkExecution))
    await screen.findByText(t.resourcesTitle)
    return view
  }
  const start = () => screen.getByRole('button', { name: t.confirmExecution })
  const edit = () => {
    fireEvent.click(screen.getByText(t.resourcesAdvanced))
    fireEvent.click(screen.getByText(t.resourcesEdit))
  }
  let view = await open()
  expect(start()).toBeEnabled()
  const approved = screen.getByRole('checkbox', { name: /甲/ })
  fireEvent.click(approved)
  edit()
  expect(start()).toBeDisabled()
  const choices = screen.getAllByRole('checkbox')
  expect(choices[0]).not.toBeChecked()
  expect(choices[1]).not.toBeChecked()
  fireEvent.click(screen.getByText(t.resourcesAll))
  fireEvent.change(screen.getAllByRole('combobox')[0], { target: { value: 'minutes' } })
  fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '30' } })
  fireEvent.click(screen.getByText(t.resourcesNone))
  expect(approved).toBeChecked()
  fireEvent.click(screen.getByText(t.resourcesKeep))
  expect(start()).toBeDisabled()
  view.unmount()
  view = await open()
  expect(start()).toBeDisabled()
  edit()
  fireEvent.click(screen.getByText(t.resourcesAll))
  expect(screen.getByRole('spinbutton')).toHaveValue(30)
  fireEvent.click(screen.getByText(t.resourcesCancel))
  expect(start()).toBeDisabled()
  fireEvent.click(screen.getByText(t.resourcesEdit))
  fireEvent.click(screen.getByText(t.resourcesAll))
  fireEvent.click(screen.getByText(t.resourcesKeep))
  expect(start()).toBeEnabled()
  expect(sent).toHaveLength(0)
  view.unmount()
  revision = 2
  steps = [step('丙', '3', 'd'), step('甲', '1', 'e')]
  await open()
  expect(start()).toBeDisabled()
  expect(screen.getByText(t.resourcesChanged)).toBeVisible()
  edit()
  fireEvent.click(screen.getByText(t.resourcesAll))
  fireEvent.click(screen.getByText(t.resourcesKeep))
  fireEvent.click(start())
  await waitFor(() =>
    expect(sent).toEqual([
      {
        revision,
        preview_digest: review('7'),
        resources: [{ scope_id: review('3') }, { scope_id: review('1'), minutes: 30 }],
        approved_actions: [review('e')],
      },
    ]),
  )
})
