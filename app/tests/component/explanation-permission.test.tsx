import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, expect, it, vi } from 'vitest'
import { Editor } from '@/components/program-editor/shared/program-editor'
import { programFields } from '@/components/program-editor/shared/use-program-draft'
import { WorkbenchProvider } from '@/lib/workbench/context'
import { fillDetails } from '@/lib/program-editor/inspection'
import { permissionReply, type ExplanationPermission } from '@/lib/program-editor/assistance'
import * as service from '@/lib/workbench/program-assistance'
import * as api from '@/lib/workbench/program-inspection'
import * as drafts from '@/lib/workbench/program-drafts'
import zh from '@/messages/zh-CN.json'
import { inspected } from '../fixtures/program-inspection'

const text = zh.programAssistance
const id = crypto.randomUUID()
const op = crypto.randomUUID()
const stamp = 'c'.repeat(64)
const offer = {
  basis: 'a'.repeat(64),
  role: 'executor',
  version: '1',
  provider: 'test',
  model: 'mock',
  connection: '测试连接',
  destination: 'https://example.invalid/responses',
  maximum: '0.06',
  currency: 'CNY',
  payer: 'personal_external',
  price_as_of: '2026-12-20',
} as const
const permission: ExplanationPermission = {
  draft_id: id,
  operation_id: op,
  revision: 2,
  stamp,
  first_line: 2,
  last_line: 2,
  offer,
  expires_at: '2026-12-22T00:00:00Z',
  status: 'allowed',
  receipt: null,
}
const ready: ExplanationPermission = {
  ...permission,
  status: 'used',
  receipt: {
    draft_id: id,
    operation_id: op,
    revision: 2,
    first_line: 2,
    last_line: 2,
    task_id: crypto.randomUUID(),
    attempt_id: crypto.randomUUID(),
    action: 'explain',
    state: 'ready',
    meter: 'measured',
    maximum: offer.maximum,
    provider: offer.provider,
    model: offer.model,
    current: true,
    estimated: '0.01',
    currency: 'CNY',
    tokens: { total: 8 },
    request_time: '2026-12-21T00:00:00Z',
    decision_id: null,
    applied_revision: null,
    proposal_digest: 'b'.repeat(64),
    proposal: {
      purpose: '核对各仓剩余库存',
      parameters: '库存',
      limitations: '同一单位',
      questions: '',
    },
  },
}
function open() {
  vi.spyOn(api, 'inspectProgram').mockResolvedValue(inspected)
  const fields = fillDetails(
    { ...programFields(), content: '# private\namount = 10\n# private' },
    inspected,
  )
  const initial = {
    fields,
    revision: 2,
    draft_id: id,
    origin: null,
    stamp,
    latest: null,
    compared: null,
    saved: null,
    operation_id: null,
    updated_at: '2026-12-20T00:00:00Z',
  }
  return render(
    <NextIntlClientProvider locale="zh-CN" messages={zh} timeZone="Asia/Shanghai">
      <QueryClientProvider client={new QueryClient()}>
        <WorkbenchProvider
          user={{ actorId: 'owner', name: 'Author', email: null }}
          locale="zh-CN"
          csrfToken="fixture"
        >
          <Editor cancel={vi.fn()} initial={initial} />
        </WorkbenchProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  )
}
const button = (name: string) => screen.getByRole('button', { name })
afterEach(() => {
  vi.restoreAllMocks()
  sessionStorage.clear()
})

it('applies the original permission once on reopen, only showing the authorized proposal', async () => {
  const send = vi
    .spyOn(service, 'explanationPermission')
    .mockResolvedValueOnce(permission)
    .mockResolvedValueOnce(ready)
  const write = vi.spyOn(drafts, 'writeDraft')
  const approve = vi.spyOn(service, 'authorizeAssistance')
  const page = open()
  expect(await screen.findByText('核对各仓剩余库存')).toBeVisible()
  expect(screen.getByText(text.candidate)).toBeVisible()
  expect(screen.getByLabelText(zh.directRegistry.purpose)).toHaveValue('')
  expect(send.mock.calls.map((c) => c[1])).toEqual([
    { action: 'check', operation_id: null },
    { action: 'complete', operation_id: op, stamp, revision: 2 },
  ])
  page.unmount()
  send.mockResolvedValueOnce(ready)
  open()
  expect(await screen.findByText('核对各仓剩余库存')).toBeVisible()
  expect(send).toHaveBeenCalledTimes(3)
  expect(write).not.toHaveBeenCalled()
  expect(approve).not.toHaveBeenCalled()
})

it('does not consume a permission if the author started typing during the lookup', async () => {
  let give!: (row: ExplanationPermission) => void
  const send = vi.spyOn(service, 'explanationPermission').mockReturnValueOnce(
    new Promise((resolve) => {
      give = resolve
    }),
  )
  open()
  await waitFor(() => expect(send).toHaveBeenCalledOnce())
  fireEvent.change(screen.getByLabelText(zh.directRegistry.purpose), {
    target: { value: '手填用途' },
  })
  give(permission)
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(send).toHaveBeenCalledOnce()
  expect(screen.getByLabelText(zh.directRegistry.purpose)).toHaveValue('手填用途')
})

it('survives a missing response without consuming the permission a second time', async () => {
  const send = vi
    .spyOn(service, 'explanationPermission')
    .mockResolvedValueOnce(permission)
    .mockRejectedValueOnce(Error('offline'))
    .mockResolvedValueOnce(ready)
  const page = open()
  await screen.findByText(text.permissionUnknown)
  page.unmount()
  open()
  fireEvent.click(button(text.checkPermission))
  expect(await screen.findByText('核对各仓剩余库存')).toBeVisible()
  expect(send.mock.calls.map((c) => c[1].action)).toEqual(['check', 'complete', 'check'])
  expect(send.mock.calls[2][1]).toEqual({ action: 'check', operation_id: op })
})
it('preauthorizes only a reviewed excerpt and can withdraw before leaving the draft', async () => {
  const send = vi
    .spyOn(service, 'explanationPermission')
    .mockResolvedValueOnce(null)
    .mockImplementation(async (_id, cmd) => {
      if (cmd.action === 'allow') return { ...permission, operation_id: cmd.approval.operation_id }
      if (cmd.action === 'withdraw')
        return { ...permission, status: 'withdrawn', operation_id: cmd.operation_id }
      throw Error()
    })
  vi.spyOn(service, 'reviewAssistance').mockResolvedValueOnce({
    ...offer,
    material: { action: 'explain', excerpt: 'amount = 10' },
  })
  open()
  await waitFor(() => expect(send).toHaveBeenCalledOnce())
  fireEvent.click(button(text.explain))
  fireEvent.change(screen.getByLabelText(text.first), { target: { value: '2' } })
  fireEvent.change(screen.getByLabelText(text.last), { target: { value: '2' } })
  fireEvent.click(button(text.preview))
  await screen.findByText(text.deferHint)
  fireEvent.click(button(text.defer))
  await screen.findByText(text.permission.allowed)
  expect(send.mock.calls[1][1]).toMatchObject({
    action: 'allow',
    approval: { first_line: 2, last_line: 2, stamp, revision: 2, basis: offer.basis },
  })
  fireEvent.click(button(text.withdraw))
  await screen.findByText(text.permission.withdrawn)
  expect(send.mock.calls.map((c) => c[1].action)).toEqual(['check', 'allow', 'withdraw'])
})

it('refuses a receipt for another permission, excerpt, draft or task type', () => {
  const validate = permissionReply(id, { action: 'check', operation_id: op })
  expect(validate.parse(ready)).toEqual(ready)
  for (const change of [
    { operation_id: crypto.randomUUID() },
    { draft_id: crypto.randomUUID() },
    { first_line: 1 },
    { action: 'revise' },
  ]) {
    expect(validate.safeParse({ ...ready, receipt: { ...ready.receipt, ...change } }).success).toBe(
      false,
    )
  }
})
