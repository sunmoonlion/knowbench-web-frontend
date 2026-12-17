import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, expect, it, vi } from 'vitest'
import { ExpertPreparation } from '@/features/expert/ui/formal-expert-preparation'
import { WorkbenchProvider } from '@/lib/workbench/context'
import messages from '@/messages/zh-CN.json'

afterEach(() => vi.unstubAllGlobals())

it('记录正式整数在输入框和保存 HTTP 正文中的实际取值', async () => {
  const initial = {
    revision: 0,
    input_types: { row_id: 'integer' },
    bindings: {
      model_choices: {},
      values: {},
      materials: {},
      accounts: {},
      budget: { currency: 'CNY', limit: '5' },
    },
    account_rows: [],
    account_inputs: false,
    account_issue: null,
    material_slots: [],
    account_options: {},
    materials: [],
    material_names: {},
    invalid_materials: [],
    invalid_accounts: [],
  }
  let sent = ''
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'PUT') sent = String(init.body)
      return Response.json(initial)
    }),
  )
  render(
    <NextIntlClientProvider locale="zh-CN" messages={messages} timeZone="Asia/Shanghai">
      <QueryClientProvider client={new QueryClient()}>
        <WorkbenchProvider csrfToken="test" locale="zh-CN">
          <ExpertPreparation
            task="t"
            fingerprint="f"
            onConfirmed={() => {}}
            scope={{
              steps: [],
              requirements: [],
              outputs: [],
              approvals: [],
              inputs: [{ name: 'row_id', description: '行号', used_by: [], required_by: [] }],
            }}
          />
        </WorkbenchProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  )
  fireEvent.click(screen.getByRole('button', { name: messages.formalIntake.prepare }))
  const input = await screen.findByLabelText('本次输入：行号')
  fireEvent.change(input, { target: { value: '9007199254740993' } })
  expect(input).toHaveValue('9007199254740993')
  fireEvent.click(screen.getByRole('button', { name: messages.formalIntake.savePreparation }))
  expect(screen.getByRole('alert')).toHaveTextContent(messages.formalIntake.unsafeInputNumber)
  expect(screen.getByRole('button', { name: messages.formalIntake.savePreparation })).toBeDisabled()
  expect(sent).toBe('')
  fireEvent.change(input, { target: { value: '9007199254740991' } })
  fireEvent.click(screen.getByRole('button', { name: messages.formalIntake.savePreparation }))
  await waitFor(() => expect(sent).toContain('"row_id":9007199254740991'))
})

it('rechecks account choices for the draft list without saving or reusing a same-named step', async () => {
  const t = messages.formalIntake
  const original = 'sha256:' + 'a'.repeat(64),
    changed = 'sha256:' + 'b'.repeat(64)
  const pin = { asset_id: crypto.randomUUID(), revision: 3, policies_digest: original }
  const choices = (key: string, member: string) => ({
    account_options: {
      [key]: [{ name: 'Office', account_label: 'same', pin: { ...pin, policies_digest: key } }],
    },
    account_issue: null,
    account_rows: [
      {
        key,
        mode: 'account',
        path: ['notify', 'send'],
        title: '同步数据',
        objects: { member },
        purpose: '发送结果',
        requirement: 'mail',
        operations: ['send'],
        fields: ['to'],
        destination: 'test-mail',
      },
    ],
  })
  const initial = {
    ...choices(original, 'A'),
    account_inputs: true,
    material_slots: [],
    revision: 1,
    input_types: { rows: 'array' },
    bindings: {
      model_choices: {},
      values: { rows: ['A'] },
      materials: {},
      accounts: { [original]: pin },
      budget: { currency: 'CNY', limit: '9' },
    },
    materials: [],
    material_names: {},
    invalid_materials: [],
    invalid_accounts: [],
  }
  const received: unknown[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit) => {
      if (input.endsWith('/accounts')) {
        received.push(JSON.parse(String(init.body)))
        return Response.json(choices(changed, 'B'))
      }
      if (init.method === 'PUT') throw new Error('unexpected write')
      return Response.json(initial)
    }),
  )
  render(
    <NextIntlClientProvider locale="zh-CN" messages={messages} timeZone="Asia/Shanghai">
      <QueryClientProvider client={new QueryClient()}>
        <WorkbenchProvider csrfToken="csrf" locale="zh-CN">
          <ExpertPreparation
            task="task"
            fingerprint={changed}
            onConfirmed={() => {}}
            scope={{
              steps: [],
              requirements: [],
              outputs: [],
              approvals: [],
              inputs: [{ name: 'rows', description: '清单', used_by: [], required_by: [] }],
            }}
          />
        </WorkbenchProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  )
  fireEvent.click(screen.getByRole('button', { name: t.prepare }))
  expect(await screen.findByRole('combobox')).toHaveValue(pin.asset_id)
  const rows = screen.getByLabelText('本次输入：清单')
  fireEvent.change(rows, { target: { value: '["B"]' } })
  expect(screen.getByRole('button', { name: t.savePreparation })).toBeDisabled()
  expect(screen.queryByRole('combobox')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: t.checkAccounts }))
  expect(await screen.findByRole('combobox')).toHaveValue('')
  expect(screen.getByText('member · B')).toBeVisible()
  expect(received).toEqual([
    { review_digest: changed, expected_revision: 1, values: { rows: ['B'] } },
  ])
  fireEvent.click(screen.getByRole('button', { name: t.clearUnmatched }))
  expect(screen.getByRole('button', { name: t.savePreparation })).toBeEnabled()
  expect(screen.getByLabelText(t.rootBudget)).toHaveValue('9')
  expect(rows).toHaveValue('["B"]')
  expect(screen.getByRole('link', { name: t.repair })).toHaveAttribute('target', '_blank')
})
