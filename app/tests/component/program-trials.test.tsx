import { WorkbenchError } from '@/components/program-editor/error'
import { pendingSubmission } from '@/components/program-editor/shared/pending-submission'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, expect, it, vi } from 'vitest'
import { DraftTrials } from '@/components/program-editor/shared/program-trials'
import { ProgramComparison } from '@/features/methods/ui/program-comparison'
import { sampleRequest, scopedSamples } from '@/lib/program-editor/samples'
import { ProgramTrials } from '@/features/methods/ui/program-trials'
import { WorkbenchProvider } from '@/lib/workbench/context'
import { type ProgramListing } from '@/lib/program-editor/sources'
import { trialTarget, type TrialReceipt, type TrialSample } from '@/lib/program-editor/trials'
import examples from '@/tests/fixtures/capabilities-v1.samples.json'
import { receipt } from '@/lib/program-editor/trials'
import { readTrial } from '@/lib/workbench/program-trials'
import zh from '@/messages/zh-CN.json'

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }))

const t = zh.programTrial
const owner = crypto.randomUUID()
const source: ProgramListing = {
  access: 'owner',
  source_id: crypto.randomUUID(),
  version: 2,
  digest: 'sha256:' + 'd'.repeat(64),
  kind: 'script',
  name: 'days',
  state: 'active',
  unread: false,
  recommended: false,
  recommendation_basis: 'a'.repeat(64),
  program_contract: {
    purpose: 'days',
    environment: { runtime: 'python', version: '3.13', dependencies: [] },
    entrypoint: { kind: 'script_file', path: 'days.py' },
    input_schema: {
      properties: {
        start: { type: 'string' },
        end: { type: 'string' },
        inclusive: { type: 'boolean' },
      },
      required: ['start', 'end'],
    },
    output_schema: { properties: { days: { type: 'integer' } }, required: ['days'] },
  },
}
const pin = trialTarget(source)
const charge = { maximum: '0.91', currency: 'CNY', payment: 'budget' } as const
const root = '/api/workbench/method-skill-center/program-trials'
const draft = { draft_id: source.source_id, revision: 2, stamp: 'f'.repeat(64), origin: null }
const candidate = {
  ...draft,
  name: source.name,
  kind: source.kind,
  digest: source.digest,
  program_contract: source.program_contract,
}
function page(version = source, editingDraft = false, compareTo?: ProgramListing) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <NextIntlClientProvider locale="zh-CN" messages={zh} timeZone="Asia/Shanghai">
      <QueryClientProvider client={client}>
        <WorkbenchProvider
          user={{ actorId: owner, name: 'Me', email: null }}
          csrfToken="csrf"
          locale="zh-CN"
        >
          {compareTo ? (
            <ProgramComparison version={version} versions={[version, compareTo]} />
          ) : editingDraft ? (
            <DraftTrials draft={draft} />
          ) : (
            <ProgramTrials source={version} editing={false} />
          )}
        </WorkbenchProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  )
}
const trial = (): TrialReceipt => ({
  ...charge,
  trial_id: crypto.randomUUID(),
  source: pin,
  task_id: crypto.randomUUID(),
  attempt_id: crypto.randomUUID(),
  event_id: null,
  created_at: '2026-12-20T11:00:00Z',
  state: 'succeeded',
  waiting_for_capacity: false,
  entry: 'script_file',
  requested_python: '3.13',
  verified_environment: { version: '3.13.14', fingerprint: 'b'.repeat(64) },
  arguments: { start: '2026-01-01', end: '2026-01-03' },
  expected: { days: 3 },
  actual: { days: 2 },
  comparison: 'different',
  received_inputs: [{ name: 'arguments.json', bytes: 41, sha256: 'a'.repeat(64) }],
  amount: '0.030000',
  fee_confirmed: true,
  seconds: '3',
  exit_code: 0,
  capture: { stdout: 'complete', stderr: 'complete' },
  failure: null,
  can_stop: false,
  has_older: false,
})
it('compares verified registered samples and pages each side without dispatching', async () => {
  const next = { ...source, version: 3, digest: 'sha256:' + 'e'.repeat(64) }
  const row = (older = false) => ({
    trial_id: crypto.randomUUID(),
    created_at: '2026-12-21T04:25:17Z',
    state: 'succeeded',
    comparison: 'matched',
    has_older: older,
  })
  const baseline = row()
  const newest = { ...row(true), entry_key: 'function:compute' }
  const seen: string[] = []
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    expect(init.method).toBe('GET')
    const url = new URL(path, 'http://localhost')
    expect(url.pathname).toBe(root + '/comparison')
    const ask = url.searchParams.get('older_candidate')
    seen.push(ask ?? 'latest')
    return Response.json({
      query: {
        source_id: source.source_id,
        version: 3,
        digest: next.digest,
        baseline_version: 2,
        baseline_digest: source.digest,
        older_baseline: null,
        older_candidate: ask,
      },
      baseline,
      candidate: ask ? { ...row(), comparison: 'different' } : newest,
      same_inputs: !!ask,
      same_environment: true,
      same_expectations: ask ? true : null,
      same_outputs: ask ? false : null,
    })
  })
  page(source, false, next)
  fireEvent.change(screen.getByRole('combobox', { name: /将 v2 与其他版本比较/ }), {
    target: { value: '3' },
  })
  await screen.findByText(t.samples.different)
  expect(screen.getByText(t.samples.entry.replace('{entry}', 'function:compute'))).toBeVisible()
  expect(screen.queryByText(t.samples.outputsSame)).toBeNull()
  await click(t.older + ' · v3')
  await screen.findByText(t.samples.outputsChanged)
  expect(screen.getByText(t.samples.expectedSame)).toBeVisible()
  await click(t.latest)
  await screen.findByText(t.samples.different)
  expect(seen).toEqual(['latest', newest.trial_id, 'latest'])
})

it('rejects mismatched versions, trial pages, private fields and unsupported comparisons', () => {
  const query = sampleRequest(source, { ...source, version: 3 }, {})
  const empty = {
    query,
    baseline: null,
    candidate: null,
    same_inputs: null,
    same_outputs: null,
    same_environment: null,
    same_expectations: null,
  }
  const schema = scopedSamples(query)
  expect(schema.safeParse(empty).success).toBe(true)
  for (const change of [
    { query: { ...query, baseline_version: 4 } },
    { query: { ...query, older_baseline: crypto.randomUUID() } },
    { arguments: {} },
    { same_outputs: false },
    { same_inputs: true, same_environment: true, same_outputs: true },
  ])
    expect(schema.safeParse({ ...empty, ...change }).success).toBe(false)
})

async function click(name: string | RegExp) {
  fireEvent.click(await screen.findByRole('button', { name }))
}
afterEach(() => {
  sessionStorage.clear()
  vi.unstubAllGlobals()
})

it('requires an explicit entry, checks the offer and rejects evidence from the other launch', async () => {
  const key = 'function:compute'
  const reviewed: TrialSample[] = []
  vi.stubGlobal('fetch', async (_path: string, init: RequestInit) => {
    if (init.method === 'GET') return Response.json(null)
    const body = JSON.parse(String(init.body))
    reviewed.push(body)
    return Response.json({
      ...charge,
      trial_id: body.trial_id,
      basis: 'a'.repeat(64),
      environment: 'local',
      revision: 1,
      program_epoch: 0,
      per_container_second: '0.01',
      maximum_seconds: 91,
      entry_key: reviewed.length === 1 ? 'script_file' : body.entry_key,
    })
  })
  page({
    ...source,
    program_contract: {
      ...source.program_contract!,
      alternatives: [
        {
          kind: 'function',
          name: 'compute',
          path: 'days.py',
          bindings: { start: 'start', end: 'end', inclusive: 'inclusive' },
          result_field: 'days',
        },
      ],
    },
  })
  await click(/试跑与记录/)
  await screen.findByText(t.empty)
  const select = screen.getByRole('combobox', { name: zh.directRegistry.launch.title })
  expect(select).toHaveValue('')
  fireEvent.change(screen.getByLabelText(/start ·/), { target: { value: '2026-01-01' } })
  fireEvent.change(screen.getByLabelText(/end ·/), { target: { value: '2026-01-03' } })
  await click(t.review)
  expect(reviewed).toHaveLength(0)
  fireEvent.change(select, { target: { value: key } })
  await click(t.review)
  await waitFor(() => expect(reviewed).toHaveLength(1))
  await waitFor(() => expect(select).toBeEnabled())
  expect(screen.queryByRole('button', { name: t.approve })).toBeNull()
  await click(t.review)
  expect(await screen.findByRole('button', { name: t.approve })).toBeEnabled()
  expect(reviewed.map((r) => r.entry_key)).toEqual([key, key])
  expect(select).toBeDisabled()
  expect(receipt.safeParse({ ...trial(), entry_key: key }).success).toBe(false)
})

it('preserves typed values, pins each quote, and retrieves a lost reply only by ID after reopening', async () => {
  const samples: TrialSample[] = []
  const accepted: TrialSample[] = []
  const ids: string[] = []
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    const url = new URL(path, 'http://localhost')
    if (init.method === 'GET') {
      const key = url.searchParams.get('trial_id')
      if (!key) return Response.json(null)
      ids.push(key)
      return Response.json({ ...trial(), trial_id: key })
    }
    const body = JSON.parse(String(init.body)) as TrialSample
    if (path === root + '/review') {
      samples.push(body)
      return Response.json({
        ...charge,
        trial_id: body.trial_id,
        basis: 'e'.repeat(64),
        environment: 'local',
        revision: 1,
        program_epoch: 0,
        per_container_second: '0.01',
        maximum_seconds: 91,
      })
    }
    accepted.push(body)
    throw Error('lost approval reply')
  })
  const first = page()
  await click(/试跑与记录/)
  await screen.findByText(t.empty)
  fireEvent.change(screen.getByLabelText(/start ·/), { target: { value: '2026-01-01' } })
  fireEvent.change(screen.getByLabelText(/end ·/), { target: { value: '2026-01-03' } })
  fireEvent.click(screen.getByLabelText(t.withExpected))
  await click(t.review)
  await screen.findByText(t.invalidFormat)
  expect(samples).toHaveLength(0)
  fireEvent.change(screen.getByLabelText(/days ·/), { target: { value: '2' } })
  await click(t.review)
  await click(t.edit)
  expect(screen.getByLabelText(/days ·/)).toHaveValue('2')
  fireEvent.change(screen.getByLabelText(/days ·/), { target: { value: '3' } })
  await click(t.review)
  const approve = await screen.findByRole('button', { name: t.approve })
  expect(samples[0].trial_id).not.toEqual(samples[1].trial_id)
  expect(samples[1]).toEqual({
    ...pin,
    trial_id: expect.any(String),
    arguments: trial().arguments,
    expected: { days: 3 },
  })
  fireEvent.click(approve)
  fireEvent.click(approve)
  await screen.findByRole('button', { name: t.recover })
  expect(accepted).toEqual([{ ...samples[1], basis: 'e'.repeat(64) }])
  expect(sessionStorage.length).toBe(1)
  expect(sessionStorage.getItem(sessionStorage.key(0)!)).toEqual(samples[1].trial_id)
  first.unmount()
  page()
  await click(/试跑与记录/)
  expect(screen.getByRole('button', { name: t.review })).toBeDisabled()
  await click(t.recover)
  await screen.findByText(new RegExp(t.compare.different))
  expect(screen.getByText(new RegExp(t.state.succeeded))).toBeInTheDocument()
  expect(screen.getByText(/要求 Python 3\.13$/)).toBeVisible()
  expect(screen.getByText(/实测 Python 3\.13\.14/)).toBeVisible()
  fireEvent.click(screen.getByText('环境指纹'))
  expect(screen.getByText('b'.repeat(64))).toBeVisible()
  expect(screen.getByText(/"days": 3/)).toBeVisible()
  expect(screen.getByText(/"days": 2/)).toBeVisible()
  fireEvent.click(screen.getByText(t.inputReceipt.replace('{count}', '1')))
  expect(screen.getByText(/arguments.json · 41/)).toBeVisible()
  expect(screen.getByText('SHA-256 ' + 'a'.repeat(64))).toBeVisible()
  expect(screen.getByText(t.inputMeaning)).toBeVisible()
  expect(ids.every((id) => id === samples[1].trial_id)).toBe(true)
  expect(accepted).toHaveLength(1)
  expect(sessionStorage.length).toBe(0)
})

it('shows a verified output before its meter and keeps only the scoped status on a failed refresh', async () => {
  const row: TrialReceipt = { ...trial(), amount: null, seconds: null, fee_confirmed: false }
  expect(receipt.safeParse({ ...row, fee_confirmed: true }).success).toBe(false)
  expect(receipt.safeParse({ ...row, amount: '0' }).success).toBe(false)
  expect(receipt.safeParse({ ...row, seconds: '0' }).success).toBe(false)
  const requests: string[] = []
  const replies = [200, 503, 403, 503, 200]
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    requests.push(init.method!)
    const status = replies.shift()
    return status === 200 ? Response.json(row) : new Response(null, { status })
  })
  page({ ...source, state: 'disabled' })
  await click(/试跑与记录/)
  await screen.findByText(t.meterPending, { exact: false })
  expect(screen.getByText(/"days": 2/)).toBeVisible()
  await click(t.refresh)
  expect(await screen.findByText(/上次核对于/)).toBeVisible()
  expect(screen.getByText(row.trial_id)).toBeVisible()
  expect(screen.getByText(new RegExp(t.state.succeeded))).toBeVisible()
  expect(screen.getByText(new RegExp(t.compare.different))).toBeVisible()
  expect(screen.queryByText(/"days": 2/)).toBeNull()
  await click(t.refresh)
  await waitFor(() => expect(screen.queryByText(row.trial_id)).toBeNull())
  await click(t.refresh)
  await waitFor(() => expect(screen.getByRole('button', { name: t.refresh })).toBeEnabled())
  expect(screen.queryByText(row.trial_id)).toBeNull()
  Object.assign(row, { amount: '0.030000', seconds: '3', fee_confirmed: true })
  await click(t.refresh)
  await screen.findByText(/已核费用 0.030000 CNY/)
  expect(requests).toEqual(['GET', 'GET', 'GET', 'GET', 'GET'])
})

it('keeps a completed result while refreshing only its outstanding cost', async () => {
  const row = { ...trial(), fee_confirmed: false }
  const methods: string[] = []
  vi.stubGlobal('fetch', async (_: string, init: RequestInit) => {
    methods.push(init.method!)
    return Response.json(row)
  })
  page({ ...source, state: 'disabled' })
  await click(/试跑与记录/)
  expect(await screen.findByText(/费用待核，当前估算 0\.030000 CNY/)).toBeVisible()
  expect(screen.queryByText(/已核费用/)).toBeNull()
  expect(screen.getByText(new RegExp(t.state.succeeded))).toBeVisible()
  row.fee_confirmed = true
  await click(t.refresh)
  expect(await screen.findByText(/已核费用 0\.030000 CNY/)).toBeVisible()
  expect(screen.getByText(new RegExp(t.compare.different))).toBeVisible()
  expect(methods).toEqual(['GET', 'GET'])
  expect(receipt.safeParse({ ...row, fee_confirmed: undefined }).success).toBe(false)
  expect(
    receipt.safeParse({
      ...row,
      state: 'failed',
      actual: null,
      amount: null,
      comparison: 'unavailable',
    }).success,
  ).toBe(false)
})

it('separates a verified capacity wait from a running job and never shows another result', async () => {
  expect(receipt.safeParse(trial()).success).toBe(true)
  expect(receipt.safeParse({ ...trial(), waiting_for_capacity: undefined }).success).toBe(false)
  const row: TrialReceipt = {
    ...trial(),
    state: 'queued',
    waiting_for_capacity: true,
    verified_environment: null,
    received_inputs: null,
    actual: null,
    comparison: 'pending',
    amount: null,
    fee_confirmed: false,
    seconds: null,
    exit_code: null,
    capture: null,
    can_stop: true,
  }
  expect(receipt.safeParse(row).success).toBe(true)
  for (const conflict of [
    { seconds: '4' },
    { actual: { days: 2 } },
    { state: 'running' },
    { attempt_id: null },
    { amount: '1' },
    { received_inputs: trial().received_inputs },
  ]) {
    expect(receipt.safeParse({ ...row, ...conflict }).success).toBe(false)
  }
  vi.stubGlobal('fetch', async () => Response.json(row))
  page(source)
  await click(/试跑与记录/)
  expect(await screen.findByText(t.waitingForCapacity)).toBeVisible()
  expect(screen.getByRole('button', { name: t.stop })).toBeEnabled()
  expect(screen.queryByText(t.unverifiedEnvironment)).toBeNull()
  expect(screen.queryByText(t.inputUnconfirmed)).toBeNull()
})

it('sends only the selected attempt when stopping and keeps an unconfirmed stop pending', async () => {
  const row: TrialReceipt = {
    ...trial(),
    state: 'running',
    verified_environment: null,
    received_inputs: null,
    actual: null,
    comparison: 'pending',
    amount: null,
    fee_confirmed: false,
    seconds: null,
    exit_code: null,
    capture: null,
    can_stop: true,
  }
  const commands: unknown[] = []
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    if (init.method === 'POST') {
      commands.push([path.split('?')[0], JSON.parse(String(init.body))])
      row.state = 'stopping'
      row.can_stop = false
    }
    return Response.json(row)
  })
  page({ ...source, state: 'disabled' })
  await click(/试跑与记录/)
  expect(screen.queryByRole('button', { name: t.review })).toBeNull()
  await click(t.stop)
  expect(screen.getByText(t.inputUnconfirmed)).toBeVisible()
  expect(screen.getByText('实际运行环境未核实')).toBeVisible()
  await click(t.keep)
  expect(commands).toEqual([])
  await click(t.stop)
  await click(t.confirmStop)
  await waitFor(() => expect(screen.getByText(new RegExp(t.state.stopping))).toBeVisible())
  expect(commands).toEqual([[root + '/' + row.trial_id + '/stop', { attempt_id: row.attempt_id }]])
  expect(screen.queryByText(t.actual)).toBeNull()
})
it.each([
  'entry',
  'environment',
  'exit',
  'missing',
  'incomplete',
  'encoding',
  'format',
  'schema',
  'timeout',
] as const)('reports %s separately from the comparison and metering', async (failure) => {
  const row: TrialReceipt = {
    ...trial(),
    state: 'failed',
    verified_environment: failure === 'environment' ? null : trial().verified_environment,
    actual: null,
    comparison: 'unavailable',
    exit_code: failure === 'exit' ? 7 : null,
    failure,
  }
  vi.stubGlobal('fetch', async () => Response.json(row))
  page({ ...source, state: 'disabled' })
  await click(/试跑与记录/)
  expect(await screen.findByText(t.failure[failure])).toBeVisible()
  expect(screen.getByText(/0\.030000 CNY/)).toBeVisible()
  expect(screen.queryByText(t.actual)).toBeNull()
})
it('requires exact matching environment evidence for a successful trial', () => {
  const valid = trial()
  expect(receipt.safeParse(valid).success).toBe(true)
  for (const verified_environment of [
    null,
    { ...valid.verified_environment, version: '3.13' },
    { ...valid.verified_environment, version: '3.12.14' },
    { ...valid.verified_environment, fingerprint: 'test' },
  ]) {
    expect(receipt.safeParse({ ...valid, verified_environment }).success).toBe(false)
  }
  expect(receipt.safeParse({ ...valid, requested_python: '3.13.1' }).success).toBe(false)
  expect(receipt.safeParse({ ...valid, environment: '3.13' }).success).toBe(false)
})

it('warns when diagnostics were truncated without hiding verified file delivery', async () => {
  vi.stubGlobal('fetch', async () =>
    Response.json({ ...trial(), capture: { stdout: 'complete', stderr: 'truncated' } }),
  )
  page({ ...source, state: 'disabled' })
  await click(/试跑与记录/)
  expect(await screen.findByText(t.capture.stderr + ' · ' + t.capture.truncated)).toBeVisible()
  expect(screen.getByText(t.actual)).toBeVisible()
})
it('rejects a result for a different program version or a different trial', async () => {
  const row = trial()
  vi.stubGlobal('fetch', async () => Response.json(row))
  await expect(readTrial({ ...pin, version: 3 })).rejects.toMatchObject({
    code: 'contract_invalid',
  })
  await expect(readTrial(pin, { trial_id: crypto.randomUUID() })).rejects.toMatchObject({
    code: 'contract_invalid',
  })
})

it('checks the saved draft on demand and never sends code or registration data with the sample', async () => {
  const requests: string[] = []
  const posts: TrialSample[] = []
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    requests.push(path)
    const url = new URL(path, 'http://localhost')
    if (url.pathname.endsWith('/candidate'))
      return Response.json({ source: candidate, baseline: true })
    if (init.method === 'GET') return Response.json(null)
    const body = JSON.parse(String(init.body)) as TrialSample
    posts.push(body)
    if (path === root + '/review')
      return Response.json({
        ...charge,
        trial_id: body.trial_id,
        basis: 'e'.repeat(64),
        environment: 'local',
        revision: 1,
        program_epoch: 0,
        per_container_second: '0.01',
        maximum_seconds: 91,
      })
    return Response.json({ ...trial(), trial_id: body.trial_id, source: trialTarget(candidate) })
  })
  page(source, true)
  expect(requests).toEqual([])
  await click(/试跑草稿/)
  await screen.findByText(t.empty)
  expect(requests[0]).toContain('/' + draft.draft_id + '/candidate?revision=2&stamp=' + draft.stamp)
  expect(requests[1]).toContain('draft_id=' + draft.draft_id)
  expect(posts).toHaveLength(0)
  fireEvent.change(screen.getByLabelText(/start ·/), { target: { value: '2026-01-01' } })
  fireEvent.change(screen.getByLabelText(/end ·/), { target: { value: '2026-01-03' } })
  await click(t.review)
  expect(await screen.findByText('确认试跑 days · 草稿修订 2')).toBeVisible()
  await click(t.approve)
  await waitFor(() => expect(posts).toHaveLength(2))
  expect(posts[0]).toEqual({
    ...trialTarget(candidate),
    trial_id: expect.any(String),
    arguments: { start: '2026-01-01', end: '2026-01-03' },
    expected: null,
  })
  expect(posts[1]).toEqual({ ...posts[0], basis: 'e'.repeat(64) })
})

it('blocks a non-baseline candidate and ignores registered or stale trial responses', async () => {
  vi.stubGlobal('fetch', async (path: string) =>
    Response.json(path.includes('/candidate?') ? { source: candidate, baseline: false } : null),
  )
  page(source, true)
  await click(/试跑草稿/)
  expect(await screen.findByText(t.needsGrant)).toBeVisible()
  expect(screen.queryByRole('button', { name: t.review })).toBeNull()
  vi.stubGlobal('fetch', async () => Response.json(trial()))
  await expect(readTrial(trialTarget(candidate))).rejects.toMatchObject({
    code: 'contract_invalid',
  })
  vi.stubGlobal('fetch', async () =>
    Response.json({ ...trial(), source: { ...trialTarget(candidate), revision: 1 } }),
  )
  await expect(readTrial(trialTarget(candidate))).rejects.toMatchObject({
    code: 'contract_invalid',
  })
})

it('only submits original references, reviews the source and shows runtime and cleanup separately', async () => {
  const first = examples.AvailableOriginals.items[0]
  const ref = { call_id: first.target.call_id, basis: first.basis }
  const seen: TrialSample[] = []
  const row = {
    ...trial(),
    originals: [
      { ...first, cleared_at: '2026-12-21T01:01:01Z', program_received_at: '2026-12-21T01:01:00Z' },
    ],
  }
  const { name, bytes, sha256 } = first.target.file
  expect(receipt.safeParse(row).success).toBe(false)
  row.received_inputs!.push({ name, bytes, sha256 })
  expect(receipt.safeParse(row).success).toBe(true)
  expect(
    receipt.safeParse({ ...row, originals: [{ ...row.originals[0], program_received_at: null }] })
      .success,
  ).toBe(false)
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    if (path === root + '/originals') return Response.json(examples.AvailableOriginals)
    if (init.method === 'GET') return Response.json(path.includes(row.trial_id) ? row : null)
    const body = JSON.parse(String(init.body))
    seen.push(body)
    expect(body.originals).toEqual([ref])
    row.trial_id = body.trial_id
    if (path === root + '/review')
      return Response.json({
        ...charge,
        originals: [first],
        trial_id: body.trial_id,
        basis: 'e'.repeat(64),
        environment: 'local',
        revision: 1,
        program_epoch: 0,
        per_container_second: '0.01',
        maximum_seconds: 91,
      })
    return Response.json(row)
  })
  page()
  await click(/试跑与记录/)
  await screen.findByText(t.empty)
  await click(/选择暂存原件/)
  fireEvent.click(await screen.findByRole('checkbox', { name: /shipments.csv/ }))
  fireEvent.change(screen.getByLabelText(/start ·/), { target: { value: '2026-01-01' } })
  fireEvent.change(screen.getByLabelText(/end ·/), { target: { value: '2026-01-03' } })
  await click(t.review)
  expect(await screen.findByText(t.files.consent)).toBeVisible()
  expect(screen.getByText(new RegExp(first.target.workspace_revision))).toBeVisible()
  expect(seen).toHaveLength(1)
  await click(t.approve)
  expect(await screen.findByText(/执行环境已收件/)).toBeVisible()
  expect(screen.getByText(/工作区已清退/)).toBeVisible()
  expect(screen.getByText(row.task_id)).toBeVisible()
  expect(screen.getByText(t.files.scope)).toBeVisible()
  expect(seen).toHaveLength(2)
})

it.each(['busy_before_acceptance', 'rate_limited'])(
  'separates rejected and uncertain 429 receipts (%s)',
  async (code) => {
    const key = crypto.randomUUID()
    const id = crypto.randomUUID()
    const pending = pendingSubmission(key)
    const send = vi.fn(async () => {
      throw new WorkbenchError(code, 429)
    })
    await expect(pending.submit(send, id)).rejects.toMatchObject({ code })
    expect(pending.read()).toBe(code === 'busy_before_acceptance' ? null : id)
    expect(send).toHaveBeenCalledOnce()
  },
)
