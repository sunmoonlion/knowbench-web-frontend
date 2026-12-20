import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, expect, it, vi } from 'vitest'
import { Program } from '@/features/methods/ui/method-skill-center-sources'
import { WorkbenchProvider } from '@/lib/workbench/context'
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
  origin: api.ProgramDraft['origin'],
  fields: api.ProgramFields,
): api.ProgramDraft {
  return {
    draft_id: id,
    revision: revision + 1,
    origin,
    fields,
    latest: origin,
    updated_at: '2026-12-20T09:00:00Z',
    stamp: 'c'.repeat(64),
    saved: null,
    operation_id: null,
  }
}

function editProgram(size: number) {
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
  return { save, submit, write, read, saved }
}

it('keeps the draft after HTTP 422 without automatically repeating the decision', async () => {
  const { save, submit } = editProgram(1)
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
    const { write, save, submit, read } = editProgram(1)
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
  const { write, save } = editProgram(1)
  fireEvent.change(screen.getByLabelText(t.entrypoint), { target: { value: '' } })
  await screen.findByText(new RegExp(t.draft.entry), {}, { timeout: 2200 })
  expect(write).toHaveBeenCalledTimes(1)
  expect(write.mock.calls[0][3].entrypoint_path).toBe('')
  expect(save).not.toHaveBeenCalled()
  expect(JSON.stringify(sessionStorage)).not.toContain('甲')
})
it('prevents malformed or duplicate pins and ambiguous Python versions before saving', () => {
  const { save, submit } = editProgram(1)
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
    const { save, submit, read, saved } = editProgram(size)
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
    await waitFor(() => expect(saved).toHaveBeenCalledWith(version))
    expect(save).toHaveBeenCalledTimes(1)
    expect(read.mock.calls).toEqual([[draft.draft_id], [draft.draft_id]])
  },
)
