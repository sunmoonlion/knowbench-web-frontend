import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, expect, it, vi } from 'vitest'
import { Program } from '@/features/methods/ui/method-skill-center-sources'
import { WorkbenchProvider } from '@/lib/workbench/context'
import * as api from '@/lib/workbench/method-skill-center'
import { WorkbenchError } from '@/lib/workbench/http'
import zh from '@/messages/zh-CN.json'

afterEach(() => vi.restoreAllMocks())

function editProgram(size: number) {
  const save = vi.spyOn(api, 'saveSource').mockRejectedValue(new Error('temporarily unavailable'))
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <NextIntlClientProvider locale="zh-CN" messages={zh} timeZone="Asia/Shanghai">
      <QueryClientProvider client={client}>
        <WorkbenchProvider csrfToken="fixture" locale="zh-CN">
          <Program grants={vi.fn()} records={vi.fn()} close={vi.fn()} saved={vi.fn()} />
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
  return { save, submit }
}

it.each([422, 409])(
  'keeps the draft after HTTP %i and does not retry a rejected save',
  async (status) => {
    const { save, submit } = editProgram(1)
    save.mockRejectedValueOnce(
      new WorkbenchError(status === 422 ? 'invalid_request' : 'idempotency_conflict', status),
    )
    fireEvent.click(submit)
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(
      status === 422 ? zh.directRegistry.invalidContract : zh.directRegistry.revisionConflict,
    )
    expect(within(alert).queryByRole('button')).not.toBeInTheDocument()
    expect(submit).toBeDisabled()
    expect(screen.getByLabelText(zh.directRegistry.content)).toHaveValue('甲')
    fireEvent.change(screen.getByLabelText(zh.directRegistry.purpose), {
      target: { value: '核对日期差' },
    })
    expect(save).toHaveBeenCalledTimes(1)
    if (status === 422) {
      expect(submit).toBeEnabled()
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    } else {
      expect(submit).toBeDisabled()
      expect(alert).toBeVisible()
    }
  },
)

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
  'checks UTF-8 limits and retries the submitted source for %i Chinese characters',
  async (size) => {
    const { save, submit } = editProgram(size)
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
    const [id, version, payload] = save.mock.calls[0]
    expect(payload.content).toHaveLength(size)
    save.mockResolvedValueOnce({
      source_id: id,
      version,
      kind: 'script',
      name: '核对',
      digest: 'fixture',
      program_contract: {
        purpose: '计算测试回执',
        input_schema: {
          type: 'object',
          properties: { start_date: { type: 'string' } },
          additionalProperties: false,
        },
        output_schema: {
          type: 'object',
          properties: { days: { type: 'integer' } },
          additionalProperties: false,
        },
        entrypoint: { kind: 'script_file', path: 'receipt.py' },
        environment: { runtime: 'python', version: '3.13', dependencies: [] },
      },
    })
    fireEvent.click(within(alert).getByRole('button', { name: zh.requestFailure.retry }))
    await waitFor(() => expect(save).toHaveBeenCalledTimes(2))
    expect(save.mock.calls[1]).toEqual(save.mock.calls[0])
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
  },
)
