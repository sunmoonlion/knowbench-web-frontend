import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { expect, it, vi, afterEach } from 'vitest'
import { AgentDetails } from '@/components/workbench/agent-details'
import { executionEvidenceSchema } from '@/contracts/workbench-v2'
import messages from '@/messages/zh-CN.json'

const source = {
  event: crypto.randomUUID(),
  session: crypto.randomUUID(),
  participant_id: crypto.randomUUID(),
  work_id: crypto.randomUUID(),
  definition_id: 'knowbench.default',
  definition_version: '1',
  human_role: 'session_owner',
  ai_role: 'interactor',
  role_version: '1',
} as const
const record = {
  receipts: [],
  source_id: source.event,
  session_id: source.session,
  path: 'agent',
  planned: { provider: 'vendor', model: 'planned-v1' },
  reported_model: 'actual-v2',
  reported_provider: 'provider',
  model_source: 'executor',
  reported_family: 'verified-2',
  enabled_tools: ['approved-only'],
  calls: { command: 1 },
  reported_tokens: 42,
  ledger_amount: null,
  ledger_currency: null,
}
function view(event = source.event) {
  return (
    <NextIntlClientProvider messages={messages} locale="zh-CN" timeZone="Asia/Shanghai">
      <AgentDetails assignment={{ ...source, event }} />
    </NextIntlClientProvider>
  )
}
afterEach(() => vi.unstubAllGlobals())
it('按原事件读取，改看另一条后拒绝迟到和串单的结果', async () => {
  let resolve!: (value: Response) => void
  const pending = new Promise<Response>((r) => {
    resolve = r
  })
  const read = vi.fn().mockReturnValueOnce(pending).mockResolvedValueOnce(Response.json(record))
  vi.stubGlobal('fetch', read)
  const page = render(view())
  expect(read).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('执行信息'))
  await waitFor(() => expect(read).toHaveBeenCalledTimes(1))
  const second = crypto.randomUUID()
  page.rerender(view(second))
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
  expect(read.mock.calls[0][1].signal.aborted).toBe(true)
  expect(read.mock.calls[1][0]).toContain(second)
  resolve(Response.json(record))
  expect(await screen.findByText('暂时无法读取原记录。')).toBeVisible()
  expect(screen.queryByText(/actual-v2/)).toBeNull()
})
it('重新核对前清空原数据，权限收回不留旧用量，无回执不补零', async () => {
  const read = vi
    .fn()
    .mockResolvedValueOnce(Response.json(record))
    .mockResolvedValueOnce(Response.json({ code: 'not_found' }, { status: 404 }))
  vi.stubGlobal('fetch', read)
  render(view())
  fireEvent.click(screen.getByText('执行信息'))
  expect(await screen.findByText('vendor / planned-v1')).toBeVisible()
  expect(screen.getByText(/actual-v2/)).toBeVisible()
  expect(screen.getByText('verified-2')).toBeVisible()
  expect(screen.getByText('approved-only')).toBeVisible()
  expect(screen.getByText('执行命令 × 1')).toBeVisible()
  expect(screen.getByText('42')).toBeVisible()
  expect(screen.getByText('预算账扣减').nextSibling?.textContent).toBe('待核')
  fireEvent.click(screen.getByText('重新核对'))
  expect(screen.queryByText(/actual-v2/)).toBeNull()
  expect(await screen.findByText('暂时无法读取原记录。')).toBeVisible()
  expect(screen.queryByText('42')).toBeNull()
  expect(
    read.mock.calls.every(
      ([url, init]) =>
        init.method === 'GET' && url.endsWith('/events/' + source.event + '/execution'),
    ),
  ).toBe(true)
  expect(
    executionEvidenceSchema.safeParse({ ...record, credential_id: 'unnecessary' }).success,
  ).toBe(false)
})

it('程序直调按原回执更新，待核时不补金额或模型，不展示重复的调用数', async () => {
  const attempt = {
    event: source.event,
    session: source.session,
    human_role: 'not_required',
    ai_role: 'not_required',
  } as const
  const pending = {
    ...record,
    path: 'program',
    planned: null,
    reported_model: null,
    reported_provider: null,
    reported_family: null,
    enabled_tools: null,
    calls: null,
    reported_tokens: null,
    model_source: null,
    operation_status: 'unknown',
    script_usage: { stop_requested: false, container: 'pending', seconds: null },
  }
  const read = vi
    .fn()
    .mockResolvedValueOnce(Response.json(pending))
    .mockResolvedValueOnce(
      Response.json({
        ...pending,
        operation_status: 'succeeded',
        script_usage: { stop_requested: false, container: 'ended', seconds: '4' },
        ledger_amount: '0.040000',
        ledger_currency: 'CNY',
      }),
    )
  vi.stubGlobal('fetch', read)
  render(
    <NextIntlClientProvider messages={messages} locale="zh-CN" timeZone="Asia/Shanghai">
      <AgentDetails assignment={attempt} />
    </NextIntlClientProvider>,
  )
  fireEvent.click(screen.getByText('执行信息'))
  expect(await screen.findByText('结果未知，需核对原调用')).toBeVisible()
  expect(screen.getByText('退出和用量待核实')).toBeVisible()
  expect(screen.getByText('预算账扣减').nextSibling?.textContent).toBe('待核')
  expect(screen.queryByText('实际回报')).toBeNull()
  fireEvent.click(screen.getByText('重新核对'))
  expect(await screen.findByText('调用成功')).toBeVisible()
  expect(screen.getByText('0.040000 CNY')).toBeVisible()
  expect(screen.getByText('4 秒')).toBeVisible()
  expect(screen.getByText('已确认退出')).toBeVisible()
  for (const bad of [
    { container: 'pending', seconds: '0' },
    { container: 'not_started', seconds: '4' },
    { container: 'ended', seconds: null },
    { container: 'ended', seconds: '4', pod_uid: 'private' },
  ]) {
    expect(
      executionEvidenceSchema.safeParse({
        ...pending,
        script_usage: { ...bad, stop_requested: true },
      }).success,
    ).toBe(false)
  }
  expect(screen.queryByText('已记录操作')).toBeNull()
  expect(read.mock.calls.map(([, init]) => init.method)).toEqual(['GET', 'GET'])
  expect(
    executionEvidenceSchema.safeParse({ ...pending, operation_status: 'running' }).success,
  ).toBe(false)
})

it('分开标明另行指派、执行隔离和模型家族，查证时不沿用上次结论', async () => {
  const attempt = {
    ...source,
    ai_role: 'reviewer',
    human_role: 'not_required',
    role_phase: 'blind',
  } as const
  const reply = {
    ...record,
    planned: { provider: 'provider', model: 'actual-v2' },
    model_source: 'provider',
    member: 'separate',
    isolation_check: 'verified',
    family_check: 'different',
    operation_status: 'succeeded',
  }
  const read = vi
    .fn()
    .mockResolvedValueOnce(Response.json(reply))
    .mockResolvedValueOnce(
      Response.json({ ...reply, isolation_check: 'unverified', family_check: 'unverified' }),
    )
    .mockResolvedValueOnce(
      Response.json({ ...reply, reported_family: null, family_check: 'model_changed' }),
    )
  vi.stubGlobal('fetch', read)
  render(
    <NextIntlClientProvider messages={messages} locale="zh-CN" timeZone="Asia/Shanghai">
      <AgentDetails assignment={attempt} />
    </NextIntlClientProvider>,
  )
  fireEvent.click(screen.getByText('执行信息'))
  expect(await screen.findByText('本单另行指派的参与者')).toBeVisible()
  expect(screen.getByText('盲审')).toBeVisible()
  expect(screen.getByText(/已核实本次与前序尝试/)).toBeVisible()
  expect(screen.getByText(/已核对双方回执/)).toBeVisible()
  fireEvent.click(screen.getByText('重新核对'))
  expect(await screen.findByText(/暂时无法确认执行隔离/)).toBeVisible()
  expect(screen.getByText(/原回执不足/)).toBeVisible()
  expect(screen.queryByText(/已核对双方回执/)).toBeNull()
  fireEvent.click(screen.getByText('重新核对'))
  expect(await screen.findByText(/实报模型与原约定不符/)).toBeVisible()
  expect(screen.queryByText('verified-2')).toBeNull()
  expect(screen.getByText('模型家族').nextSibling?.textContent).toBe('待核')
  expect(read.mock.calls.map(([, init]) => init.method)).toEqual(['GET', 'GET', 'GET'])
})
