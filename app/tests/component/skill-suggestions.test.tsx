import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, expect, it, vi } from 'vitest'
import { selection } from '@/contracts/specialty'
import { SkillReview } from '@/features/methods/ui/skill-review'
import { SkillAdviceHistory } from '@/features/methods/ui/skill-suggestions'
import { WorkbenchProvider } from '@/lib/workbench/context'
import type { SkillPage } from '@/lib/workbench/capabilities'
import zh from '@/messages/zh-CN.json'

const t = zh.skillAdvice
const line = '从签收邮件查回执。'
const item = {
  name: '多仓履约',
  description: '按订单核对',
  version: '1',
  digest: 'd'.repeat(64),
  path: '',
  instructions: ['上文私密', line, '不发出的附注'].join('\n'),
  requirements: [],
  files: [],
  scripts: [],
  nested: [],
}
const page: SkillPage = {
  kind: 'markdown',
  preview_id: crypto.randomUUID(),
  total: 1,
  count: 1,
  repository: null,
  commit: null,
  expires_at: '2026-12-21T05:00:00Z',
  candidates: [item],
}
const option = {
  url: 'https://mail.example.test/mcp',
  name: 'lookup_receipt',
  service: '邮件查询',
  descriptor_digest: 'd'.repeat(64),
  effect: 'read' as const,
  argument_fields: ['order'],
  open_arguments: false,
  resource_fields: [],
  attachment_field: null,
}
const target = { path: item.path, digest: item.digest, first_line: 2, last_line: 2 }
const price = { model: 'fixture', provider: 'test', currency: 'CNY', maximum: '1.75' }
const offer = {
  ...price,
  basis: 'e'.repeat(64),
  role: 'executor',
  version: '1',
  connection: '本人测试连接',
  destination: 'https://model.example.test/responses',
  price_as_of: '2026-12-21T04:00:00Z',
  payer: 'personal_external',
  material: { 2: line },
}
const purpose = '核对退货单日期'
const proof = 'c'.repeat(64)
const record = {
  ...price,
  state: 'ready',
  preview_id: page.preview_id,
  proof,
  target,
  revision: 1,
  task_id: crypto.randomUUID(),
  attempt_id: crypto.randomUUID(),
  meter: 'measured',
  request_time: '2026-12-21T04:00:00Z',
  estimated: '0.02',
  tokens: { total: 123 },
  current: true,
  suggestions: [{ line: 2, quote: line, purpose, resource: '签收回执' }],
}
const clients: QueryClient[] = []
const button = (name: string) => screen.getByRole('button', { name })
const actor = crypto.randomUUID()
function show(confirm = vi.fn(), preview: SkillPage = page) {
  const client = new QueryClient()
  clients.push(client)
  const view = render(
    <NextIntlClientProvider locale="zh-CN" messages={zh} timeZone="Asia/Shanghai">
      <QueryClientProvider client={client}>
        <WorkbenchProvider
          locale="zh-CN"
          csrfToken="test"
          user={{ actorId: actor, name: 'Test', email: null }}
        >
          <SkillAdviceHistory />
          <SkillReview
            assignment={selection(null)}
            choose={vi.fn()}
            page={preview}
            item={preview.candidates[0]}
            scriptsEnabled
            options={[option]}
            locked={false}
            confirm={confirm}
          />
        </WorkbenchProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  )
  fireEvent.click(screen.getByText(t.heading))
  return { confirm, view }
}
function selectLines() {
  for (const label of [t.first, t.last])
    fireEvent.change(screen.getByLabelText(label), { target: { value: '2' } })
  fireEvent.click(button(t.review))
}
function network(mode: 'ok' | 'lost' | 'wrong' | 'scope' = 'ok') {
  let id = ''
  const send = vi.fn(async (path: string, init: RequestInit = {}) => {
    const body = init.body && JSON.parse(String(init.body))
    if (path.endsWith('/suggestions/review')) {
      expect(body).toEqual(target)
      return Response.json(mode === 'scope' ? { ...offer, material: { 1: '上文私密' } } : offer)
    }
    if (path.endsWith('/suggestions')) {
      id = body.operation_id
      expect(body).toEqual({ ...target, operation_id: id, basis: offer.basis })
      if (mode === 'lost') throw new TypeError('response lost')
      return Response.json({ ...record, operation_id: id })
    }
    if (path.includes('/suggestions/receipts?')) {
      return Response.json({ ...record, operation_id: mode === 'wrong' ? crypto.randomUUID() : id })
    }
    throw new Error('unexpected path')
  })
  vi.stubGlobal('fetch', (path: string, init: RequestInit) =>
    path.endsWith('/resources/specialties')
      ? Promise.resolve(
          Response.json({ classification_revision: 3, industries: [], specialties: [] }),
        )
      : send(path, init),
  )
  return send
}
afterEach(() => {
  clients.splice(0).forEach((c) => c.clear())
  vi.unstubAllGlobals()
  sessionStorage.clear()
})

it('quotes only explicit lines and saves adoption only on installation', async () => {
  const send = network()
  const { confirm } = show()
  expect(button(t.review)).toBeDisabled()
  expect(send).not.toHaveBeenCalled()
  selectLines()
  expect(await screen.findByText(offer.destination)).toBeVisible()
  expect(screen.getByText(/1.75 CNY/)).toBeVisible()
  fireEvent.click(button(t.cancel))
  expect(send).toHaveBeenCalledTimes(1)
  fireEvent.click(button(t.review))
  fireEvent.click(await screen.findByText(t.send))
  expect(await screen.findByText(new RegExp(purpose))).toBeVisible()
  expect(button(t.accept)).toBeDisabled()
  fireEvent.click(button(t.ignore))
  fireEvent.click(button(t.undo))
  const select = screen.getByRole('combobox', { name: t.resource }) as HTMLSelectElement
  fireEvent.change(select, { target: { value: select.options[1].value } })
  fireEvent.click(button(t.accept))
  expect(screen.getByText(t.accepted)).toBeVisible()
  expect(confirm).not.toHaveBeenCalled()
  fireEvent.click(button(zh.skillImport.confirm))
  expect(confirm).toHaveBeenCalledWith(
    expect.objectContaining({
      adoptions: [{ operation_id: expect.any(String), index: 0, proof, requirement: 0 }],
      tool_requirements: [
        {
          url: option.url,
          name: option.name,
          descriptor_digest: option.descriptor_digest,
          purpose,
        },
      ],
    }),
  )
  expect(send).toHaveBeenCalledTimes(3)
})

const program = {
  name: '多仓订单履约核对',
  source_id: crypto.randomUUID(),
  version: 2,
  digest: 'sha256:' + 'e'.repeat(64),
  contract_digest: 'sha256:' + '1'.repeat(64),
  entry: 'fulfillment.py',
  purpose: '核对签收',
}
it('distinguishes a missing declaration from a confirmed program and preserves the adopted line', async () => {
  network()
  const pin = {
    source_id: program.source_id,
    digest: program.digest,
    contract_digest: program.contract_digest,
    version: 1,
  }
  const declared = { ...pin, entry: program.entry, trigger: null, purpose: '仅核对退货' }
  const { confirm } = show(vi.fn(), {
    ...page,
    program_options: [{ ...program, version: 1 }, program],
    candidates: [
      {
        ...item,
        program_requirements: [declared],
        program_status: [{ ...pin, entry: program.entry, status: 'different', name: null }],
      },
    ],
  })
  expect(screen.getByText(zh.capabilities.programMatch.different)).toBeVisible()
  expect(screen.getByText(declared.purpose)).toBeVisible()
  selectLines()
  fireEvent.click(await screen.findByText(t.send))
  const select = (await screen.findByRole('combobox', { name: t.resource })) as HTMLSelectElement
  expect(select.options).toHaveLength(4)
  expect(select.options[3].text).toContain(program.source_id)
  fireEvent.change(select, { target: { value: select.options[3].value } })
  fireEvent.click(button(t.accept))
  fireEvent.click(button(zh.skillImport.confirm))
  expect(confirm).toHaveBeenCalledWith(
    expect.objectContaining({
      tool_requirements: [],
      program_requirements: [
        declared,
        { ...pin, entry: program.entry, trigger: null, version: 2, purpose },
      ],
      adoptions: [{ operation_id: expect.any(String), proof, index: 0, program: 1 }],
    }),
  )
  fireEvent.click(screen.getByText(/本人补录中心程序/))
  const input = screen.getByRole('textbox', { name: /用 多仓订单履约核对 做什么/ })
  fireEvent.change(input, { target: { value: '另行核对超卖' } })
  fireEvent.click(button(zh.skillImport.confirm))
  expect(confirm.mock.calls[1][0]).not.toHaveProperty('adoptions')
})

it('does not replace an entered purpose if advice arrives late', async () => {
  network()
  const { confirm } = show()
  selectLines()
  fireEvent.click(await screen.findByText(t.send))
  fireEvent.click(screen.getByText(/本人补录操作/))
  fireEvent.click(screen.getByRole('checkbox', { name: /lookup_receipt/ }))
  const entry = screen.getByRole('textbox', { name: /lookup_receipt/ })
  fireEvent.change(entry, { target: { value: '本人核对原件' } })
  expect(await screen.findByText(t.manual)).toBeVisible()
  expect(button(t.accept)).toBeDisabled()
  fireEvent.click(button(zh.skillImport.confirm))
  expect(confirm.mock.calls[0][0].tool_requirements[0].purpose).toBe('本人核对原件')
  expect(confirm.mock.calls[0][0]).not.toHaveProperty('adoptions')
})

it('resolves a lost confirmation at its original request after reopening without resubmission', async () => {
  const send = network('lost')
  const { view } = show()
  selectLines()
  fireEvent.click(await screen.findByText(t.send))
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(t.uncertain))
  view.unmount()
  show()
  expect(button(t.review)).toBeDisabled()
  fireEvent.click(button(t.check))
  expect(await screen.findByText(new RegExp(purpose))).toBeVisible()
  expect(send.mock.calls.filter(([p]) => p.endsWith('/suggestions'))).toHaveLength(1)
  expect(send.mock.calls.at(-1)?.[0]).toContain('receipts?operation=')
})

it('rejects extra lines in an offer without preventing manual installation', async () => {
  const send = network('scope')
  const { confirm } = show()
  selectLines()
  await screen.findByText(t.unavailable)
  expect(screen.queryByText(t.send)).not.toBeInTheDocument()
  fireEvent.click(button(zh.skillImport.confirm))
  expect(confirm).toHaveBeenCalledOnce()
  expect(send).toHaveBeenCalledTimes(1)
})

it('keeps the original charge visible separately from the preview', async () => {
  network()
  show()
  selectLines()
  fireEvent.click(await screen.findByText(t.send))
  await screen.findByText(new RegExp(purpose))
  fireEvent.click(screen.getByText(t.history))
  fireEvent.click(button(t.latest))
  await waitFor(() => expect(screen.getAllByText(/0.02 CNY/)).toHaveLength(2))
})

it('keeps separate conditions for the same program without duplicating a use', () => {
  const { confirm } = show(vi.fn(), { ...page, program_options: [program] })
  fireEvent.click(screen.getByText(/本人补录中心程序/))
  fireEvent.click(screen.getByRole('checkbox', { name: /多仓订单履约核对/ }))
  fireEvent.click(button(zh.skillImport.anotherUse))
  for (const input of screen.getAllByRole('textbox', { name: /多仓订单履约核对/ })) {
    fireEvent.change(input, { target: { value: '补交签收' } })
  }
  expect(screen.getByText(zh.skillImport.duplicateUse)).toBeVisible()
  expect(button(zh.skillImport.confirm)).toBeDisabled()
  fireEvent.click(screen.getAllByRole('checkbox', { name: zh.skillImport.conditionalUse })[1])
  expect(button(zh.skillImport.confirm)).toBeDisabled()
  fireEvent.change(screen.getByRole('textbox', { name: zh.skillImport.trigger }), {
    target: { value: '发生退货时' },
  })
  fireEvent.click(button(zh.skillImport.confirm))
  expect(confirm.mock.calls[0][0].program_requirements).toEqual(
    [null, '发生退货时'].map((trigger) =>
      expect.objectContaining({ trigger, purpose: '补交签收', entry: program.entry }),
    ),
  )
})
