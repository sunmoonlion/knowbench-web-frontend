import type { AssistanceReceipt, AssistanceQuote } from '@/lib/program-editor/assistance'
import type { ProgramDraft, ProgramFields } from '@/lib/program-editor/drafts'
import type { Inspection } from '@/lib/program-editor/inspection'
import * as drafting from '@/lib/workbench/program-assistance'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, expect, it, vi } from 'vitest'
import { Program } from '@/features/methods/ui/method-skill-center-sources'
import { WorkbenchProvider } from '@/lib/workbench/context'
import * as review from '@/lib/workbench/program-inspection'
import { inspected } from '../fixtures/program-inspection'
import * as center from '@/lib/workbench/method-skill-center'
import * as api from '@/lib/workbench/program-drafts'
import { WorkbenchError } from '@/lib/workbench/http'
import zh from '@/messages/zh-CN.json'

afterEach(() => {
  vi.restoreAllMocks()
  sessionStorage.clear()
})
const t = zh.directRegistry
function snapshot(
  id: string,
  revision: number,
  origin: ProgramDraft['origin'],
  fields: ProgramFields,
): ProgramDraft {
  return {
    draft_id: id,
    revision: revision + 1,
    origin,
    fields,
    latest: origin && { ...origin, removed: false },
    compared: null,
    updated_at: '2026-12-20T09:00:00Z',
    stamp: 'c'.repeat(64),
    saved: null,
    operation_id: null,
  }
}

async function editProgram(size: number) {
  vi.spyOn(center, 'resourceVocabulary').mockResolvedValue({
    classification_revision: 7,
    industries: [
      { code: 'ind_0021', label: '银行', active: true, parent: null },
      { code: 'ind_0022', label: '非银金融', active: true, parent: null },
    ],
    specialties: [
      { code: 'spc_a31c59f8e144', label: '授信', industry: 'ind_0021', active: true, parent: null },
      { code: 'spc_research', label: '研究', industry: 'ind_0022', active: true, parent: null },
    ],
  })
  const inspect = vi.spyOn(review, 'inspectProgram').mockResolvedValue(inspected)
  const save = vi.spyOn(api, 'decideDraft').mockRejectedValue(new Error('temporarily unavailable'))
  const write = vi
    .spyOn(api, 'writeDraft')
    .mockImplementation(async (...[id, revision, origin, fields]) =>
      snapshot(id, revision, origin, fields),
    )
  const read = vi.spyOn(api, 'readDraft').mockRejectedValue(new Error('offline'))
  vi.spyOn(api, 'listDrafts').mockResolvedValue({ items: [], more: false })
  const saved = vi.fn()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <NextIntlClientProvider locale="zh-CN" messages={zh} timeZone="Asia/Shanghai">
      <QueryClientProvider client={client}>
        <WorkbenchProvider
          csrfToken="fixture"
          locale="zh-CN"
          user={{ actorId: 'owner', name: 'author', email: null }}
        >
          <Program grants={vi.fn()} records={vi.fn()} close={vi.fn()} saved={saved} />
        </WorkbenchProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  )
  fireEvent.change(screen.getByLabelText(zh.directRegistry.name), { target: { value: '核对' } })
  fireEvent.change(screen.getByLabelText(zh.directRegistry.content), {
    target: { value: '甲'.repeat(size) },
  })
  fireEvent.change(screen.getByLabelText(zh.directRegistry.purpose), {
    target: { value: '计算测试回执' },
  })
  fireEvent.change(screen.getByLabelText(zh.directRegistry.entrypoint), {
    target: { value: 'receipt.py' },
  })
  const submit = screen.getByRole('button', {
    name: zh.directRegistry.save.replace('{version}', '1'),
  })
  if (size && size < 87382) await waitFor(() => expect(submit).toBeEnabled(), { timeout: 2500 })
  return { save, submit, write, read, saved, inspect }
}

it('suggests an exact visible title only for one unambiguous entry', async () => {
  const { save } = await editProgram(1)
  const set = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  const use = () => screen.queryByRole('button', { name: zh.resourceSpecialties.useSuggestion })
  set(
    t.inputSchema,
    JSON.stringify({
      type: 'object',
      title: '银行 / 授信',
      properties: {},
      additionalProperties: false,
    }),
  )
  expect(await screen.findByText('建议 · 依据输入名称')).toBeVisible()
  set(t.purpose, '非银金融 / 研究')
  expect(use()).toBeNull()
  set(t.purpose, '不用于非银金融 / 研究')
  expect(use()).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: t.launch.add }))
  expect(use()).toBeNull()
  expect(save).not.toHaveBeenCalled()
})

it('keeps separate specialties per launch and drops a renamed function choice', async () => {
  const { write, submit } = await editProgram(1)
  function select(node: HTMLElement, value: string) {
    fireEvent.change(node, { target: { value } })
  }
  const services = () => screen.getAllByLabelText(zh.specialty.addService)
  select(await screen.findByLabelText(zh.specialty.addService), 'ind_0021')
  select(screen.getByLabelText(zh.specialty.addTopic), 'spc_a31c59f8e144')
  fireEvent.click(screen.getByRole('button', { name: t.launch.add }))
  select(screen.getByLabelText(t.launch.name), 'rates')
  select(services()[1], 'ind_0022')
  const choice = {
    classification_revision: 7,
    service_industries: ['ind_0021'],
    specialties: ['spc_a31c59f8e144'],
  }
  const latest = () => write.mock.calls.at(-1)?.[3]
  await waitFor(
    () =>
      expect(latest()?.alternatives?.[0].classification).toEqual({
        classification_revision: 7,
        service_industries: ['ind_0022'],
        specialties: [],
      }),
    { timeout: 3000 },
  )
  expect(latest()?.launch.classification).toEqual(choice)
  select(screen.getByLabelText(t.launch.name), 'new_rates')
  await waitFor(() => expect(latest()?.alternatives?.[0]).toMatchObject({ name: 'new_rates' }), {
    timeout: 3000,
  })
  expect(latest()?.alternatives?.[0].classification).toBeUndefined()
  expect(latest()?.launch.classification).toEqual(choice)
  expect(submit).toBeEnabled()
})

it('keeps a mapped entry private in the draft and discards stale flags when changing mode', async () => {
  const { write, submit } = await editProgram(1)
  const choose = (label: string, value: string) =>
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  const schema = (field: string) =>
    JSON.stringify({
      type: 'object',
      properties: { [field]: { type: 'string' } },
      additionalProperties: false,
    })
  choose(t.inputSchema, schema('start_date'))
  choose(t.outputSchema, schema('days'))
  choose(t.launch.title, 'cli')
  const date = t.launch.map.replace('{field}', 'start_date')
  expect(screen.getByLabelText(date)).toHaveValue('--start-date')
  choose(date, '--from bad')
  expect(submit).toBeDisabled()
  choose(t.launch.input, 'file')
  expect(screen.queryByLabelText(date)).toBeNull()
  choose(t.launch.fileFlag, '--dates')
  fireEvent.click(screen.getByRole('button', { name: t.draft.save }))
  await waitFor(() => expect(write).toHaveBeenCalledTimes(1))
  expect(write.mock.calls[0][3].launch).toEqual({
    kind: 'cli',
    input_mode: 'file',
    bindings: [],
    file_option: '--dates',
    result: 'json_stdout',
  })
  choose(t.launch.title, 'function')
  expect(submit).toBeDisabled()
  choose(t.launch.name, 'elapsed')
  choose(t.launch.returnValue, 'days')
  expect(submit).toBeEnabled()
  choose(t.inputSchema, schema('other'))
  expect(submit).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: t.launch.sync }))
  expect(screen.queryByLabelText(date)).toBeNull()
  expect(submit).toBeEnabled()
})

it('keeps the draft after HTTP 422 without automatically repeating the decision', async () => {
  const { save, submit } = await editProgram(1)
  save.mockRejectedValueOnce(new WorkbenchError('invalid_request', 422))
  fireEvent.click(submit)
  expect(await screen.findByRole('alert')).toHaveTextContent(t.invalidContract)
  expect(submit).toBeDisabled()
  expect(screen.getByLabelText(t.content)).toHaveValue('甲')
  fireEvent.change(screen.getByLabelText(t.purpose), { target: { value: '另一个用途' } })
  expect(save).toHaveBeenCalledTimes(1)
  expect(submit).toBeEnabled()
})
it.each(['keepMine', 'loadOther'] as const)(
  'compares concurrent writers before resolving with %s',
  async (choice) => {
    const { write, save, submit, read } = await editProgram(1)
    write.mockRejectedValueOnce(new WorkbenchError('stale_state_version', 409))
    read.mockImplementationOnce(async (id) =>
      snapshot(id, 0, null, { ...write.mock.calls[0][3], content: '乙' }),
    )
    fireEvent.click(submit)
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(t.draft.conflict)
    expect(within(alert).getByText('甲')).toBeVisible()
    expect(within(alert).getByText('乙')).toBeVisible()
    expect(submit).toBeDisabled()
    fireEvent.click(within(alert).getByRole('button', { name: t.draft[choice] }))
    expect(screen.getByLabelText(t.content)).toHaveValue(choice === 'keepMine' ? '甲' : '乙')
    if (choice === 'keepMine') {
      fireEvent.click(screen.getByRole('button', { name: t.draft.save }))
      await waitFor(() => expect(write).toHaveBeenCalledTimes(2))
      expect(write.mock.calls[1][1]).toBe(1)
    } else expect(write).toHaveBeenCalledTimes(1)
    expect(save).not.toHaveBeenCalled()
  },
)
it('autosaves partial work with no registration and no plaintext in browser storage', async () => {
  const { write, save } = await editProgram(1)
  fireEvent.change(screen.getByLabelText(t.entrypoint), { target: { value: '' } })
  await screen.findByText(new RegExp(t.draft.entry), {}, { timeout: 2200 })
  expect(write).toHaveBeenCalledTimes(1)
  expect(write.mock.calls[0][3].entrypoint_path).toBe('')
  expect(save).not.toHaveBeenCalled()
  expect(JSON.stringify(sessionStorage)).not.toContain('甲')
})
it('prevents malformed or duplicate pins and ambiguous Python versions before saving', async () => {
  const { save, submit } = await editProgram(1)
  const versionInput = screen.getByLabelText(zh.directRegistry.pythonVersion)
  fireEvent.change(versionInput, { target: { value: '3.13.00' } })
  expect(submit).toBeDisabled()
  expect(screen.getByRole('alert')).toHaveTextContent(zh.directRegistry.invalidVersion)
  fireEvent.change(versionInput, { target: { value: '3.13' } })
  const deps = screen.getByLabelText(zh.directRegistry.dependencies)
  for (const value of [
    'demo-==1',
    'demo',
    'Demo_pkg==1\ndemo.pkg==2',
    Array.from({ length: 65 }, (_, i) => 'pkg' + i + '==1').join('\n'),
  ]) {
    fireEvent.change(deps, { target: { value } })
    expect(submit).toBeDisabled()
    expect(screen.getByRole('alert')).toHaveTextContent(zh.directRegistry.invalidDependencies)
  }
  expect(save).not.toHaveBeenCalled()
  fireEvent.change(deps, { target: { value: 'idna==3.11' } })
  expect(submit).toBeEnabled()
})

it.each([87381, 87382])(
  'checks UTF-8 limits and queries only the original decision for %i Chinese characters',
  async (size) => {
    const { save, submit, read, saved } = await editProgram(size)
    if (size === 87382) {
      expect(submit).toBeDisabled()
      fireEvent.click(submit)
      expect(save).not.toHaveBeenCalled()
      expect(screen.getByRole('alert')).toHaveTextContent(zh.directRegistry.fileError)
      return
    }
    fireEvent.click(submit)
    const alert = await screen.findByRole('alert')
    expect(save).toHaveBeenCalledTimes(1)
    const [draft, action, operation_id] = save.mock.calls[0]
    expect(draft.fields?.content).toHaveLength(size)
    expect(action).toBe('register')
    expect(alert).toHaveTextContent(t.draft.unknown)
    expect(submit).toBeDisabled()
    const version = {
      source_id: draft.draft_id,
      version: 1,
      kind: 'script' as const,
      name: '核对',
      digest: 'sha256:' + 'b'.repeat(64),
      program_contract: null,
    }
    read.mockResolvedValueOnce({ ...draft, fields: null, operation_id, saved: version })
    fireEvent.click(within(alert).getByRole('button', { name: t.draft.check }))
    await waitFor(() =>
      expect(saved).toHaveBeenCalledWith(version, expect.objectContaining({ operation_id })),
    )
    expect(save).toHaveBeenCalledTimes(1)
    expect(read.mock.calls).toEqual([[draft.draft_id], [draft.draft_id]])
  },
)

it("never replaces the author's edits or newer candidate with a late inspection", async () => {
  const { inspect, save, submit } = await editProgram(0)
  let finish!: (r: Inspection) => void
  inspect.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  const content = screen.getByLabelText(t.content)
  fireEvent.change(content, { target: { value: 'old()' } })
  await waitFor(() => expect(inspect).toHaveBeenCalledOnce())
  expect(submit).toBeDisabled()
  inspect.mockResolvedValueOnce({
    ...inspected,
    purpose: '第二次识别',
    description_from: 'docstring',
    inputs: [{ name: 'weight', kind: 'number', required: true, unit: 'kg' }],
    notices: ['network'],
  })
  fireEvent.change(content, { target: { value: 'new()' } })
  fireEvent.change(screen.getByLabelText(t.purpose), { target: { value: '作者刚改的用途' } })
  expect(await screen.findByText(t.inspect.notice.network)).toBeVisible()
  expect(inspect.mock.calls[0][4].aborted).toBe(true)
  finish({ ...inspected, purpose: '迟到', entrypoint: 'old.py' })
  await waitFor(() => expect(submit).toBeEnabled())
  expect(screen.getByLabelText(t.purpose)).toHaveValue('作者刚改的用途')
  expect(screen.getByLabelText(t.entrypoint)).toHaveValue('receipt.py')
  expect(JSON.parse(screen.getByLabelText<HTMLTextAreaElement>(t.inputSchema).value)).toEqual({
    type: 'object',
    properties: { weight: { type: 'number', 'x-unit': 'kg' } },
    required: ['weight'],
    additionalProperties: false,
  })
  fireEvent.click(screen.getByText(t.inspect.compare.replace('{field}', t.purpose)))
  fireEvent.click(screen.getByText(t.inspect.take.replace('{field}', t.purpose)))
  expect(screen.getByLabelText(t.purpose)).toHaveValue('第二次识别')
  expect(save).not.toHaveBeenCalled()
})

it('keeps text on failure and permits a fresh inspection without registration', async () => {
  const { inspect, save, submit } = await editProgram(0)
  inspect.mockRejectedValueOnce(new Error('offline'))
  fireEvent.change(screen.getByLabelText(t.content), { target: { value: 'print(2)' } })
  fireEvent.change(screen.getByLabelText(t.name), { target: { value: '' } })
  fireEvent.click(await screen.findByRole('button', { name: t.inspect.retry }))
  expect(submit).toBeDisabled()
  await screen.findByText(t.inspect.summary)
  expect(screen.getByLabelText(t.content)).toHaveValue('print(2)')
  expect(screen.getByLabelText(t.name)).toHaveValue('')
  expect(save).not.toHaveBeenCalled()
})

function upload(name: string, content: string) {
  const bytes = new TextEncoder().encode(content)
  const file = { name, size: bytes.byteLength, arrayBuffer: async () => bytes.buffer }
  fireEvent.change(screen.getByLabelText(t.file), { target: { files: [file] } })
}

it('retains the last good file if replacement fails and never saves the broken file', async () => {
  const { inspect, write, save, submit } = await editProgram(0)
  upload('original.py', 'print(1)')
  await waitFor(() => expect(submit).toBeEnabled())
  inspect.mockResolvedValueOnce({ ...inspected, status: 'invalid' })
  upload('broken.py', 'if (')
  await screen.findByText(t.inspect.invalid)
  expect(screen.getByLabelText(t.content)).toHaveValue('print(1)')
  expect(submit).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: t.inspect.keep }))
  expect(submit).toBeEnabled()
  await waitFor(() => expect(write).toHaveBeenCalledOnce(), { timeout: 2200 })
  expect(write.mock.calls[0][3]).toMatchObject({ filename: 'original.py', content: 'print(1)' })
  expect(save).not.toHaveBeenCalled()
})

it('ignores a slow file even when it arrives after the replacement and an author edit', async () => {
  const { inspect, submit } = await editProgram(0)
  let late!: (r: Inspection) => void
  inspect.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        late = resolve
      }),
  )
  upload('late.py', 'print(0)')
  await waitFor(() => expect(inspect).toHaveBeenCalledOnce())
  upload('current.py', 'print(2)')
  fireEvent.change(screen.getByLabelText(t.purpose), { target: { value: '在解析期间编辑' } })
  await waitFor(() => expect(submit).toBeEnabled())
  expect(inspect.mock.calls[0][4].aborted).toBe(true)
  late({ ...inspected, name: '旧名' })
  await waitFor(() => expect(screen.getByLabelText(t.content)).toHaveValue('print(2)'))
  expect(screen.getByLabelText(t.purpose)).toHaveValue('在解析期间编辑')
  expect(inspect).toHaveBeenCalledTimes(2)
})

const ai = zh.programAssistance
const button = (name: string) => screen.getByRole('button', { name })
const offer: AssistanceQuote = {
  basis: 'a'.repeat(64),
  role: 'executor',
  version: '1',
  provider: 'isolated',
  model: 'draft-test',
  connection: '隔离模型',
  destination: 'https://example.invalid/responses',
  maximum: '0.08',
  currency: 'CNY',
  payer: 'personal_external',
  price_as_of: '2026-12-20',
  material: { action: 'revise', excerpt: '甲', requirements: '日期差' },
}
function proposal(id: string, operation: string): AssistanceReceipt {
  return {
    draft_id: id,
    operation_id: operation,
    state: 'ready',
    action: 'revise',
    revision: 1,
    first_line: 1,
    last_line: 1,
    task_id: crypto.randomUUID(),
    attempt_id: crypto.randomUUID(),
    currency: 'CNY',
    maximum: offer.maximum,
    estimated: '0.02',
    tokens: { total: 99 },
    provider: offer.provider,
    model: offer.model,
    meter: 'measured',
    current: true,
    decision_id: null,
    applied_revision: null,
    proposal: { code: 'print(3)', changes: '新增相隔天数', questions: '' },
    proposal_digest: 'b'.repeat(64),
    request_time: '2026-12-20T12:00:00Z',
  }
}

async function priceReview() {
  const result = await editProgram(1)
  const preview = vi.spyOn(drafting, 'reviewAssistance').mockResolvedValue(offer)
  const authorize = vi
    .spyOn(drafting, 'authorizeAssistance')
    .mockRejectedValue(new Error('offline'))
  await screen.findByText(new RegExp(t.draft.saved), {}, { timeout: 2500 })
  fireEvent.click(button(ai.revise))
  fireEvent.change(screen.getByLabelText(ai.requirements), { target: { value: '日期差' } })
  expect(button(ai.preview)).toBeDisabled()
  fireEvent.click(button(ai.all))
  fireEvent.click(button(ai.preview))
  expect(await screen.findByText(offer.destination)).toBeVisible()
  expect(preview).toHaveBeenCalledOnce()
  expect(preview.mock.calls[0][1]).toMatchObject({
    first_line: 1,
    last_line: 1,
    include_interface: false,
  })
  expect(authorize).not.toHaveBeenCalled()
  return { ...result, preview, authorize }
}

it('withdraws the confirmation when the author edits after checking source and price', async () => {
  const { authorize, save } = await priceReview()
  fireEvent.change(screen.getByLabelText(t.content), { target: { value: 'changed()' } })
  expect(await screen.findByText(ai.conflict)).toBeVisible()
  expect(button(ai.authorize)).toBeDisabled()
  fireEvent.click(button(ai.manual))
  expect(authorize).not.toHaveBeenCalled()
  expect(save).not.toHaveBeenCalled()
})

it('queries the original approval after a lost reply and applies once only on explicit decision', async () => {
  const { authorize, save, write, read } = await priceReview()
  const inspect = vi.spyOn(drafting, 'readAssistance')
  const decide = vi.spyOn(drafting, 'decideAssistance')
  fireEvent.click(button(ai.authorize))
  await screen.findByText(ai.unknown)
  expect(screen.queryByRole('button', { name: ai.authorize })).toBeNull()
  const [id, , , operation] = authorize.mock.calls[0]
  const ready = proposal(id, operation)
  inspect.mockResolvedValue(ready)
  fireEvent.click(button(ai.lookup))
  expect(await screen.findByText(ai.candidate)).toBeVisible()
  expect(inspect).toHaveBeenCalledWith(id, { operation })
  expect(authorize).toHaveBeenCalledOnce()
  expect(screen.getByLabelText(t.content)).toHaveValue('甲')
  expect(decide).not.toHaveBeenCalled()
  decide.mockImplementationOnce(async (_draft, _row, _action, decision_id) => ({
    ...ready,
    decision_id,
    state: 'adopted',
    applied_revision: 2,
    current: false,
    proposal: null,
    proposal_digest: null,
  }))
  read.mockResolvedValue(snapshot(id, 1, null, { ...write.mock.calls[0][3], content: 'print(3)' }))
  fireEvent.click(button(ai.adopt))
  await waitFor(() => expect(screen.getByLabelText(t.content)).toHaveValue('print(3)'))
  expect(decide).toHaveBeenCalledOnce()
  expect(decide.mock.calls[0][2]).toBe('adopt')
  expect(save).not.toHaveBeenCalled()
  expect(JSON.stringify(sessionStorage)).not.toContain('日期差')
})
