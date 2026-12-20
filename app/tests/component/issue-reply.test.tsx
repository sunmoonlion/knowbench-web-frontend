import { fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react'
import { afterEach, it, expect, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import messages from '@/messages/zh-CN.json'
import { NextIntlClientProvider } from 'next-intl'
import { ReportRuntimeIssue } from '@/components/workbench/report-runtime-issue'
import type { ExecutionSummary } from '@/components/issue-evidence/contract'
import * as service from '@/lib/workbench/runtime-issues'
vi.mock('@/lib/workbench/context', () => ({
  useWorkbench: () => ({ locale: 'zh-CN', csrfToken: 'test', user: { actorId: 'user' } }),
}))
vi.mock('@/lib/workbench/runtime-issues', async (original) => ({
  ...(await original<typeof service>()),
  readIssue: vi.fn(),
  readPreview: vi.fn(),
  submitAnswer: vi.fn(),
  submitReport: vi.fn(),
  recoverIssue: vi.fn(),
}))
const request = crypto.randomUUID()
const issue = crypto.randomUUID()
const evidence = crypto.randomUUID()
const item: service.ReportItem = {
  issue_id: issue,
  claimed: true,
  category: 'progress',
  received_at: '2026-12-15T16:00:00Z',
}
const ask: service.Status['feedback'][number] = {
  revision: 3,
  action: 'ask',
  at: item.received_at,
  evidence_id: evidence,
  message: '请核对回执',
  next_step: '回到原会话',
  piece: 'receipt',
  fragment: null,
  restricted: false,
  unavailable: false,
}
const status: service.Status = {
  issue_id: issue,
  revision: 3,
  available: true,
  closed: false,
  pending: evidence,
  feedback: [ask],
  preview: { dispatch: 'ready' },
  origin: null,
}
const draftKey = 'workbench:draft:user:issue:reply:' + issue + ':' + evidence
const click = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }))
const edit = async (label: RegExp, value: string) =>
  fireEvent.change(await screen.findByLabelText(label), { target: { value } })
async function open(execution?: ExecutionSummary, source: service.Source = { request }) {
  vi.mocked(service.readPreview).mockResolvedValue({
    snapshot: 'c'.repeat(64),
    status: 'queued',
    observed_at: item.received_at,
    items: execution ? [] : [item],
    execution,
  })
  render(
    <NextIntlClientProvider locale="zh-CN" messages={messages}>
      <QueryClientProvider client={new QueryClient()}>
        <ReportRuntimeIssue {...source} />
      </QueryClientProvider>
    </NextIntlClientProvider>,
  )
  await click(source.event ? '报告这次尝试' : '报告问题')
}
async function detail() {
  await open()
  fireEvent.click(await screen.findByRole('button', { name: /查看进度/ }))
}
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
  sessionStorage.clear()
})
it('预览与返回不发送，回包丢失只查原操作号', async () => {
  vi.mocked(service.submitReport).mockRejectedValue(new Error())
  vi.mocked(service.recoverIssue).mockResolvedValue(item)
  vi.mocked(service.readIssue).mockResolvedValue(status)
  await open()
  await edit(/补充说明/, '核对状态')
  await click('预览报告')
  await click('返回修改')
  expect(service.submitReport).not.toHaveBeenCalled()
  await click('预览报告')
  await click('确认提交')
  await screen.findByText('请核对回执')
  expect(service.submitReport).toHaveBeenCalledTimes(1)
  const [, source, body] = vi.mocked(service.submitReport).mock.calls[0]
  expect(source).toEqual({ request })
  expect(body.explanation).toBe('核对状态')
  expect(service.recoverIssue).toHaveBeenCalledWith(body.operation_id)
})
it('答复前发现改派时不上传文字，也不把旧草稿带入新请求', async () => {
  const newId = crypto.randomUUID()
  vi.mocked(service.readIssue)
    .mockResolvedValueOnce(status)
    .mockResolvedValue({
      ...status,
      pending: newId,
      revision: 5,
      feedback: [ask, { ...ask, evidence_id: newId, revision: 5 }],
    })
  await detail()
  await edit(/说明或原因/, '只供原经办查看')
  await click('预览补充')
  await click('确认补充')
  await screen.findByLabelText(/上次补证的本地草稿/)
  expect(((await screen.findByLabelText(/说明或原因/)) as HTMLTextAreaElement).value).toBe('')
  expect(sessionStorage.getItem(draftKey)).toBe('只供原经办查看')
  expect(service.submitAnswer).not.toHaveBeenCalled()
})
it('补证断线后仅在原请求和原答复均吻合时清草稿，重开不再次提交', async () => {
  const received: service.Status = {
    ...status,
    pending: null,
    revision: 4,
    feedback: [ask, { ...ask, revision: 4, action: 'answer', message: '确认收到' }],
  }
  vi.mocked(service.readIssue)
    .mockResolvedValueOnce(status)
    .mockResolvedValueOnce(status)
    .mockResolvedValue(received)
  vi.mocked(service.submitAnswer).mockRejectedValue(new Error())
  await detail()
  await edit(/说明或原因/, '确认收到')
  await click('预览补充')
  await click('确认补充')
  await screen.findByText('确认收到')
  await waitFor(() => expect(sessionStorage.getItem(draftKey)).toBeNull())
  cleanup()
  await detail()
  await screen.findByText('确认收到')
  expect(screen.queryByRole('textbox')).toBeNull()
  expect(service.submitAnswer).toHaveBeenCalledTimes(1)
})

it.each([true, false])('执行摘要默认不附送，确认时按选择提交 %s', async (include) => {
  vi.mocked(service.submitReport).mockRejectedValue(new Error())
  await open({
    approvals: [
      {
        kind: 'codex',
        requested_at: item.received_at,
        decision: 'declined',
        decided_at: item.received_at,
        started_at: null,
        sent_at: null,
        result: 'unknown',
        received_at: null,
        access: 'unverified',
        withdrawn_at: null,
      },
    ],
    duty: 'interactor',
    phase: null,
    definition_version: '1',
    role_version: '1',
    model: 'different',
    family: 'unknown',
    operations: 'reported',
    debit: 'unknown',
  })
  const box = await screen.findByRole('checkbox', { name: /执行摘要/ })
  expect(box).not.toBeChecked()
  expect(screen.getByText(/其他请求不在分享范围/)).toBeVisible()
  expect(screen.getByText(/Codex 执行许可/)).toBeVisible()
  if (include) fireEvent.click(box)
  await click('预览报告')
  expect(!!screen.queryByText('结果待核')).toBe(include)
  expect(service.submitReport).not.toHaveBeenCalled()
  if (include) {
    expect(screen.getByText('与预选不同')).toBeVisible()
    expect(box).toBeDisabled()
  } else expect(screen.queryByText('与预选不同')).toBeNull()
  await click('确认提交')
  const body = vi.mocked(service.submitReport).mock.calls[0][2]
  expect(body.include_execution).toBe(include ? true : undefined)
  expect(body).not.toHaveProperty('execution')
})

it('原步骤以所选开启事件预览、附送，关闭后草稿不会带到其他尝试', async () => {
  const task = crypto.randomUUID()
  const event = crypto.randomUUID()
  const selected = {
    number: 2,
    opened_at: item.received_at,
    member: 'separate',
    isolation: 'verified',
    comparison: 'different',
    operation: 'succeeded',
  } as const
  const summary: ExecutionSummary = {
    duty: 'reviewer',
    phase: 'blind',
    definition_version: '1',
    role_version: '1',
    model: 'matched',
    family: 'verified',
    operations: 'reported',
    debit: 'reported',
    selected,
  }
  vi.mocked(service.submitReport).mockRejectedValue(new Error())
  await open(summary, { task, event })
  expect(service.pathFor({ task, event })).toBe(
    '/api/workbench/issues?task_id=' + task + '&event_id=' + event,
  )
  expect(await screen.findByText('模型家族不同')).toBeVisible()
  expect(screen.getByText(/第 2 次/)).toBeVisible()
  expect(screen.getByText(/盲审/)).toBeVisible()
  expect(screen.getByText('本单另行指派的参与者')).toBeVisible()
  expect(screen.getByText('调用成功')).toBeVisible()
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '这次盲审进度不明确' } })
  await click('关闭并保留草稿')
  cleanup()
  await open(
    { ...summary, phase: 'comparison', selected: { ...selected, number: 3 } },
    { task, event: crypto.randomUUID() },
  )
  expect(await screen.findByRole('textbox')).toHaveValue('')
  cleanup()
  await open(summary, { task, event })
  expect(await screen.findByRole('textbox')).toHaveValue('这次盲审进度不明确')
  fireEvent.click(screen.getByRole('checkbox', { name: /执行摘要/ }))
  await click('预览报告')
  await click('确认提交')
  const [, source, body] = vi.mocked(service.submitReport).mock.calls[0]
  expect(source).toEqual({ task, event })
  expect(body.include_execution).toBe(true)
  expect(body).not.toHaveProperty('selected')
})

it.each([true, false])('程序回执按选择分享，提交只带预览指纹 %s', async (include) => {
  const program = {
    call_id: crypto.randomUUID(),
    version: 2,
    origin: 'direct',
    entry: 'cli',
    result: 'succeeded',
    python: '3.13.14',
  } as const
  vi.mocked(service.submitReport).mockRejectedValue(new Error())
  await open(
    {
      duty: 'program',
      phase: null,
      definition_version: null,
      role_version: null,
      model: 'not_required',
      family: 'not_required',
      operations: 'reported',
      debit: 'reported',
      program,
    },
    { task: crypto.randomUUID(), event: crypto.randomUUID() },
  )
  expect(await screen.findByText(program.call_id)).toBeVisible()
  expect(screen.getByText(/命令行 \(CLI\)/)).toBeVisible()
  expect(screen.getByText(/v2 · Python 3.13.14/)).toBeVisible()
  expect(screen.getByText(/不会提交程序正文或参数/)).toBeVisible()
  const checkbox = screen.getByRole('checkbox', { name: /执行摘要/ })
  expect(checkbox).not.toBeChecked()
  if (include) fireEvent.click(checkbox)
  await click('预览报告')
  await click('确认提交')
  const body = vi.mocked(service.submitReport).mock.calls[0][2]
  expect(body.include_execution).toBe(include ? true : undefined)
  expect(JSON.stringify(body)).not.toContain(program.call_id)
})

it('已绑定的程序仍显示本次尝试在等审批', async () => {
  await open(
    {
      duty: 'program',
      phase: null,
      definition_version: null,
      role_version: null,
      model: 'not_required',
      family: 'not_required',
      operations: 'unknown',
      debit: 'unknown',
      selected: {
        number: 1,
        opened_at: item.received_at,
        member: null,
        isolation: null,
        comparison: null,
        operation: 'awaiting_approval',
      },
      program: {
        call_id: crypto.randomUUID(),
        version: 2,
        origin: 'method',
        entry: 'script_file',
        result: 'not_sent',
        python: null,
      },
    },
    { task: crypto.randomUUID(), event: crypto.randomUUID() },
  )
  expect(await screen.findByText('待审批')).toBeVisible()
  expect(screen.getByText('尚未派发')).toBeVisible()
  expect(screen.queryByText('调用成功')).toBeNull()
})

it.each([true, false])('所选变更按本人选择附送。未取设备回执时保持待核 %s', async (include) => {
  const file = { event: crypto.randomUUID(), index: 0 }
  vi.mocked(service.submitReport).mockRejectedValue(new Error())
  await open(
    {
      duty: 'interactor',
      phase: null,
      definition_version: '1',
      role_version: '1',
      model: 'matched',
      family: 'unknown',
      operations: 'reported',
      debit: 'unknown',
      file: { target: 'sandbox', outcome: 'declined', versions: 'unverified' },
    },
    { request, file },
  )
  const box = await screen.findByRole('checkbox', { name: /执行摘要/ })
  expect(box).not.toBeChecked()
  expect(screen.getByText('原沙箱回合')).toBeVisible()
  expect(screen.getByText('改动请求被拒绝')).toBeVisible()
  expect(screen.getByText(/设备落盘回执待核/)).toBeVisible()
  if (include) fireEvent.click(box)
  await click('预览报告')
  expect(!!screen.queryByText('改动请求被拒绝')).toBe(include)
  await click('确认提交')
  const [, source, body] = vi.mocked(service.submitReport).mock.calls[0]
  expect(source).toEqual({ request, file })
  expect(body.include_execution).toBe(include ? true : undefined)
  expect(body).not.toHaveProperty('file')
})
