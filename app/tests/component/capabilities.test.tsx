import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ConnectionDefaults } from '@/features/methods/ui/connection-defaults'
import { AuthorizationResult } from '@/features/methods/ui/connection-results'
import { Installation } from '@/features/methods/ui/installation'
import { MethodSkillCenterSection } from '@/features/methods'
import { MethodConnectionPreview } from '@/components/workbench/method-connection-preview'
import { ExternalHistory } from '@/features/agents'
import {
  CapabilityActionCard,
  PendingConnectorAction,
} from '@/components/workbench/capability-action-card'
import { CapabilityPanel } from '@/components/workbench/capability-panel'
import { ReadApprovalControl } from '@/components/workbench/read-approval-control'
import type { ResourceUnit } from '@/lib/workbench/method-skill-center'
import { WorkbenchProvider } from '@/lib/workbench/context'
import zh from '@/messages/zh-CN.json'
import fixtures from '@/tests/fixtures/capabilities-v1.samples.json'
import type { Selection, CapabilityCall } from '@/lib/workbench/capabilities'
import { callSchema, selectionSchema, selectionPutSchema } from '@/lib/workbench/capabilities'

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(queryString),
}))
let catalogConflict = false
let modelItems = structuredClone(fixtures.FormalMethodCatalogResponse.items)
function toolDetail(call: CapabilityCall) {
  if (call.detail.execution_kind === 'registry_script') throw new Error('Expected a tool fixture')
  return call.detail
}
function installationSamples() {
  return structuredClone({
    ...fixtures.InstallationView,
    assets: [fixtures.Asset, fixtures.Selection.available_skills[0]] as const,
  })
}
const handoff = '21111111-1111-4111-8111-111111111111'
let queryString = ''
let returned = false
const opened = {
  reference: handoff,
  kind: 'mcp',
  source: 'current',
  status: 'open',
  expires_at: '2030-01-01T00:00:00Z',
  result_revision: 0,
  authorization_id: null,
  asset_id: null,
  asset_revision: null,
  location: {
    session_id: '22222222-2222-4222-8222-222222222222',
    need_id: null,
    project_id: null,
    commission_id: null,
    task_id: null,
    request_id: null,
  },
}
let catalog: ReturnType<typeof installationSamples>,
  selection: Selection,
  calls: { calls: CapabilityCall[] }
const writes: { path: string; body: Record<string, unknown>; headers: unknown }[] = []
const impact = {
  chat: 1,
  work: 2,
  sessions: 0,
  tasks: 0,
  approvals: 0,
  in_flight: 0,
  unknown: 0,
  read_grants: 0,
  listing: false,
}
const clients: QueryClient[] = []
let withdrawn: Record<string, unknown> | null = null
let loseWithdrawal = false
function page(child: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  clients.push(client)
  return render(
    <NextIntlClientProvider locale="zh-CN" messages={zh} timeZone="Asia/Shanghai">
      <QueryClientProvider client={client}>
        <WorkbenchProvider
          csrfToken="csrf-fixture"
          locale="zh-CN"
          user={{ actorId: fixtures.Call.owner_actor_id, name: 'Fixture', email: null }}
        >
          {child}
        </WorkbenchProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>,
  )
}
beforeEach(() => {
  catalogConflict = false
  modelItems = structuredClone(fixtures.FormalMethodCatalogResponse.items)
  catalog = installationSamples()
  selection = selectionSchema.parse(structuredClone(fixtures.Selection))
  calls = { calls: [callSchema.parse(structuredClone(fixtures.Call))] }
  writes.length = 0
  withdrawn = null
  loseWithdrawal = false
  sessionStorage.clear()
  queryString = ''
  returned = false
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit = {}) => {
      const path = String(input)
      if (path.endsWith('/resources/specialties'))
        return Response.json({
          classification_revision: 3,
          industries: [{ code: 'ind_bank', label: 'Bank', parent: null, active: true }],
          specialties: [
            { code: 'spc_loan', industry: 'ind_bank', label: 'Loans', parent: null, active: true },
          ],
        })
      if (path.includes('/operations/wording?')) {
        return Response.json({
          basis: 'b'.repeat(64),
          description: 'Private notice text',
          version: '1',
          role: 'executor',
          connection: 'My own model',
          provider: 'test',
          model: 'chosen',
          destination: 'https://example.test/v1/responses',
          currency: 'CNY',
          maximum: '2.5',
          price_as_of: 'today',
          payer: 'personal_external',
        })
      }
      if (path.endsWith('/handoffs')) {
        const body = JSON.parse(String(init.body))
        writes.push({ path, body, headers: init.headers })
        return Response.json({
          ...opened,
          kind: body.kind,
          location: { ...opened.location, session_id: selection.session_id },
        })
      }
      if (path.endsWith('/handoffs/' + handoff + '/cancel'))
        return Response.json({ ...opened, status: 'cancelled', result_revision: 1 })
      if (path.endsWith('/handoffs/' + handoff))
        return Response.json({
          ...opened,
          location: {
            ...opened.location,
            ...(queryString ? {} : { session_id: selection.session_id }),
          },
          ...(returned
            ? {
                status: 'completed',
                asset_id: catalog.assets[0].id,
                asset_revision: 1,
                result_revision: 1,
              }
            : {}),
        })
      if (path === '/api/web/v1/cross-app/links')
        return Response.json({
          app: 'knowbench',
          targets: { knowservice: { web_base_url: 'https://account.example.test' } },
        })
      if (init.method && init.method !== 'GET') {
        const body = JSON.parse(String(init.body))
        if (path.endsWith('/resources/search'))
          return Response.json({
            items: [
              {
                kind: 'mcp',
                id: catalog.assets[0].id,
                revision: 1,
                name: 'Office mail',
                attention: false,
                version: null,
                account: 'office@example.test',
                purpose: '',
                status: 'active',
                changed_at: null,
              },
            ],
            source_count: 1,
            unit_count: 1,
            skill_count: 0,
            total: 1,
            revision: 'f'.repeat(64),
            checked_at: '2026-12-16T04:00:00Z',
          })
        if (path.endsWith('/grants/search')) {
          return Response.json({
            checked_at: '2026-12-16T04:00:00Z',
            matched: 0,
            unverified: 0,
            gaps: [],
            items: [],
            cursor: null,
          })
        }
        writes.push({ path, body, headers: init.headers })
        if (path.endsWith('/authorizations'))
          return Response.json({ authorization_url: 'http://accounts.example.test/approve' })
        if (path.endsWith('/withdrawals')) {
          const item = calls.calls[0]
          toolDetail(item).approval!.revoked = true
          withdrawn = { ...body, approval_id: item.id, withdrawn_at: '2026-12-16T04:00:00Z' }
          if (loseWithdrawal) throw new Error('lost response')
          return Response.json(withdrawn)
        }
        if (path.endsWith('/decision')) {
          if (body.remember_read) toolDetail(calls.calls[0]).approval!.granted = true
          calls.calls[0].status = 'succeeded'
          return Response.json(calls.calls[0])
        }
        if (path.endsWith('/cancel')) {
          calls.calls[0].detail.result = { stop_requested: true }
          return Response.json(calls.calls[0])
        }
        if (path.endsWith('/operations/wording')) {
          return Response.json({
            operation_id: body.operation_id,
            task_id: '713b1146-8c17-4f03-9a40-772e6d602847',
            attempt_id: null,
            revision: body.revision,
            model: 'chosen',
            provider: 'test',
            maximum: '2.5',
            currency: 'CNY',
            request_time: '2026-12-19T01:00:00Z',
            state: 'queued',
            meter: 'not_called',
            tokens: null,
            estimated: null,
          })
        }
        if (path.endsWith('/operations/labels')) {
          const label = {
            audience: 'personal',
            revision: 1,
            source: 'owner',
            wording: body.wording,
          }
          Object.assign(catalog.operation_evidence, {
            [catalog.assets[0].detail.tools[0].key]: {
              effect: 'send',
              eligibility: 'active',
              operation_version: '1',
              agent_approved: true,
              direct_approved: false,
              verified_zero_cost: false,
              resource_fields: [{ role: 'recipient', path: ['to'] }],
              attachment_field: null,
              descriptor_digest: 'c'.repeat(64),
              label,
            },
          })
          return Response.json(label)
        }
        if (path.endsWith('/refresh')) {
          const asset = catalog.assets.find((a) => path.includes(a.id))!
          return Response.json({
            connection_id: asset.id,
            revision: asset.revision,
            publication_revision: asset.revision + 1,
            status: 'complete',
            discovery_id: crypto.randomUUID(),
            last_checked_at: null,
            finished_at: null,
            held: [],
            changes: [],
            unread: false,
          })
        }
        if (path.endsWith('/changes')) {
          const asset = catalog.assets.find((a) => path.includes(a.id))!
          const revision = asset.revision
          asset.status = 'disconnected'
          asset.revision += 1
          return Response.json({
            impact,
            connection_id: asset.id,
            revision,
            action: body.action,
            operation_id: body.operation_id,
            status: 'disconnected',
            external: 'self',
            publication_revision: asset.revision,
            discovery_id: null,
            started_at: '2026-12-18T08:00:00Z',
            finished_at: '2026-12-18T08:00:01Z',
          })
        }
        if (path.includes('/method-skill-center/skills/') && path.endsWith('/decisions')) {
          const asset = catalog.assets.find((a) => path.includes(a.id))!
          if (body.action === 'remove') asset.status = 'disconnected'
          asset.revision += 1
          return Response.json({
            asset_id: asset.id,
            previous_id: asset.id,
            installation_id: asset.id,
            revision: asset.revision,
            action: body.action,
            operation_id: body.operation_id,
            uses: [],
            current_uses: [],
            changed_at: '2026-12-18T09:00:00Z',
          })
        }
        if (path.endsWith('/skill-imports')) {
          const repo = body.source.kind === 'repository'
          const write = body.source.kind === 'written'
          return Response.json({
            preview_id: body.preview_id,
            kind: body.source.kind,
            expires_at: '2026-12-18T09:00:00Z',
            count: 1,
            total: 1,
            repository: repo ? 'https://github.com/owner/repo' : null,
            commit: repo ? 'a'.repeat(40) : null,
            candidates: [
              {
                path: repo ? 'skills/notice' : '',
                name: write ? null : 'notice',
                version: body.source.kind === 'zip' ? '1' : null,
                description: write ? null : 'Notice guidance',
                digest: 'b'.repeat(64),
                requirements: [],
                files: [
                  { path: 'SKILL.md', size: 2, sha256: '1'.repeat(64), media_type: 'text/plain' },
                ],
                scripts: repo ? ['scripts/helper.py'] : [],
                nested: [],
                instructions: write ? body.source.content : 'Review recipients before use.',
              },
            ],
          })
        }
        if (path.includes('/skill-imports/') && init.method === 'DELETE')
          return new Response(null, { status: 204 })
        if (path.includes('/skill-imports/') && path.endsWith('/confirm'))
          return Response.json(
            { ...catalog.assets[1], operation_id: body.operation_id, classification: null },
            { status: 201 },
          )
        if (path.endsWith('/capabilities')) {
          const { tool_proofs, ...fields } = body
          selection = {
            ...selection,
            ...fields,
            tools: Object.keys(tool_proofs),
            revision: selection.revision + 1,
          }
          return Response.json(selection)
        }
      }
      if (path.endsWith('/instructions')) return Response.json('Stored instruction text')
      if (path.startsWith('/api/workbench/read-approvals/')) {
        const item = calls.calls[0]
        if (path.includes('/withdrawals/')) {
          expect(path).toBe(
            '/api/workbench/read-approvals/' + item.id + '/withdrawals/' + withdrawn?.operation_id,
          )
          return Response.json(withdrawn)
        }
        return Response.json({
          approval_id: item.id,
          session_id: item.session_id,
          task_id: null,
          revision: 'b'.repeat(64),
          expires_at: toolDetail(item).approval!.read_until,
          operation: 'read_record',
          resources: toolDetail(item).approval!.resources,
          state: withdrawn ? 'withdrawn' : 'approved',
          receipt: withdrawn,
          impact: { succeeded: 2, unknown: 1, failed: 0, in_flight: 0, pending: 0, independent: 1 },
        })
      }
      if (path.endsWith('/formal-methods')) {
        if (catalogConflict) return Response.json({ code: 'stale_state_version' }, { status: 409 })
        return Response.json({ items: modelItems })
      }
      if (path.endsWith('/formal-method-calls')) return Response.json({ calls: [] })
      if (path.includes('/capability-calls?call_id=')) {
        const id = new URL(path, 'http://localhost').searchParams.get('call_id')
        return Response.json({ calls: calls.calls.filter((call) => call.id === id) })
      }
      if (path.endsWith('/capability-calls')) return Response.json(calls)
      if (path.includes('/sessions/')) return Response.json(selection)
      if (path.includes('/method-skill-center/skills/') && path.includes('/impact?action=')) {
        const a = catalog.assets.find((a) => path.includes(a.id))!
        return Response.json({
          pin: { asset_id: a.id, installation_id: a.id, revision: a.revision },
          action: new URL(path, 'http://localhost').searchParams.get('action'),
          target: a.id,
          sessions: [],
          methods: [],
          uses: [],
          basis: 'a'.repeat(64),
        })
      }
      if (path.includes('/impact?action=')) {
        const asset = catalog.assets.find((a) => path.includes(a.id))!
        return Response.json({
          impact,
          connection_id: asset.id,
          action: new URL(path, 'http://localhost').searchParams.get('action'),
          revision: asset.revision,
          basis: 'a'.repeat(64),
          affected: [],
        })
      }
      if (path.includes('/method-skill-center/services/')) {
        const url = new URL(path, 'http://localhost')
        const sample = fixtures.PublicOperations
        expect(url.pathname).toBe(
          '/api/workbench/method-skill-center/services/' + sample.service_id + '/operations',
        )
        expect(url.searchParams.get('basis')).toBe(sample.listing.digest)
        return Response.json(
          url.searchParams.get('q') === 'missing' ? { ...sample, total: 0, items: [] } : sample,
        )
      }
      if (path.includes('/method-skill-center/installations/')) {
        const id = new URL(path, 'http://localhost').searchParams.get('asset_id')
        const { assets, ...form } = catalog
        return Response.json({
          ...form,
          asset: assets.find((a) => a.id === id) ?? null,
          requirements: [
            {
              name: 'send',
              url: fixtures.Asset.detail.url,
              service: 'Office mail',
              descriptor_digest: 'b'.repeat(64),
              effect: 'send',
              argument_fields: ['to'],
              open_arguments: false,
              resource_fields: [{ role: 'recipient', path: ['to'] }],
              attachment_field: null,
            },
          ],
        })
      }
      throw new Error(`Unexpected request ${path}`)
    }),
  )
})
afterEach(() => {
  clients.forEach((c) => c.clear())
  clients.length = 0
  vi.unstubAllGlobals()
})

it('displays and approves a host method call using its exact existing approval', async () => {
  calls.calls[0] = callSchema.parse(structuredClone(fixtures.HostCall))
  const detail = toolDetail(calls.calls[0])
  page(<CapabilityPanel sessionId={selection.session_id} />)
  fireEvent.click(await screen.findByRole('button', { name: zh.capabilities.thisRun }))
  expect(await screen.findByText(zh.capabilities.formalMethodCall)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.allowOnce }))
  await waitFor(() => expect(writes.some((w) => w.path.endsWith('/decision'))).toBe(true))
  expect(writes.find((w) => w.path.endsWith('/decision'))!.body).toEqual({
    decision: 'accept',
    token: detail.approval_token,
    answer_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
    interaction_id: calls.calls[0].interaction_id,
    subject_digest: calls.calls[0].digest,
  })
})

it.each(['current', 'changed', 'lost', 'revoked', 'held', 'wrong-path'])(
  'keeps the exact material grant separate from a business decision (%s)',
  async (mode) => {
    const call = callSchema.parse(fixtures.OrdinaryMaterialRead)
    calls = { calls: [call] }
    const path = `/api/workbench/capability-calls/${call.id}/knowbase-read`
    const sha256 = fixtures.OrdinaryMaterialRead.detail.material_sha256
    const expires_at = '2030-05-01T00:00:00Z'
    const normal = globalThis.fetch
    const requests: RequestInit[] = []
    const leaf = crypto.randomUUID()
    const read = {
      ...toolDetail(call).arguments,
      task_id: crypto.randomUUID(),
      purpose: toolDetail(call).purpose,
      path: [
        {
          call_id: leaf,
          method_id: crypto.randomUUID(),
          version: 2,
          definition_digest: 'sha256:' + sha256,
        },
      ],
    }
    const grant = {
      grant_id: crypto.randomUUID(),
      method_call_id: leaf,
      read,
      sha256,
      revision: 2,
      expires_at,
      state: 'active',
      revoked_at: null,
      preview_id: crypto.randomUUID(),
      withdrawal_id: null,
      released: 2,
      in_flight: 1,
    }
    const msg = zh.capabilities
    const withdrawals: RequestInit[] = []
    let receipt: Record<string, unknown> | null =
      mode === 'held'
        ? grant
        : mode === 'wrong-path'
          ? { ...grant, method_call_id: crypto.randomUUID() }
          : null
    vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
      if (url.endsWith(`/knowbase-method-reads/${grant.grant_id}/${leaf}/withdraw`)) {
        withdrawals.push(init)
        const { operation_id } = JSON.parse(String(init.body))
        receipt = {
          ...grant,
          state: 'revoked',
          withdrawal_id: operation_id,
          revoked_at: '2026-11-12T10:00:00Z',
        }
        if (mode === 'held') throw new Error('response dropped')
        return Response.json(receipt)
      }
      if (!url.endsWith(path)) return normal(url, init)
      requests.push(init)
      if (init.method === 'POST') {
        receipt = grant
        if (mode === 'lost') throw new Error('response dropped')
        return Response.json(grant)
      }
      return Response.json({
        subject_digest: call.digest,
        material_sha256: mode === 'changed' ? 'b'.repeat(64) : sha256,
        expires_at,
        read,
        receipt,
      })
    })
    page(
      <PendingConnectorAction
        sessionId={selection.session_id}
        callId={call.id}
        held={mode === 'held'}
      />,
    )
    expect(await screen.findByText('SHA-256 ' + sha256)).toBeVisible()
    if (mode === 'changed' || mode === 'wrong-path') {
      await waitFor(() => expect(requests).toHaveLength(1))
      expect(screen.queryByRole('button', { name: msg.allowMaterialRead })).toBeNull()
      expect(screen.getByRole('button', { name: msg.runMaterialRead })).toBeDisabled()
      expect(screen.getByRole('button', { name: msg.decline })).toBeEnabled()
      return
    }
    if (mode !== 'held') {
      const allow = await screen.findByRole('button', { name: msg.allowMaterialRead })
      expect(screen.getByRole('button', { name: msg.runMaterialRead })).toBeDisabled()
      fireEvent.click(allow)
      await screen.findByText(msg.materialActive)
      expect(JSON.parse(String(requests[1].body))).toEqual({
        sha256,
        expires_at,
        subject_digest: call.digest,
      })
      expect(requests.filter((r) => r.method === 'POST')).toHaveLength(1)
    }
    expect(writes).toHaveLength(0)
    if (mode === 'revoked' || mode === 'held') {
      const revoke = await screen.findByRole('button', { name: msg.materialRevoke })
      await waitFor(() => expect(revoke).toBeEnabled())
      fireEvent.click(revoke)
      expect(await screen.findByText(msg.materialImpact)).toBeVisible()
      expect(withdrawals).toHaveLength(0)
      fireEvent.click(screen.getByRole('button', { name: msg.materialConfirm }))
      expect(await screen.findByText(msg.materialWithdrawn)).toBeVisible()
      expect(withdrawals).toHaveLength(1)
      expect(JSON.parse(String(withdrawals[0].body))).toEqual({
        operation_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        revision: grant.revision,
        preview_id: grant.preview_id,
      })
      expect(writes).toHaveLength(0)
      if (mode === 'held')
        expect(screen.queryByRole('button', { name: msg.runMaterialRead })).toBeNull()
      else expect(screen.getByRole('button', { name: msg.runMaterialRead })).toBeDisabled()
      return
    }
    const run = screen.getByRole('button', { name: msg.runMaterialRead })
    await waitFor(() => expect(run).toBeEnabled())
    fireEvent.click(run)
    await waitFor(() => expect(writes.filter((w) => w.path.endsWith('/decision'))).toHaveLength(1))
    expect(requests.filter((r) => r.method === 'POST')).toHaveLength(1)
  },
)

it('shows a pending stop without claiming the Skill script has exited', async () => {
  const call = calls.calls[0]
  call.detail.execution_kind = 'skill_script'
  call.status = 'dispatching'
  page(<CapabilityPanel sessionId={selection.session_id} />)
  fireEvent.click(await screen.findByRole('button', { name: zh.capabilities.thisRun }))
  fireEvent.click(await screen.findByRole('button', { name: zh.capabilities.stopScript }))
  await waitFor(() =>
    expect(writes.some((write) => write.path.endsWith(`/${call.id}/cancel`))).toBe(true),
  )
  expect(await screen.findByText(zh.capabilities.skillStopPending)).toBeVisible()
  expect(screen.getByRole('button', { name: zh.capabilities.stopScript })).toBeDisabled()
  expect(screen.queryByText(zh.capabilities.scriptStopping)).toBeNull()
})

function quotedScript(
  kind: 'formal_script' | 'registry_script',
  payment: 'simulation' | 'budget' | 'recorded',
) {
  const call = calls.calls[0]
  const detail: Record<string, unknown> = { ...call.detail }
  for (const key of ['selection_revision', 'runtime', 'method']) delete detail[key]
  return callSchema.parse({
    ...call,
    status: 'dispatching',
    connection_id: null,
    detail: {
      ...(kind === 'registry_script' ? { result: null } : detail),
      source_asset_id: kind === 'registry_script' ? null : call.id,
      execution_kind: kind,
      ...(kind === 'registry_script'
        ? {
            source: {
              source_id: call.id,
              version: 1,
              digest: 'sha256:' + 'a'.repeat(64),
              kind: 'script',
              name: 'fixture',
              program_contract: {
                purpose: 'Calculate a date interval',
                input_schema: { type: 'object' },
                output_schema: { type: 'object' },
                entrypoint: { kind: 'script_file', path: 'run.py' },
                environment: { runtime: 'python', version: '3.13', dependencies: [] },
              },
            },
            approval_digest: 'b'.repeat(64),
          }
        : {}),
      connection_id: null,
      script_quote: {
        payment,
        environment: 'test-pool',
        revision: 1,
        currency: 'CNY',
        per_container_second: '0.01',
        maximum: '0.91',
        maximum_seconds: 91,
        tariff_digest: 'a'.repeat(64),
        evidence_reference: 'test-only',
        evidence_digest: 'sha256:' + 'b'.repeat(64),
      },
    },
  })
}

it.each(['cancel_wait', 'task'] as const)(
  'shows the original queued action and respects its stop scope (%s)',
  async (control) => {
    const call = callSchema.parse({
      ...calls.calls[0],
      status: 'pending_dispatch',
      receipt_problem: 'upstream_capacity',
      queue_control: control,
    })
    page(<CapabilityActionCard call={call} />)
    const c = zh.capabilities
    expect(
      await screen.findByText(control === 'task' ? c.taskQueue : c.upstreamQueue),
    ).toBeVisible()
    expect(
      screen
        .getAllByText(c.operationId.replace('{id}', call.id))
        .some((node) => node.closest('details') === null),
    ).toBe(true)
    if (control === 'task') {
      expect(screen.queryByRole('button', { name: c.cancelWait })).toBeNull()
      expect(writes).toHaveLength(0)
    } else {
      fireEvent.click(screen.getByRole('button', { name: c.cancelWait }))
      await waitFor(() =>
        expect(writes.map((w) => w.path)).toEqual([
          expect.stringContaining('/' + call.id + '/cancel'),
        ]),
      )
    }
  },
)

it.each(['formal_script', 'registry_script'] as const)(
  'can cancel a confirmed pre-creation wait for %s',
  async (kind) => {
    const call = {
      ...quotedScript(kind, 'simulation'),
      status: 'pending_dispatch' as const,
      receipt_problem: 'slot_occupied_before_creation',
    }
    page(<CapabilityActionCard call={call} />)
    expect(await screen.findByText(zh.capabilities.waitingForCapacity)).toBeVisible()
    expect(screen.queryByText(zh.capabilities.scriptRunning)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: zh.capabilities.cancelWait }))
    await waitFor(() =>
      expect(writes.map((w) => w.path)).toEqual([
        expect.stringContaining('/' + call.id + '/cancel'),
      ]),
    )
  },
)

it.each([
  ['formal_script', 'simulation', 'sim_funds_short', 'pending_dispatch', true],
  ['registry_script', 'simulation', 'sim_funds_short', 'pending_dispatch', true],
  ['formal_script', 'simulation', 'sim_funds_short', 'not_dispatched', false],
  ['formal_script', 'recorded', 'sim_funds_short', 'pending_dispatch', false],
  ['formal_script', 'budget', 'sim_funds_short', 'pending_dispatch', false],
  ['formal_script', 'simulation', 'sim_daily_limit', 'pending_dispatch', false],
  ['formal_script', 'simulation', 'check_original', 'pending_dispatch', false],
] as const)(
  'offers a balance link only for a paused simulated script %s %s %s %s',
  async (kind, payment, issue, status, show) => {
    const call = { ...quotedScript(kind, payment), status, script_funding: issue }
    page(<CapabilityActionCard call={call} />)
    expect(await screen.findByText(zh.capabilities.funding[issue], { exact: false })).toBeVisible()
    if (show) {
      const link = await screen.findByRole('link', { name: /查看 CNY 余额和模拟充值/ })
      expect(link).toHaveAttribute(
        'href',
        'https://account.example.test/zh-CN/dashboard?section=account&currency=CNY&from=knowbench',
      )
      expect(link).toHaveAttribute('target', '_blank')
    } else {
      expect(screen.queryByText(/模拟充值/)).toBeNull()
    }
    expect(writes).toHaveLength(0)
  },
)

it.each([
  ['formal_script', 'budget'],
  ['formal_script', 'recorded'],
  ['registry_script', 'simulation'],
] as const)('shows the quote and stops a running %s with %s terms', async (kind, payment) => {
  const call = quotedScript(kind, payment)
  calls.calls[0] = call
  page(<CapabilityPanel sessionId={selection.session_id} />)
  fireEvent.click(await screen.findByRole('button', { name: zh.capabilities.thisRun }))
  expect(
    await screen.findByText(/test-pool.*每秒 0.01 CNY.*最多预留 0.91 CNY.*失败或取消/),
  ).toBeVisible()
  if (payment === 'recorded') expect(screen.getByText(zh.capabilities.recordedTerms)).toBeVisible()
  if (payment === 'simulation')
    expect(screen.getByText(zh.capabilities.simulationTerms)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.stopScript }))
  await waitFor(() => expect(writes.some((w) => w.path.endsWith(`/${call.id}/cancel`))).toBe(true))
  expect(await screen.findByText(zh.capabilities.scriptStopping)).toBeVisible()
  expect(screen.getByRole('button', { name: zh.capabilities.stopScript })).toBeDisabled()
  if (kind === 'registry_script') {
    expect(screen.getByText(/fixture · v1/)).toBeVisible()
    expect(screen.getByText(/Calculate a date interval/)).toBeVisible()
    expect(screen.getByText(/run\.py/)).toBeVisible()
  }
  expect(screen.queryByText(/stop_requested|registry-source|approval_digest/)).toBeNull()
  if (kind === 'formal_script')
    expect(screen.getByText(zh.capabilities.formalMethodCall)).toBeVisible()
})

it.each([true, false])(
  'reviews the exact program event in the conversation, available %s',
  async (available) => {
    const call = quotedScript('registry_script', 'budget')
    if (call.detail.execution_kind !== 'registry_script') throw Error()
    call.status = 'awaiting_approval'
    call.detail.review = {
      destination: 'https://isolated.example.test',
      turn_id: 'shipment-4',
      arguments: { warehouses: ['north', 'south'] },
      approval_token: 'program-once',
    }
    if (!available) call.business_decision!.options = ['decline']
    calls.calls[0] = call
    page(<CapabilityPanel sessionId={selection.session_id} />)
    fireEvent.click(await screen.findByRole('button', { name: zh.capabilities.thisRun }))
    expect(await screen.findByText(/shipment-4.*isolated\.example/)).toBeVisible()
    expect(screen.getByText(/north.*south/)).toBeVisible()
    expect(screen.getByRole('dialog', { name: zh.capabilities.thisRun })).toBeVisible()
    if (!available) {
      expect(screen.getByText(zh.capabilities.programUnavailable)).toBeVisible()
      expect(screen.queryByRole('button', { name: zh.capabilities.allowOnce })).toBeNull()
      expect(screen.getByRole('button', { name: zh.capabilities.decline })).toBeEnabled()
      expect(writes).toHaveLength(0)
      return
    }
    fireEvent.click(screen.getByRole('button', { name: zh.capabilities.allowOnce }))
    await waitFor(() => expect(writes).toHaveLength(1))
    expect(writes[0]?.body).toMatchObject({
      token: 'program-once',
      decision: 'accept',
      subject_digest: call.digest,
    })
    expect(writes[0]?.body).not.toHaveProperty('arguments')
  },
)

it('the action card reads the same registered program contract as the center', () => {
  const call = quotedScript('registry_script', 'budget')
  if (call.detail.execution_kind !== 'registry_script') throw Error()
  const source = call.detail.source
  for (const extra of [
    { purpose: 'registry-source' },
    { account_label: '' },
    { arguments: { approval_digest: call.detail.approval_digest } },
    { approval_token: '' },
  ]) {
    expect(callSchema.safeParse({ ...call, detail: { ...call.detail, ...extra } }).success).toBe(
      false,
    )
  }
  for (const invalid of [
    { ...source, program_contract: undefined },
    { ...source, content: 'private' },
    { ...source, digest: 'a'.repeat(64) },
  ]) {
    expect(
      callSchema.safeParse({ ...call, detail: { ...call.detail, source: invalid } }).success,
    ).toBe(false)
  }
})

it('keeps the stop request visible after exit without exposing the raw result or sending another request', async () => {
  const call = quotedScript('registry_script', 'simulation')
  call.detail.result = { stop_requested: true, isError: true, message: 'test' }
  page(<CapabilityActionCard call={{ ...call, status: 'failed' }} />)
  expect(await screen.findByText(zh.capabilities.scriptStopRecorded)).toBeVisible()
  expect(screen.queryByText(/stop_requested/)).toBeNull()
  expect(screen.queryByRole('button', { name: zh.capabilities.stopScript })).toBeNull()
  expect(writes).toHaveLength(0)
})

it('shows the registered instruction, destination and maximum before approval', async () => {
  const call = calls.calls[0]
  const detail: Record<string, unknown> = { ...call.detail }
  for (const key of ['selection_revision', 'runtime', 'method']) delete detail[key]
  calls.calls[0] = callSchema.parse({
    ...call,
    connection_id: null,
    source_asset_id: null,
    detail: {
      ...detail,
      source_asset_id: null,
      connection_id: null,
      execution_kind: 'formal_instruction',
      instruction_quote: {
        provider: 'example',
        model: 'test-model',
        currency: 'CNY',
        maximum: '0.05',
        destination: 'https://provider.example/responses',
      },
      registered_source: {
        source: call.id,
        version: '1',
        kind: 'registered_instruction',
        entry: 'review.md',
        asset_id: null,
        asset_revision: null,
        digest: 'sha256:' + 'a'.repeat(64),
        license_basis: 'owner',
      },
    },
  })
  page(<PendingConnectorAction sessionId={selection.session_id} callId={call.id} />)
  expect(await screen.findByText(/test-model.*provider.example\/responses.*CNY 0.05/)).toBeVisible()
  expect(screen.getByText(/review.md.*v1.*sha256/)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.allowOnce }))
  await waitFor(() => expect(writes.some((w) => w.path.endsWith('/decision'))).toBe(true))
})

it.each([false, true])(
  'keeps the script result and download after a stop request (%s)',
  async (stopped) => {
    const call = calls.calls[0]
    call.detail.execution_kind = 'skill_script'
    call.status = 'succeeded'
    call.detail.result = {
      ...(stopped ? { stop_requested: true } : {}),
      exit_code: 0,
      stdout: '42',
      stderr: '',
      timed_out: false,
      capture: { stdout: 'complete', stderr: 'complete' },
      artifacts: [
        {
          path: 'answer.txt',
          sha256: 'a'.repeat(64),
          download_url: `/api/workbench/capability-calls/${call.id}/artifacts/0`,
        },
      ],
    }
    page(<CapabilityPanel sessionId={selection.session_id} />)
    fireEvent.click(await screen.findByRole('button', { name: zh.capabilities.thisRun }))
    expect(await screen.findByRole('link', { name: '下载 answer.txt' })).toHaveAttribute(
      'href',
      `/api/workbench/capability-calls/${call.id}/artifacts/0`,
    )
    expect(screen.getByText('42')).toBeInTheDocument()
    if (stopped) expect(screen.getByText(zh.capabilities.skillStopRecorded)).toBeVisible()
    expect(screen.queryByText(/stop_requested/)).toBeNull()
    expect(
      screen.queryByRole('button', { name: zh.capabilities.stopScript }),
    ).not.toBeInTheDocument()
  },
)

it.each(['connection', 'skill'] as const)(
  '仅回显本版可见的 %s 分类，错版拒绝展示',
  async (kind) => {
    const entry = kind === 'connection' ? 'send' : 'skill'
    const asset = catalog.assets[kind === 'connection' ? 0 : 1]
    const detail = {
      entry,
      revision: asset.revision,
      purpose: '核对说明',
      definition: 'c'.repeat(64),
      suggestion: null,
      public_classification: null,
      classification: null,
    }
    const show = vi.fn((u: ResourceUnit | undefined) => (u ? <p>归属项 {u.entry}</p> : null))
    const view = () =>
      page(
        <Installation
          kind={kind}
          pin={asset}
          handoff={null}
          done={vi.fn()}
          operationName={entry}
          classify={show}
        />,
      )
    Object.assign(catalog.units, { [entry]: detail })
    const opened = view()
    expect(await screen.findByText('归属项 ' + entry)).toBeVisible()
    expect(show).toHaveBeenCalledWith(detail)
    opened.unmount()
    show.mockClear()
    detail.revision++
    view()
    await screen.findByRole('alert')
    expect(show).not.toHaveBeenCalled()
    expect(writes).toHaveLength(0)
  },
)
it('shows the registered service version and how to review disabled connections', async () => {
  const asset = catalog.assets[0]
  Object.assign(asset, { status: 'disabled' })
  Object.assign(asset.detail, { service_revision: 2 })
  page(<Installation kind="connection" pin={asset} handoff={null} done={vi.fn()} />)
  expect(await screen.findByText(zh.capabilities.checkService)).toBeVisible()
  expect(screen.getByText('服务版本 2')).toBeVisible()
  expect(writes).toHaveLength(0)
})

it('lists connection tools, confirms local disconnection, and keeps a return path', async () => {
  queryString = 'handoff=' + handoff
  page(<MethodSkillCenterSection />)
  fireEvent.click(await screen.findByRole('button', { name: /Office mail/ }))
  await screen.findByRole('button', { name: zh.capabilities.disconnect })
  expect(
    screen.getByText('office@example.test · https://tools.example.test/mcp'),
  ).toBeInTheDocument()
  expect(screen.getByRole('link', { name: zh.capabilities.returnToConversation })).toHaveAttribute(
    'href',
    '/zh-CN/workbench/chat/22222222-2222-4222-8222-222222222222?maintenance=' + handoff,
  )
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.disconnect }))
  expect(writes).toHaveLength(0)
  expect(await screen.findByText(zh.resourceGrants.impact.replace('{count}', '0'))).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.confirmDisconnect }))
  await waitFor(() =>
    expect(writes[0]?.body).toEqual({
      revision: 1,
      action: 'disconnect',
      basis: 'a'.repeat(64),
      operation_id: expect.any(String),
    }),
  )
  expect(writes[0].path).toContain('/method-skill-center/connections/')
  expect(await screen.findByText(zh.connectionChanges.disconnected)).toBeVisible()
})

it('fetches installed instructions only when their owner opens the disclosure', async () => {
  page(<Installation kind="skill" pin={catalog.assets[1]} handoff={null} done={vi.fn()} />)
  const summary = await screen.findByText(zh.capabilities.instructions)
  const path = `/api/workbench/method-skill-center/skills/${catalog.assets[1].id}/instructions`
  expect(fetch).not.toHaveBeenCalledWith(path, expect.anything())
  fireEvent.click(summary)
  expect(await screen.findByText('Stored instruction text')).toBeVisible()
  expect(fetch).toHaveBeenCalledWith(path, expect.objectContaining({ method: 'GET' }))
})

it('imports a pure instruction skill with explicitly chosen connection dependencies', async () => {
  page(<Installation kind="skill" handoff={null} done={vi.fn()} />)
  fireEvent.click(await screen.findByRole('button', { name: zh.skillImport.written }))
  fireEvent.change(screen.getByLabelText(zh.skillImport.write), {
    target: { value: 'Validate the recipient before sending.' },
  })
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.previewSource }))
  fireEvent.change(await screen.findByLabelText(zh.skillImport.name), {
    target: { value: '中文名称' },
  })
  fireEvent.change(screen.getByLabelText(zh.capabilities.description), {
    target: { value: 'Draft notice' },
  })
  fireEvent.change(screen.getByLabelText(zh.capabilities.version), { target: { value: '1' } })
  fireEvent.click(screen.getByText(/本人补录操作/))
  fireEvent.click(screen.getByRole('checkbox', { name: /Office mail/ }))
  expect(screen.getByRole('button', { name: zh.skillImport.confirm })).toBeDisabled()
  fireEvent.change(screen.getByRole('textbox', { name: /什么时候需要 send/ }), {
    target: { value: '只在确认后投递' },
  })
  fireEvent.click(screen.getByRole('button', { name: zh.skillImport.confirm }))
  await waitFor(() => expect(writes).toHaveLength(2))
  expect(writes[1].body).toMatchObject({
    name: '中文名称',
    tool_requirements: [
      {
        url: fixtures.Asset.detail.url,
        name: 'send',
        purpose: '只在确认后投递',
        descriptor_digest: 'b'.repeat(64),
      },
    ],
  })
  expect(writes[1].body.classification).toBeUndefined()
  expect(writes[1].body.dependencies).toBeUndefined()
  expect(writes[1].body.content).toBeUndefined()
  expect(writes[0].body.source).toEqual({
    kind: 'written',
    content: 'Validate the recipient before sending.',
  })
})

it('explains a withdrawn operation without presenting the account as disconnected', async () => {
  const [need] = selection.available_skills[0].detail.dependency_status!
  need.status = 'connection_inactive'
  need.candidates[0].status = 'operation_unavailable'
  selection.operation_accounts[0].tools[0].eligibility = 'unverified'
  page(<CapabilityPanel sessionId={fixtures.Selection.session_id} />)
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(zh.capabilities.thisRun) }))
  expect(
    await screen.findByText(zh.capabilities.dependencyStatus.connection_inactive),
  ).toBeVisible()
  expect(
    screen.getByText(zh.capabilities.state.operation_unavailable, { exact: false }),
  ).toBeVisible()
  expect(screen.queryByText(/operation_unavailable/)).not.toBeInTheDocument()
  expect(writes).toHaveLength(0)
})

it('shows the account requirement without automatically selecting its tool', async () => {
  selection.tools = []
  selection.skills = []
  selection.skill_revisions = {}
  selection.available_skills[0].detail.display_name = '周报提纲'
  selection.available_skills[0].detail.dependency_status![0].status = 'selection_required'
  page(<CapabilityPanel sessionId={fixtures.Selection.session_id} />)
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(zh.capabilities.thisRun) }))
  expect(
    await screen.findByText(zh.capabilities.dependencyStatus.selection_required),
  ).toBeInTheDocument()
  expect(screen.getByRole('checkbox', { name: /Office mail/ })).not.toBeChecked()
  expect(screen.getByText(zh.capabilities.dependencyWhenNeeded)).toBeVisible()
  expect(writes).toHaveLength(0)
  fireEvent.click(screen.getByRole('checkbox', { name: /周报提纲 · 1/ }))
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.saveSelection }))
  const asset = selection.available_skills[0]
  await waitFor(() =>
    expect(writes[0]?.body).toMatchObject({
      tool_proofs: {},
      skill_revisions: { [asset.id]: asset.revision },
    }),
  )
})

it('shows pending operations without opening the panel, then approves exact account and digest', async () => {
  page(<CapabilityPanel sessionId={fixtures.Selection.session_id} />)
  fireEvent.click(
    await screen.findByRole('button', { name: new RegExp(zh.capabilities.pendingApproval) }),
  )
  expect(await screen.findByText('reader@example.test', { exact: false })).toBeInTheDocument()
  expect(screen.getAllByText(/office@example.test/).length).toBeGreaterThan(0)
  expect(writes).toHaveLength(0)
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.allowOnce }))
  await waitFor(() => expect(writes).toHaveLength(1))
  expect(writes[0].body).toEqual({
    decision: 'accept',
    answer_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
    interaction_id: fixtures.Call.interaction_id,
    token: fixtures.Call.detail.approval_token,
    subject_digest: fixtures.Call.digest,
  })
})

it('explains unavailable operation scope and prevents new selection while allowing removal', async () => {
  const tool = selection.operation_accounts[0].tools[0]
  tool.eligibility = 'unverified'
  selection.tools = [tool.key]
  page(<CapabilityPanel sessionId={selection.session_id} />)
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(zh.capabilities.thisRun) }))
  expect(
    await screen.findByText(zh.connectionOperations.unverified, { exact: false }),
  ).toBeInTheDocument()
  const checkbox = screen.getByRole('checkbox', { name: /Office mail/ })
  expect(checkbox).toBeChecked()
  expect(checkbox).not.toBeDisabled()
  fireEvent.click(checkbox)
  expect(checkbox).not.toBeChecked()
  expect(checkbox).toBeDisabled()
  expect(writes).toHaveLength(0)
})

it('keeps frozen method selections read-only', async () => {
  selection.editable = false
  page(<CapabilityPanel sessionId={fixtures.Selection.session_id} />)
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.thisRun }))
  expect(await screen.findByText(zh.capabilities.methodFrozen)).toBeInTheDocument()
  expect(screen.getByRole('button', { name: zh.capabilities.saveSelection })).toBeDisabled()
})

it('opens Programs from a conversation return link and saves only the reviewed pin', async () => {
  const initial = location.href
  const t = zh.capabilities.programs
  const pin = {
    source_id: crypto.randomUUID(),
    version: 2,
    digest: 'sha256:' + 'a'.repeat(64),
    contract_digest: 'sha256:' + 'b'.repeat(64),
    control_revision: 3,
  }
  const item = { pin, name: '多仓履约', purpose: '核对退货', status: 'active', entry: 'cli' }
  const fetcher = globalThis.fetch
  const send: unknown[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit = {}) => {
      if (input.endsWith('/program-choices') && init.method === 'POST') {
        expect(JSON.parse(String(init.body))).toEqual({ term: '', page: 1, classification: null })
        return Response.json({ items: [item], more: false })
      }
      if (input.endsWith('/capabilities') && init.method === 'PUT') {
        send.push(JSON.parse(String(init.body)).programs)
        return Response.json({
          ...selection,
          programs: [{ ...item, scope: 'turn' }],
          revision: selection.revision + 1,
        })
      }
      return fetcher(input, init)
    }),
  )
  try {
    window.history.replaceState(null, '', '?capabilities=open')
    page(<CapabilityPanel sessionId={selection.session_id} />)
    const pick = await screen.findByRole('button', { name: t.title })
    expect(pick).toBeVisible()
    fireEvent.click(pick)
    fireEvent.click(await screen.findByRole('button', { name: '选用 v2' }))
    expect(send).toEqual([])
    expect(screen.getByText('多仓履约 · v2 · 仅本次')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: zh.capabilities.saveSelection }))
    await waitFor(() => expect(send).toEqual([[{ ...pin, scope: 'turn' }]]))
  } finally {
    window.history.replaceState(null, '', initial)
  }
})

it('lets the user remove disabled selections and save a revision-bound empty scope', async () => {
  selection.operation_accounts[0].tools[0].eligibility = 'inactive'
  page(<CapabilityPanel sessionId={fixtures.Selection.session_id} />)
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.thisRun }))
  fireEvent.click(await screen.findByRole('button', { name: zh.capabilities.clearSelection }))
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.saveSelection }))
  await waitFor(() =>
    expect(writes[0]?.body).toEqual({
      revision: 1,
      tool_proofs: {},
      skill_revisions: {},
      purpose: 'Notify reader',
      programs: [],
      formal_methods: [],
    }),
  )
})

it('shows only the original discovery snapshot and requires explicit selection of later Skills', async () => {
  selection.skill_mode = 'auto'
  selection.skill_revisions = {}
  selection.skills = []
  page(<CapabilityPanel sessionId={selection.session_id} />)
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.thisRun }))
  const choice = await screen.findByRole('checkbox', { name: /notice · 1/ })
  expect(choice).not.toBeChecked()
  fireEvent.click(choice)
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.saveSelection }))
  const asset = selection.available_skills[0]
  await waitFor(() =>
    expect(writes[0]?.body).toMatchObject({ skill_revisions: { [asset.id]: asset.revision } }),
  )
  expect(writes[0].body).not.toHaveProperty('skill_mode')
})

it('uploads a package instead of silently discarding its resources', async () => {
  page(<Installation kind="skill" handoff={null} done={vi.fn()} />)
  await screen.findByRole('button', { name: zh.skillImport.file })
  fireEvent.click(screen.getByRole('button', { name: zh.skillImport.file }))
  const file = new File(['PK-synthetic'], 'skills.zip', { type: 'application/zip' })
  Object.defineProperty(file, 'arrayBuffer', {
    value: async () => new TextEncoder().encode('PK-synthetic').buffer,
  })
  fireEvent.change(screen.getByLabelText(zh.capabilities.importFile), { target: { files: [file] } })
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.previewSource }))
  fireEvent.click(await screen.findByRole('button', { name: zh.skillImport.confirm }))
  await waitFor(() => expect(writes).toHaveLength(2))
  expect(writes[0].body.source).toEqual({ kind: 'zip', archive_base64: btoa('PK-synthetic') })
  expect(writes[1].body).not.toHaveProperty('content')
  expect(writes[1].body).not.toHaveProperty('archive_base64')
})

it('installs from a reviewed repository preview and pins the selected content automatically', async () => {
  const closed = vi.fn()
  page(<Installation kind="skill" handoff={null} done={closed} />)
  await screen.findByRole('button', { name: zh.skillImport.file })
  fireEvent.change(screen.getByLabelText(zh.capabilities.repositoryUrl), {
    target: { value: 'https://github.com/owner/repo' },
  })
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.previewSource }))
  expect(await screen.findByRole('radio', { name: /notice/ })).toBeChecked()
  expect(screen.getByText(zh.capabilities.scriptsNotSupported)).toBeInTheDocument()
  fireEvent.click(screen.getByText(/本人补录操作/))
  fireEvent.click(screen.getByRole('checkbox', { name: /Office mail/ }))
  expect(screen.getByRole('button', { name: zh.skillImport.confirm })).toBeDisabled()
  fireEvent.change(screen.getByRole('textbox', { name: /什么时候需要 send/ }), {
    target: { value: '只在确认后投递' },
  })
  fireEvent.click(screen.getByRole('button', { name: zh.skillImport.confirm }))
  await waitFor(() => expect(writes).toHaveLength(2))
  expect(writes[1].body).toMatchObject({
    kind: 'repository',
    path: 'skills/notice',
    digest: 'b'.repeat(64),
    tool_requirements: [
      {
        url: fixtures.Asset.detail.url,
        name: 'send',
        purpose: '只在确认后投递',
        descriptor_digest: 'b'.repeat(64),
      },
    ],
  })
  await waitFor(() => expect(closed).toHaveBeenCalledOnce())
})

it('asks for confirmation before uninstalling and removes further use without deleting history', async () => {
  const done = vi.fn()
  const initial = catalog.assets[1].revision
  const form = page(
    <Installation kind="skill" pin={catalog.assets[1]} handoff={null} done={done} />,
  )
  fireEvent.click(await screen.findByRole('button', { name: zh.capabilities.uninstall }))
  expect(screen.getByText(zh.capabilities.uninstallWarning)).toBeInTheDocument()
  expect(writes).toHaveLength(0)
  fireEvent.click(await screen.findByRole('button', { name: zh.capabilities.confirmUninstall }))
  await waitFor(() => expect(writes[0]?.body.action).toBe('remove'))
  await waitFor(() => expect(done).toHaveBeenCalledOnce())
  form.unmount()
  expect(catalog.assets[1].revision).toBe(initial + 1)
  page(<Installation kind="skill" pin={catalog.assets[1]} handoff={null} done={vi.fn()} />)
  expect(await screen.findByText(zh.capabilities.uninstalled)).toBeInTheDocument()
})

it('never projects raw formal method results through a generic operation card', async () => {
  calls.calls = [
    callSchema.parse({
      ...fixtures.FormalModelCall,
      status: 'succeeded',
      detail: { ...fixtures.FormalModelCall.detail, result: { unvalidated: 'RAW-METHOD-RESULT' } },
    }),
  ]
  page(<CapabilityPanel sessionId={selection.session_id} />)
  fireEvent.click(await screen.findByRole('button', { name: zh.capabilities.thisRun }))
  await screen.findByText(zh.capabilities.formalModelMethodCall)
  expect(screen.queryByText(/RAW-METHOD-RESULT/)).not.toBeInTheDocument()
})

it('labels a model incubation probe distinctly and submits only its existing approval identity', async () => {
  calls.calls[0] = callSchema.parse(structuredClone(fixtures.FormalProbeCall))
  const call = calls.calls[0]
  page(<CapabilityPanel sessionId={selection.session_id} />)
  fireEvent.click(await screen.findByRole('button', { name: zh.capabilities.thisRun }))
  expect(await screen.findByText(zh.capabilities.formalModelProbeCall)).toBeInTheDocument()
  expect(screen.queryByText(zh.capabilities.formalMethodCall)).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: zh.capabilities.stopScript })).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.allowOnce }))
  await waitFor(() => expect(writes.some((w) => w.path.endsWith('/decision'))).toBe(true))
  expect(writes.find((w) => w.path.endsWith('/decision'))!.body).toEqual({
    decision: 'accept',
    answer_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
    interaction_id: call.interaction_id,
    token: toolDetail(call).approval_token,
    subject_digest: call.digest,
  })
})

it('saves explicitly selected model methods by exact reference without approving or invoking them', async () => {
  const item = modelItems.find((item) => item.available)!
  page(<CapabilityPanel sessionId={selection.session_id} enableFormalInvocations />)
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.thisRun }))
  const checkbox = await screen.findByRole('checkbox', {
    name: `${item.title} · v${item.reference.version}`,
  })
  expect(checkbox).not.toBeChecked()
  expect(screen.getByText(zh.formalMethodSelection.hint)).toBeInTheDocument()
  fireEvent.click(checkbox)
  expect(writes).toHaveLength(0)
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.saveSelection }))
  await waitFor(() => expect(writes).toHaveLength(1))
  expect(writes[0].path).toContain('/capabilities')
  expect(writes[0].body).toMatchObject({
    revision: selection.revision - 1,
    formal_methods: [item.reference],
  })
  expect(
    writes.some((w) => w.path.endsWith('/decision') || w.path.endsWith('/formal-method-calls')),
  ).toBe(false)
})
it('hides cached methods when rechecking access fails and preserves the exact selection on recovery', async () => {
  const item = modelItems.find((item) => item.available)!
  const name = `${item.title} · v${item.reference.version}`
  const refresh = () =>
    fireEvent.click(screen.getByRole('button', { name: zh.formalMethodSelection.refresh }))
  page(<CapabilityPanel sessionId={selection.session_id} enableFormalInvocations />)
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.thisRun }))
  fireEvent.click(await screen.findByRole('checkbox', { name }))
  catalogConflict = true
  refresh()
  expect(await screen.findByText(zh.formalMethodSelection.missing)).toBeInTheDocument()
  expect(screen.queryByRole('checkbox', { name })).not.toBeInTheDocument()
  expect(screen.queryByText(zh.formalMethodSelection.empty)).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: zh.formalMethodSelection.remove })).toBeEnabled()
  catalogConflict = false
  refresh()
  expect(await screen.findByRole('checkbox', { name })).toBeChecked()
  expect(screen.queryByText(zh.formalMethodSelection.missing)).not.toBeInTheDocument()
  expect(writes).toHaveLength(0)
})

it('keeps unavailable selected versions removable and never silently replaces them', async () => {
  const item = modelItems.find((item) => item.available)!
  const stale = { ...item.reference, version: item.reference.version + 10 }
  selection.formal_methods = [stale]
  page(<CapabilityPanel sessionId={selection.session_id} enableFormalInvocations />)
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.thisRun }))
  expect(await screen.findByText(zh.formalMethodSelection.missing)).toBeInTheDocument()
  expect(
    await screen.findByRole('checkbox', { name: `${item.title} · v${item.reference.version}` }),
  ).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: zh.formalMethodSelection.remove }))
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.saveSelection }))
  await waitFor(() => expect(writes[0]?.body.formal_methods).toEqual([]))
})
it('does not allow unavailable model methods or edits while the selection is locked', async () => {
  selection.editable = false
  page(<CapabilityPanel sessionId={selection.session_id} enableFormalInvocations />)
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.thisRun }))
  for (const item of modelItems) {
    expect(
      await screen.findByRole('checkbox', { name: `${item.title} · v${item.reference.version}` }),
    ).toBeDisabled()
  }
  expect(writes).toHaveLength(0)
})
it('does not show model method selection in an expert-only capability panel', async () => {
  page(<CapabilityPanel sessionId={selection.session_id} />)
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.thisRun }))
  await screen.findByRole('button', { name: zh.capabilities.saveSelection })
  expect(screen.queryByText(zh.formalMethodSelection.title)).not.toBeInTheDocument()
})

it('does not expose delegation choices in an ordinary conversation', async () => {
  page(<CapabilityPanel sessionId={selection.session_id} enableFormalInvocations />)
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.thisRun }))
  await screen.findByRole('button', { name: zh.capabilities.saveSelection })
  expect(screen.queryByText(zh.resourceDelegation.title)).not.toBeInTheDocument()
})
it('submits the exact account revision and rejects an insecure authorization redirect', async () => {
  const source = catalog.assets[0]
  Object.assign(source.detail, {
    auth: 'oauth',
    oauth: {
      protocol: 'mcp',
      provider_id: 'agent',
      issuer: 'https://issuer.example',
      account_id: 'account-a',
      scopes: ['read'],
    },
  })
  Object.assign(catalog.services[0], {
    protocol: 'mcp',
    authentication: ['oauth'],
    authorization: {
      provider_id: 'office',
      scopes: ['read', 'profile'],
      required: ['read'],
      basis_digest: 'b'.repeat(64),
    },
  })
  Object.assign(catalog, { authorization: catalog.services[0].authorization })
  page(<Installation kind="connection" pin={catalog.assets[0]} handoff={handoff} done={vi.fn()} />)
  expect(await screen.findByText(/已验证账号 account-a/)).toBeInTheDocument()
  page(<Installation kind="connection" handoff={handoff} done={vi.fn()} />)
  await screen.findByText(zh.capabilities.oauthHint)
  expect(screen.getAllByText(/服务方要求一并申请 profile/)).toHaveLength(2)
  expect(screen.getByRole('button', { name: zh.capabilities.authorizeNow })).toBeEnabled()
  expect(screen.queryByLabelText(zh.capabilities.token)).not.toBeInTheDocument()
  expect(screen.getByText(zh.capabilities.oauthHint)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.reauthorizeAccount }))
  await waitFor(() =>
    expect(writes[0]?.body).toEqual({
      operation_id: expect.any(String),
      basis_digest: 'b'.repeat(64),
      service_id: source.detail.service_id,
      service_revision: source.detail.service_revision,
      name: source.name,
      locale: 'zh-CN',
      connection_id: source.id,
      revision: source.revision,
      handoff_id: handoff,
    }),
  )
  expect(await screen.findByRole('alert')).toBeInTheDocument()
})

it('shows required, conditional and unresolved method connections before selection', () => {
  page(
    <MethodConnectionPreview
      preview={{
        complete: false,
        services: [
          { url: 'https://mail.example', capability_ref: 'mail', version: '1', required: true },
          { url: 'https://chat.example', capability_ref: 'chat', version: '1', required: false },
        ],
      }}
    />,
  )
  expect(screen.getByText(/必需 · mail/)).toBeInTheDocument()
  expect(screen.getByText(/按所选步骤和候选确定 · chat/)).toBeInTheDocument()
  expect(screen.getByText(zh.capabilities.unresolvedConnections)).toBeInTheDocument()
})

it.each([false, true])(
  'withdraws only after review, recovering a lost receipt %s',
  async (lost) => {
    loseWithdrawal = lost
    const call = calls.calls[0]
    call.business_decision!.options.push('accept_read_scope')
    toolDetail(call).approval = {
      effect: 'read',
      operation: 'read_record',
      destination: 'https://records.example.test',
      resources: [{ resource_kind: 'connector', resource_role: 'record', values: ['a', 'b'] }],
      attachments: [],
      arguments_digest: 'a'.repeat(64),
      read_until: '2099-01-01T00:00:00Z',
      granted: false,
      revoked: false,
      origin: null,
      verified_zero_cost: false,
    }
    page(<CapabilityPanel sessionId={selection.session_id} />)
    fireEvent.click(await screen.findByRole('button', { name: zh.capabilities.thisRun }))
    expect(await screen.findByText('a, b')).toBeVisible()
    expect(screen.getByText(zh.capabilities.record)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: zh.capabilities.allowReadScope }))
    await waitFor(() =>
      expect(writes.find((w) => w.path.endsWith('/decision'))?.body).toEqual({
        token: toolDetail(call).approval_token,
        subject_digest: call.digest,
        decision: 'accept',
        answer_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        interaction_id: call.interaction_id,
        remember_read: true,
      }),
    )
    fireEvent.click(await screen.findByRole('button', { name: zh.capabilities.revokeRead }))
    expect(await screen.findByText(/另有 1 份/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: zh.capabilities.closeRead }))
    expect(writes.filter((w) => w.path.endsWith('/withdrawals'))).toHaveLength(0)
    fireEvent.click(screen.getByRole('button', { name: zh.capabilities.revokeRead }))
    const confirm = await screen.findByRole('button', { name: zh.capabilities.stopOneRead })
    await waitFor(() => expect(confirm).toBeEnabled())
    fireEvent.click(confirm)
    expect(await screen.findByText(zh.capabilities.readRevoked)).toBeInTheDocument()
    expect(await screen.findByText(/停止后续使用/)).toBeInTheDocument()
    const [write] = writes.filter((w) => w.path.endsWith('/withdrawals'))
    expect(write.path).toBe('/api/workbench/read-approvals/' + call.id + '/withdrawals')
    expect(write.body).toEqual({
      revision: 'b'.repeat(64),
      operation_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
    })
    expect(writes.filter((w) => w.path.endsWith('/withdrawals'))).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: zh.capabilities.closeRead }))
    expect(
      vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes('/withdrawals/')),
    ).toHaveLength(lost ? 1 : 0)
    expect(
      sessionStorage.getItem(
        ['workbench', 'read-approval', call.owner_actor_id, call.id].join('/'),
      ),
    ).toBeNull()
  },
)

it('shows the immutable attachment and recipient for a once-only outbound action', async () => {
  toolDetail(calls.calls[0]).approval = {
    effect: 'send',
    operation: 'send',
    destination: 'https://mail.example.test',
    resources: [
      { resource_kind: 'connector', resource_role: 'to', values: ['reader@example.test'] },
    ],
    attachments: [{ name: 'report.pdf', size: 12, sha256: 'c'.repeat(64) }],
    arguments_digest: 'a'.repeat(64),
    read_until: null,
    granted: false,
    revoked: false,
    origin: null,
    verified_zero_cost: false,
  }
  page(<CapabilityPanel sessionId={selection.session_id} />)
  fireEvent.click(await screen.findByRole('button', { name: zh.capabilities.thisRun }))
  expect(await screen.findByText(/report.pdf · 12 B · SHA-256/)).toBeInTheDocument()
  expect(screen.getByText('reader@example.test')).toBeVisible()
  expect(screen.getByText(zh.capabilities.recipient)).toBeVisible()
  expect(screen.queryByText(zh.capabilities.result)).toBeNull()
  fireEvent.click(screen.getByText(zh.capabilities.basis))
  fireEvent.click(screen.getByText(zh.capabilities.viewSend))
  expect(screen.getByText(zh.capabilities.unknownActionCost)).toBeVisible()
  expect(screen.getByRole('button', { name: zh.capabilities.approveEffect.send })).toBeEnabled()
  expect(screen.getByRole('button', { name: zh.capabilities.declineEffect.send })).toBeEnabled()
  expect(writes).toHaveLength(0)
  expect(
    screen.queryByRole('button', { name: zh.capabilities.allowReadScope }),
  ).not.toBeInTheDocument()
})

it('loads the named receipt from a work step and never substitutes another pending approval', async () => {
  page(<PendingConnectorAction sessionId={selection.session_id} callId={selection.session_id} />)
  expect(await screen.findByText(zh.capabilities.missingApproval)).toBeVisible()
  expect(screen.queryByRole('button', { name: zh.capabilities.allowOnce })).not.toBeInTheDocument()
})

it('discards purpose edits made while the previous revision is being saved', async () => {
  const gate = Promise.withResolvers<void>()
  const normal = globalThis.fetch
  let pending = false
  vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
    if (input.endsWith('/capabilities') && init.method === 'PUT') {
      pending = true
      await gate.promise
    }
    return normal(input, init)
  })
  page(<CapabilityPanel sessionId={selection.session_id} />)
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.thisRun }))
  const box = await screen.findByLabelText(zh.capabilities.purpose)
  fireEvent.change(box, { target: { value: '第一版用途' } })
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.saveSelection }))
  await waitFor(() => expect(pending).toBe(true))
  expect(box).toBeDisabled()
  gate.resolve()
  await waitFor(() =>
    expect(screen.getByLabelText(zh.capabilities.purpose)).toHaveValue('第一版用途'),
  )
  expect(writes.map((w) => w.body.purpose)).toEqual(['第一版用途'])
})

it('retains the typed skill and permits manual recovery after an unreadable upload', async () => {
  page(<Installation kind="skill" handoff={null} done={vi.fn()} />)
  fireEvent.click(await screen.findByRole('button', { name: zh.skillImport.written }))
  fireEvent.change(screen.getByLabelText(zh.skillImport.write), { target: { value: '已审核指令' } })
  fireEvent.click(screen.getByRole('button', { name: zh.skillImport.file }))
  fireEvent.change(screen.getByLabelText(zh.capabilities.importFile), {
    target: { files: [new File(['invalid'], 'unsupported.txt')] },
  })
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.previewSource }))
  await screen.findByRole('alert')
  fireEvent.click(screen.getByRole('button', { name: zh.skillImport.written }))
  expect(screen.getByLabelText(zh.skillImport.write)).toHaveValue('已审核指令')
  fireEvent.change(screen.getByLabelText(zh.skillImport.write), {
    target: { value: '重新手填的指令' },
  })
  expect(screen.getByRole('button', { name: zh.capabilities.previewSource })).toBeEnabled()
  expect(writes).toHaveLength(0)
})

it('resets dependency selection from one repository to the next sole candidate', async () => {
  page(<Installation kind="skill" handoff={null} done={vi.fn()} />)
  await screen.findByRole('button', { name: zh.skillImport.file })
  const normal = globalThis.fetch
  vi.stubGlobal('fetch', async (path: string, init: RequestInit = {}) => {
    const response = await normal(path, init)
    if (!path.endsWith('/skill-imports') || !String(init.body).includes('/second')) return response
    const data = await response.json()
    return Response.json({
      ...data,
      repository: 'https://github.com/owner/second',
      commit: 'f'.repeat(40),
      candidates: [
        {
          ...data.candidates[0],
          name: 'other-skill',
          path: 'second-skill',
          digest: 'e'.repeat(64),
        },
      ],
    })
  })
  const url = screen.getByLabelText(zh.capabilities.repositoryUrl)
  fireEvent.change(url, { target: { value: 'https://github.com/owner/first' } })
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.previewSource }))
  fireEvent.click(await screen.findByText(/本人补录操作/))
  fireEvent.click(await screen.findByRole('checkbox', { name: /Office mail/ }))
  fireEvent.click(screen.getByRole('button', { name: zh.skillImport.back }))
  fireEvent.change(screen.getByLabelText(zh.capabilities.repositoryUrl), {
    target: { value: 'https://github.com/owner/second' },
  })
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.previewSource }))
  expect(await screen.findByRole('radio', { name: /other-skill/ })).toBeChecked()
  fireEvent.click(await screen.findByText(/本人补录操作/))
  expect(await screen.findByRole('checkbox', { name: /Office mail/ })).not.toBeChecked()
  fireEvent.click(screen.getByRole('button', { name: zh.skillImport.confirm }))
  await waitFor(() => expect(writes.at(-1)?.body.path).toBe('second-skill'))
  await waitFor(() => expect(writes.at(-1)?.body.tool_requirements).toHaveLength(0))
})

it('clears both credentials when switching to another service', async () => {
  const second = { ...catalog.services[0], service_id: crypto.randomUUID(), provider: 'Second' }
  catalog.services.push(second)
  page(<Installation kind="connection" handoff={null} done={vi.fn()} />)
  await screen.findByLabelText(zh.capabilities.account)
  expect(screen.getByRole('radio', { name: zh.capabilities.authNone })).toBeChecked()
  expect(screen.queryByLabelText(zh.capabilities.token)).toBeNull()
  fireEvent.click(screen.getByRole('radio', { name: zh.capabilities.authToken }))
  const account = screen.getByLabelText(zh.capabilities.account)
  const token = screen.getByLabelText(zh.capabilities.token)
  expect(token).toBeRequired()
  fireEvent.change(account, { target: { value: 'first account' } })
  fireEvent.change(token, { target: { value: 'fixture' } })
  fireEvent.change(screen.getByLabelText(zh.capabilities.service), {
    target: { value: second.service_id },
  })
  expect(screen.getByLabelText(zh.capabilities.account)).toHaveValue('')
  expect(screen.queryByLabelText(zh.capabilities.token)).toBeNull()
  fireEvent.click(screen.getByRole('radio', { name: zh.capabilities.authToken }))
  expect(screen.getByLabelText(zh.capabilities.token)).toHaveValue('')
  expect(writes).toHaveLength(0)
})

it('requires a new uninstall confirmation when the asset revision changes', async () => {
  page(<Installation kind="skill" pin={catalog.assets[1]} handoff={null} done={vi.fn()} />)
  fireEvent.click(await screen.findByRole('button', { name: zh.capabilities.uninstall }))
  expect(
    await screen.findByRole('button', { name: zh.capabilities.confirmUninstall }),
  ).toBeVisible()
  const next = structuredClone(catalog)
  next.assets.forEach((asset) => {
    asset.revision += 1
  })
  act(() => {
    clients[0].setQueryData(
      [
        'workbench-method-skill-center',
        fixtures.Call.owner_actor_id,
        'form',
        'skill',
        { id: catalog.assets[1].id, revision: catalog.assets[1].revision },
      ],
      { ...fixtures.InstallationView, asset: next.assets[1] },
    )
  })
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: zh.capabilities.confirmUninstall })).toBeNull(),
  )
  expect(writes).toHaveLength(0)
})

it('retains the external account and blocks tool approval and reauthorization', async () => {
  const asset = catalog.assets[0]
  Object.assign(asset.detail, {
    auth: 'oauth',
    oauth: {
      protocol: 'a2a',
      provider_id: 'agent',
      issuer: 'https://issuer.example',
      account_id: 'account-a',
      scopes: ['read'],
    },
  })
  Object.assign(catalog.services[0], {
    protocol: 'a2a',
    provider_id: 'agent',
    authentication: ['oauth'],
    authorization: {
      provider_id: 'office',
      scopes: ['read', 'profile'],
      required: ['read'],
      basis_digest: 'b'.repeat(64),
    },
  })
  const call = callSchema.parse(structuredClone(fixtures.HostCall))
  Object.assign(call.detail, { execution_kind: 'formal_a2a' })
  page(
    <>
      <Installation kind="connection" pin={catalog.assets[0]} handoff={null} done={vi.fn()} />
      <CapabilityActionCard call={call} />
    </>,
  )
  await waitFor(() => expect(screen.getAllByText(zh.externalHistory.title)).toHaveLength(1))
  expect(screen.queryByRole('button', { name: zh.capabilities.reauthorizeAccount })).toBeNull()
  expect(screen.queryByRole('button', { name: zh.capabilities.allowOnce })).toBeNull()
  expect(screen.getByRole('button', { name: zh.capabilities.decline })).toBeVisible()
  expect(writes).toHaveLength(0)
})

it('shows separate external accounts and submits only the confirmed original receipt reference', async () => {
  const first = fixtures.Asset.id,
    second = fixtures.HostCall.id
  const record = {
    id: fixtures.Call.id,
    session_id: fixtures.Call.session_id,
    project_id: null,
    task_id: null,
    work_visible: true,
    submitted_at: '2026-12-15T01:02:00Z',
    original_status: 'unknown',
    remote_id: 'remote-only',
    remote_state: 'TASK_STATE_WORKING',
    latest_action: 'check',
    latest_status: 'confirmed',
    cancel_requested: false,
    snapshot: 'a'.repeat(64),
    can_check: true,
    can_cancel: true,
  }
  const account = {
    id: first,
    revision: 4,
    name: 'Example',
    service: 'https://external.example',
    account: 'Account one',
    scopes: ['read'],
    status: 'active',
    activity: '2026-12-15T02:02:00Z',
    bindings: 2,
    calls: 1,
  }
  const base = '/api/workbench/capabilities/external-accounts'
  const path = base + '/' + first + '/submissions'
  const requests: unknown[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    if (url === base)
      return Response.json({ accounts: [account], next: { at: account.activity, id: first } })
    if (url.startsWith(base + '?at='))
      return Response.json({
        accounts: [{ ...account, id: second, account: 'Account two' }],
        next: null,
      })
    if (url === path) return Response.json({ submissions: [record], next: null })
    if (url === path + '/' + record.id && init.method === 'POST') {
      requests.push(JSON.parse(String(init.body)))
      Object.assign(record, {
        can_cancel: false,
        cancel_requested: true,
        latest_action: 'cancel',
        latest_status: 'unknown',
      })
      return Response.json(record)
    }
    throw new Error('unexpected path ' + url)
  })
  page(<ExternalHistory />)
  fireEvent.click(await screen.findByText(zh.externalHistory.moreAccounts))
  expect(await screen.findByText(/Account two/)).toBeVisible()
  fireEvent.click(screen.getAllByRole('button', { name: /查看原工作/ })[0])
  expect(await screen.findByRole('link', { name: zh.externalHistory.work })).toHaveAttribute(
    'href',
    '/zh-CN/workbench/chat/' + record.session_id,
  )
  fireEvent.click(screen.getByRole('button', { name: zh.externalHistory.requestCancel }))
  expect(requests).toHaveLength(0)
  fireEvent.click(screen.getByRole('button', { name: zh.externalHistory.confirmCancel }))
  expect(await screen.findByText(zh.externalHistory.unknown)).toBeVisible()
  expect(screen.queryByRole('button', { name: zh.externalHistory.requestCancel })).toBeNull()
  expect(requests).toEqual([
    { session_id: record.session_id, revision: 4, action: 'cancel', snapshot: record.snapshot },
  ])
})

it.each(['expired', 'missing', 'empty'] as const)(
  'keeps %s business evidence read-only',
  async (state) => {
    const call = calls.calls[0]
    if (state === 'expired') call.business_decision!.expires_at = '2001-01-01T00:00:00Z'
    if (state === 'empty') call.business_decision!.options = []
    if (state === 'missing') delete call.business_decision
    page(<CapabilityActionCard call={call} />)
    expect(screen.getByText(zh.capabilities.noDecision)).toBeVisible()
    expect(screen.queryByRole('button', { name: zh.capabilities.allowOnce })).toBeNull()
    expect(screen.queryByRole('button', { name: zh.capabilities.decline })).toBeNull()
    expect(writes).toHaveLength(0)
  },
)
it('does not reuse an action card linked to a different question', async () => {
  const call = calls.calls[0]
  page(
    <PendingConnectorAction
      sessionId={call.session_id}
      callId={call.id}
      interactionId={call.session_id}
    />,
  )
  expect(await screen.findByText(zh.capabilities.missingApproval)).toBeVisible()
  expect(writes).toHaveLength(0)
})
it.each(['unknown', 'pending_dispatch', 'not_dispatched'] as const)(
  'keeps a consumed approval separate from %s',
  (state) => {
    const call = calls.calls[0]
    call.status = state
    call.business_decision = {
      ...call.business_decision!,
      status: 'consumed',
      choice: 'accept',
      options: [],
    }
    page(<CapabilityActionCard call={call} />)
    expect(screen.getByRole('heading')).toHaveTextContent(zh.capabilities.state[state])
    if (state !== 'unknown') expect(screen.queryByText(zh.capabilities.unknownOutcome)).toBeNull()
    expect(screen.getByText(zh.capabilities.decisionReceipt.accept)).toBeVisible()
    expect(screen.queryByRole('button', { name: zh.capabilities.allowOnce })).toBeNull()
    expect(writes).toHaveLength(0)
  },
)

it('hides the previous owner’s withdrawal after changing users', () => {
  const old = crypto.randomUUID()
  page(
    <ReadApprovalControl
      approvalId={old}
      owner={crypto.randomUUID()}
      revoked={false}
      sessionId={selection.session_id}
    />,
  )
  expect(screen.queryByText(zh.capabilities.revokeRead)).not.toBeInTheDocument()
  expect(fetch).not.toHaveBeenCalled()
})
function readCall() {
  const call = calls.calls[0]
  toolDetail(call).tool.name = 'read_record'
  toolDetail(call).purpose = '核对季度报告'
  toolDetail(call).account_label = '本人账号'
  toolDetail(call).approval = {
    effect: 'read',
    operation: 'record.fetch',
    destination: 'https://records.example.test/mcp',
    resources: [{ resource_kind: 'connector', resource_role: 'record', values: ['季度报告摘要'] }],
    attachments: [],
    arguments_digest: 'a'.repeat(64),
    read_until: '2099-01-02T09:10:11Z',
    granted: false,
    revoked: false,
    origin: null,
    verified_zero_cost: false,
  }
  return call
}

it('separates the reply deadline from the repeat-read limit without deciding on disclosure', () => {
  const call = readCall()
  call.business_decision!.options.push('accept_read_scope')
  page(<CapabilityActionCard call={call} />)
  expect(screen.getByRole('heading', { name: '允许读取「季度报告摘要」吗？' })).toBeVisible()
  for (const text of [
    '本人账号',
    '核对季度报告',
    '季度报告摘要',
    'records.example.test',
    zh.capabilities.unknownActionCost,
    zh.capabilities.repeatCondition,
  ])
    expect(screen.getByText(text)).toBeVisible()
  expect(screen.getByText(zh.capabilities.replyBy).querySelector('time')).toHaveAttribute(
    'datetime',
    call.business_decision!.expires_at,
  )
  expect(screen.getByText(/可重复读取至/)).toHaveTextContent(
    new Date(toolDetail(call).approval!.read_until!).toLocaleString('zh-CN'),
  )
  const tool = screen.getByText(/read_record · 操作/)
  expect(tool).not.toBeVisible()
  const address = screen.getByText('https://records.example.test/mcp')
  expect(address).not.toBeVisible()
  fireEvent.click(screen.getByText(zh.capabilities.basis))
  expect(tool).toBeVisible()
  expect(address).toBeVisible()
  expect(screen.getAllByRole('button')).toHaveLength(3)
  expect(writes).toHaveLength(0)
})

it.each(['once', 'expired', 'lateScope'] as const)(
  'only offers current permissions for %s',
  (mode) => {
    const call = readCall()
    if (mode !== 'once') call.business_decision!.options.push('accept_read_scope')
    if (mode === 'expired') call.business_decision!.expires_at = '2000-01-01T00:00:00Z'
    if (mode === 'lateScope') toolDetail(call).approval!.read_until = '2001-01-01T00:00:00Z'
    page(<CapabilityActionCard call={call} />)
    expect(screen.queryByText(zh.capabilities.repeatCondition)).toBeNull()
    expect(screen.queryByRole('button', { name: zh.capabilities.allowReadScope })).toBeNull()
    if (mode === 'expired') {
      expect(screen.getByText(zh.capabilities.replyOver)).toBeVisible()
      expect(screen.queryAllByRole('button')).toHaveLength(0)
    } else expect(screen.getAllByRole('button')).toHaveLength(2)
    expect(writes).toHaveLength(0)
  },
)

it('keeps the original conversation when opening resource maintenance and sends only a reference', async () => {
  const replace = vi.fn()
  const blank = { opener: 'source', location: { replace }, closed: false }
  vi.stubGlobal(
    'open',
    vi.fn(() => blank),
  )
  page(<CapabilityPanel sessionId={selection.session_id} />)
  fireEvent.click(await screen.findByRole('button', { name: zh.capabilities.thisRun }))
  fireEvent.click(await screen.findByRole('button', { name: zh.capabilities.connections }))
  await waitFor(() =>
    expect(replace).toHaveBeenCalledWith('/zh-CN/workbench/methods?handoff=' + handoff),
  )
  expect(blank.opener).toBeNull()
  await screen.findByText(zh.maintenance.status.open)
  window.dispatchEvent(new Event('focus'))
  await screen.findByText(zh.maintenance.status.open)
  expect(screen.queryByText(zh.maintenance.status.completed)).toBeNull()
  returned = true
  window.dispatchEvent(new Event('focus'))
  await screen.findByText(zh.maintenance.status.completed)
  expect(writes.map((w) => w.body)).toEqual([
    {
      kind: 'mcp',
      operation_id: expect.any(String),
      selection_revision: selection.revision,
      session_id: selection.session_id,
    },
  ])
})

it('drops path parameters, rejects ambiguous references and closes only the selected request', async () => {
  queryString = 'returnTo=%2Fzh-CN%2Fworkbench%2Fchat%2F' + handoff
  const view = page(<MethodSkillCenterSection />)
  await screen.findByRole('button', { name: /Office mail/ })
  expect(screen.queryByText(zh.capabilities.returnToConversation)).toBeNull()
  view.unmount()
  queryString = 'handoff=' + handoff + '&handoff=' + handoff
  const invalid = page(<MethodSkillCenterSection />)
  await screen.findByText(zh.maintenance.invalid)
  expect(screen.queryByText(zh.capabilities.returnToConversation)).toBeNull()
  invalid.unmount()
  queryString = 'kind=skill&handoff=' + handoff
  page(<MethodSkillCenterSection />)
  fireEvent.click(await screen.findByRole('button', { name: zh.maintenance.cancel }))
  await screen.findByText(zh.maintenance.status.cancelled)
  expect(screen.queryByRole('button', { name: /Office mail/ })).toBeNull()
  expect(writes).toEqual([])
})

it('keeps defaults scoped to the connection and mode, and never silently drops excess operations', async () => {
  const id = fixtures.Call.id
  const t = zh.operationDefaults
  const path = '/api/workbench/method-skill-center/connections/' + id + '/defaults'
  const options = ['one', 'two'].map((name, i) => ({
    name,
    available: true,
    key: 'c_' + id.replaceAll('-', '') + '_' + String(i).repeat(16),
  }))
  const column = { remaining: 1, selected: [], unavailable: [] }
  const view = {
    connection_id: id,
    revision: 0,
    reason: 'unset',
    asset_revision: 3,
    basis: '1'.repeat(64),
    options,
    chat: column,
    work: column,
  }
  const button = (name: string) => screen.getByRole('button', { name })
  const box = (n: number, mode: string) =>
    screen.getByRole('checkbox', { name: options[n].name + ' · ' + mode })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit = {}) => {
      expect(String(input)).toBe(path)
      if (init.method === 'PUT') {
        const body = JSON.parse(String(init.body))
        writes.push({ path, body, headers: init.headers })
        return Response.json({ connection_id: id, operation_id: body.operation_id, revision: 1 })
      }
      const current = writes[0]?.body
      return Response.json(
        current
          ? {
              ...view,
              revision: 1,
              reason: 'saved',
              work: { ...column, selected: current.work },
              chat: { ...column, selected: current.chat },
            }
          : view,
      )
    }),
  )
  page(<ConnectionDefaults active id={id} revision={3} />)
  fireEvent.click(button(t.title))
  await screen.findByText(t.hint)
  fireEvent.click(box(0, t.work))
  fireEvent.click(box(1, t.work))
  expect(screen.getByRole('alert')).toHaveTextContent('two')
  expect(button(t.save)).toBeDisabled()
  fireEvent.click(button(t.cancel))
  expect(box(0, t.work)).not.toBeChecked()
  expect(writes).toHaveLength(0)
  fireEvent.click(box(1, t.work))
  fireEvent.click(box(0, t.chat))
  await waitFor(() => expect(button(t.save)).toBeEnabled())
  fireEvent.click(button(t.save))
  expect(await screen.findByText(t.done)).toBeVisible()
  expect(writes).toHaveLength(1)
  expect(writes[0].body).toEqual({
    revision: 0,
    asset_revision: 3,
    basis: view.basis,
    chat: [options[0].key],
    work: [options[1].key],
    operation_id: expect.any(String),
  })
  expect(box(0, t.chat)).toBeChecked()
  expect(box(1, t.chat)).not.toBeChecked()
  expect(box(1, t.work)).toBeChecked()
  expect(box(0, t.work)).not.toBeChecked()
})

it('distinguishes the service registration from the paired computer in this question', async () => {
  const row = selection.operation_accounts[0]
  const sample = callSchema.parse(fixtures.LocalListing)
  const approval = toolDetail(sample).approval!
  row.paired = approval.paired!
  row.tools[0].local = approval.local
  page(<CapabilityPanel sessionId={selection.session_id} />)
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.thisRun }))
  expect(await screen.findByText(/通过 Link 在尾号 44556677/)).toHaveTextContent(row.url)
  expect(screen.queryByText(/调用时将参数发送至/)).toBeNull()
  expect(screen.getByText(/本机设备尾号 44556677/)).toBeVisible()
})

it('preserves the revision of each selected account before a turn has started', async () => {
  const a = selection.operation_accounts[0]
  const c = zh.capabilities
  page(<CapabilityPanel sessionId={selection.session_id} />)
  fireEvent.click(screen.getByRole('button', { name: c.thisRun }))
  expect(await screen.findByText(c.savedForNext)).toBeVisible()
  expect(screen.queryByText(c.mount.available)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: c.saveSelection }))
  await waitFor(() =>
    expect(writes[0]?.body.tool_proofs).toEqual({ [a.tools[0].key]: a.tools[0].selection_proof }),
  )
  expect(selectionPutSchema.safeParse({ revision: 1, tools: [] }).success).toBe(false)
  expect(
    selectionPutSchema.safeParse({ revision: 1, tool_revisions: { [a.tools[0].key]: a.revision } })
      .success,
  ).toBe(false)
})

it('keeps a replacement unchecked until the old choice is removed and reviewed', async () => {
  const c = zh.capabilities
  const [op] = selection.operation_accounts[0].tools
  selection.issues = [{ code: 'operation_changed', ref: op.key }]
  op.operation_version = '2.1'
  page(<CapabilityPanel sessionId={selection.session_id} />)
  fireEvent.click(screen.getByRole('button', { name: c.thisRun }))
  expect(await screen.findByText(c.issue.operation_changed, { exact: false })).toBeVisible()
  expect(screen.getByText(/操作版本 2\.1/)).toHaveTextContent(c.unknownActionCost)
  const checkbox = screen.getByRole('checkbox', { name: /Office mail/ })
  const save = screen.getByRole('button', { name: c.saveSelection })
  expect(checkbox).not.toBeChecked()
  expect(checkbox).toBeDisabled()
  expect(save).toBeDisabled()
  fireEvent.click(
    screen.getByRole('button', { name: c.discardTool.replace('{key}', op.key.slice(-8)) }),
  )
  expect(checkbox).toBeEnabled()
  expect(checkbox).not.toBeChecked()
  fireEvent.click(checkbox)
  expect(writes).toHaveLength(0)
  fireEvent.click(save)
  await waitFor(() => expect(writes[0]?.body.tool_proofs).toEqual({ [op.key]: op.selection_proof }))
})

it.each(['available', 'unverified', 'closed'] as const)(
  'distinguishes %s inventory from evidence of a call',
  async (state) => {
    const c = zh.capabilities
    const a = selection.operation_accounts[0]
    const prior = state === 'closed'
    const latest = prior ? selection.session_id : null
    selection.prepared_revision = selection.revision
    selection.preparation = prior ? 'completed' : 'applied'
    selection.turn = {
      turn_id: 'isolated-turn',
      load: {
        candidates: 1,
        declarations: 1,
        declaration_bytes: 1598,
        search_only: false,
        searches: 0,
      },
      operations: [
        {
          connection_id: a.connection_id,
          revision: a.revision,
          name: a.tools[0].name,
          state,
          records: prior ? 1 : state === 'available' ? 0 : null,
          latest,
        },
      ],
    }
    if (prior) {
      a.revision++
      selection.issues = [{ code: 'revision_changed', ref: a.tools[0].key }]
    }
    page(<CapabilityPanel sessionId={selection.session_id} />)
    fireEvent.click(screen.getByRole('button', { name: c.thisRun }))
    expect(await screen.findByText(c.mount[state])).toBeVisible()
    if (prior) {
      expect(screen.getByText(c.lastRecord.replace('{id}', selection.session_id))).toBeVisible()
      expect(screen.getByText(c.staleTools)).toBeVisible()
      const save = screen.getByRole('button', { name: c.saveSelection })
      expect(save).toBeDisabled()
      fireEvent.click(
        screen.getByRole('button', {
          name: c.discardTool.replace('{key}', a.tools[0].key.slice(-8)),
        }),
      )
      expect(save).toBeEnabled()
      fireEvent.click(save)
      await waitFor(() => expect(writes[0]?.body.tool_proofs).toEqual({}))
    } else {
      expect(screen.getByText(state === 'available' ? c.noCalls : c.callsUnverified)).toBeVisible()
      expect(writes).toHaveLength(0)
    }
  },
)

it('keeps draft choices and browse position through a cross-group search without saving', async () => {
  const original = selection.operation_accounts[0],
    t = zh.connectionOperations
  const base = original.tools[0]
  original.tools = Array.from({ length: 13 }, (_, i) => ({
    ...base,
    key: 'item-' + i,
    name: 'shipment_' + i,
    label: {
      audience: 'personal',
      revision: 1,
      source: 'owner',
      wording: {
        title: '办理 ' + i,
        purpose: i === 0 ? '签收日期' : '核对订单',
        category: i < 2 ? '收件' : '发货',
      },
    },
  }))
  selection.tools = []
  selection.tool_limit = 1
  page(<CapabilityPanel sessionId={selection.session_id} />)
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(zh.capabilities.thisRun) }))
  const group = await screen.findByRole('combobox', { name: t.group })
  const check = (name: RegExp) => screen.getByRole('checkbox', { name })
  fireEvent.change(group, { target: { value: '发货' } })
  fireEvent.click(screen.getByRole('button', { name: t.next }))
  fireEvent.click(check(/shipment_12/))
  const input = screen.getByRole('searchbox', { name: t.search })
  fireEvent.change(input, { target: { value: '签收日期' } })
  expect(fireEvent.keyDown(input, { key: 'Enter' })).toBe(false)
  expect(check(/shipment_0/)).toBeDisabled()
  expect(screen.getByText('找到 1 项')).toBeVisible()
  expect(check(/shipment_0/)).toHaveAccessibleName(/收件 · 本人已纠正/)
  fireEvent.click(screen.getByRole('button', { name: t.clear }))
  expect(screen.getByRole('combobox', { name: t.group })).toHaveValue('发货')
  expect(check(/shipment_12/)).toBeChecked()
  expect(screen.getByText('第 2 / 2 页')).toBeVisible()
  expect(writes).toHaveLength(0)
})

it('reports an interrupted account separately from a complete empty search and rejects flat lists', async () => {
  const t = zh.connectionOperations,
    original = selection.operation_accounts[0]
  expect(selectionSchema.safeParse({ ...selection, available_tools: [] }).success).toBe(false)
  original.listing = 'incomplete'
  original.tools[0].eligibility = 'held'
  selection.tools = []
  page(<CapabilityPanel sessionId={selection.session_id} />)
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(zh.capabilities.thisRun) }))
  expect(await screen.findByText(zh.connectionRefresh.incomplete)).toBeVisible()
  expect(screen.getByRole('checkbox', { name: /Office mail/ })).toBeDisabled()
  fireEvent.change(screen.getByRole('searchbox', { name: t.search }), {
    target: { value: 'missing' },
  })
  expect(screen.getByText(/仅在已保存的清单中找到 0 项/)).toBeVisible()
  expect(screen.queryByText(t.noMatch)).toBeNull()
  expect(writes).toHaveLength(0)
})

it('keeps native input and response contracts separate from the reviewed operation effect', async () => {
  const t = zh.connectionOperations
  const asset = catalog.assets[0]
  const key = asset.detail.tools[0].key
  Object.assign(catalog.operation_evidence, {
    [key]: {
      effect: 'send',
      eligibility: 'active',
      operation_version: '1',
      agent_approved: true,
      direct_approved: false,
      verified_zero_cost: false,
      resource_fields: [{ role: 'recipient', path: ['to'] }],
      attachment_field: null,
      descriptor_digest: 'c'.repeat(64),
    },
  })
  page(<Installation kind="connection" pin={asset} handoff={null} done={vi.fn()} />)
  fireEvent.click(await screen.findByText(/查看操作 · 本账号可见 1 项，可选 1 项/))
  expect(screen.getByText(/外发 · 可选用/)).toBeVisible()
  fireEvent.click(screen.getByText(t.contract))
  expect(screen.getByText(/"receipt"/)).toBeVisible()
  const search = screen.getByRole('searchbox', { name: t.search })
  fireEvent.change(search, { target: { value: 'missing' } })
  expect(screen.getByText(t.noMatch)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: t.clear }))
  fireEvent.change(search, { target: { value: 'ONE NOTICE' } })
  expect(screen.getByText('找到 1 项')).toBeVisible()
  expect(writes).toHaveLength(0)
})

it('does not request an obsolete detail revision after a successful refresh', async () => {
  const done = vi.fn()
  const { id, revision } = catalog.assets[0]
  const pin = { id, revision }
  page(<Installation kind="connection" pin={pin} handoff={null} done={done} />)
  fireEvent.click(await screen.findByRole('button', { name: zh.capabilities.refreshTools }))
  await waitFor(() => expect(done).toHaveBeenCalledOnce())
  const reads = vi
    .mocked(fetch)
    .mock.calls.filter(([path]) => String(path).includes('/installations/connection?'))
  expect(reads).toHaveLength(1)
  expect(writes).toHaveLength(1)
  expect(writes[0].path).toContain('/connections/' + id + '/refresh')
  expect(writes[0].body).toEqual({ revision, operation_id: expect.any(String) })
})

it('recovers a lost listing response after reopen without rediscovery', async () => {
  const { id, revision } = catalog.assets[0]
  const pin = { id, revision }
  const path = '/api/workbench/method-skill-center/connections/' + id + '/refresh'
  const original = global.fetch
  const operations: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit = {}) => {
      if (input === path) {
        operations.push(JSON.parse(String(init.body)).operation_id)
        throw new Error('response lost')
      }
      if (input === path + '/' + operations[0]) {
        return Response.json({
          connection_id: id,
          revision,
          publication_revision: null,
          status: 'incomplete',
          discovery_id: crypto.randomUUID(),
          last_checked_at: null,
          finished_at: null,
          held: ['send'],
          changes: [],
          unread: true,
        })
      }
      return original(input, init)
    }),
  )
  const onReceipt = vi.fn()
  const mount = () =>
    page(
      <Installation
        kind="connection"
        pin={pin}
        handoff={null}
        done={vi.fn()}
        refreshed={onReceipt}
      />,
    )
  const first = mount()
  fireEvent.click(await screen.findByRole('button', { name: zh.capabilities.refreshTools }))
  await screen.findByText(zh.connectionRefresh.lost)
  first.unmount()
  mount()
  fireEvent.click(await screen.findByRole('button', { name: zh.connectionRefresh.retrieve }))
  await waitFor(() =>
    expect(onReceipt).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'incomplete', held: ['send'] }),
    ),
  )
  expect(operations).toHaveLength(1)
})

it('recovers a lost submission across reopen without resending the service request or the handoff', async () => {
  const base = '/api/workbench/method-skill-center/requests'
  const request = crypto.randomUUID()
  const posts: Record<string, string>[] = []
  const original = global.fetch
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit = {}) => {
      const path = String(input)
      if (!path.startsWith(base)) return original(input, init)
      if (init.method === 'POST') {
        posts.push(JSON.parse(String(init.body)))
        throw new Error('Lost response')
      }
      if (path.startsWith(base + '/receipts/')) {
        expect(path).toBe(base + '/receipts/' + posts[0].operation_id)
        return Response.json({
          operation_id: posts[0].operation_id,
          revision: 1,
          action: 'submit',
          request_id: request,
        })
      }
      expect(path).toBe(base + '?request_id=' + request)
      return Response.json({
        items: [
          {
            ...{ name: posts[0].name, documentation: posts[0].documentation },
            request_id: request,
            revision: 3,
            submitted_at: new Date().toISOString(),
            state: 'accepted',
            public_reason: 'Pending connection review',
            availability: 'pending',
            service_id: null,
          },
        ],
        cursor: null,
      })
    }),
  )
  const inst = <Installation kind="connection" handoff={handoff} done={vi.fn()} />
  const first = page(inst)
  const t = zh.mcpRequests
  fireEvent.click(await screen.findByRole('button', { name: t.apply }))
  fireEvent.change(screen.getByLabelText(t.name), { target: { value: 'Hosted mail' } })
  fireEvent.change(screen.getByLabelText(t.documentation), {
    target: { value: 'https://hosted.example/docs' },
  })
  fireEvent.click(screen.getByRole('button', { name: t.submit }))
  await screen.findByText(t.unknownResult)
  expect(posts).toEqual([
    {
      operation_id: expect.any(String),
      name: 'Hosted mail',
      documentation: 'https://hosted.example/docs',
    },
  ])
  first.unmount()
  page(inst)
  fireEvent.click(await screen.findByRole('button', { name: t.checkReceipt }))
  fireEvent.click(await screen.findByRole('button', { name: t.progress }))
  await screen.findByText('Pending connection review')
  expect(screen.queryByRole('button', { name: t.connect })).toBeNull()
  expect(posts).toHaveLength(1)
})

it('keeps a disconnected account as history and offers no credential replacement', async () => {
  const account = catalog.assets[0]
  Object.assign(account, { status: 'disconnected' })
  page(<Installation kind="connection" pin={account} done={vi.fn()} handoff={null} />)
  await screen.findByText(zh.capabilities.localRemoved)
  expect(screen.getByText(zh.capabilities.revokeBearer)).toBeVisible()
  expect(screen.getByText(zh.capabilities.newIdentity)).toBeVisible()
  expect(screen.queryByRole('button', { name: zh.capabilities.renew })).toBeNull()
  expect(writes).toHaveLength(0)
})

it('keeps an unverified bearer account separate when the token changes', async () => {
  page(<Installation kind="connection" pin={catalog.assets[0]} handoff={null} done={vi.fn()} />)
  expect(await screen.findByText(zh.capabilities.unverifiedBearer)).toBeVisible()
  expect(screen.queryByRole('button', { name: zh.capabilities.renew })).toBeNull()
  expect(writes).toHaveLength(0)
})

it('requires a new token to verify the original account before replacement', async () => {
  Object.assign(catalog.assets[0].detail, { bearer_verified: true })
  page(<Installation kind="connection" pin={catalog.assets[0]} handoff={null} done={vi.fn()} />)
  expect(await screen.findByText(zh.capabilities.verifiedBearer)).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.renew }))
  expect(screen.getByLabelText(zh.capabilities.token)).toBeRequired()
  expect(screen.getByLabelText(zh.capabilities.token)).toHaveValue('')
  expect(writes).toHaveLength(0)
})

it('recovers a lost setup response by number without retaining or resending the token', async () => {
  const t = zh.connectionResults,
    c = zh.capabilities
  const original = globalThis.fetch
  const root = '/api/workbench/method-skill-center/'
  const calls: string[] = []
  let op = ''
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit = {}) => {
      if (input === root + 'connections') {
        const data = JSON.parse(String(init.body))
        expect(data.auth).toBe('bearer')
        op = data.operation_id
        calls.push('send')
        throw new Error('Lost response')
      }
      if (input === root + 'connection-results/' + op) {
        calls.push('lookup')
        return Response.json({
          operation_id: op,
          provider_id: null,
          requested: null,
          granted: null,
          expires_at: null,
          revocation: 'none',
          service_id: catalog.services[0].service_id,
          service_revision: 1,
          service_name: 'Office',
          connection_name: 'My account',
          auth: 'bearer',
          target_id: null,
          target_revision: null,
          handoff_id: null,
          status: 'connected',
          connection_id: catalog.assets[0].id,
          revision: 1,
          discovery_id: null,
          started_at: '2026-12-18T01:12:00Z',
          finished_at: '2026-12-18T01:12:05Z',
        })
      }
      return original(input, init)
    }),
  )
  const open = vi.fn()
  const form = <Installation kind="connection" handoff={null} done={vi.fn()} connected={open} />
  const first = page(form)
  fireEvent.click(await screen.findByRole('radio', { name: c.authToken }))
  fireEvent.change(screen.getByLabelText(c.name), { target: { value: 'My account' } })
  fireEvent.change(screen.getByLabelText(c.account), { target: { value: 'Office' } })
  fireEvent.change(screen.getByLabelText(c.token), { target: { value: 'no-storage-123' } })
  fireEvent.click(screen.getByRole('button', { name: c.connect }))
  await screen.findByText(t.lost)
  expect(screen.getByLabelText(c.token)).toHaveValue('')
  expect(screen.getByRole('button', { name: c.connect })).toBeDisabled()
  expect(JSON.stringify(sessionStorage)).not.toContain('no-storage-123')
  expect(JSON.stringify(sessionStorage)).toContain(op)
  first.unmount()
  page(form)
  fireEvent.click(await screen.findByRole('button', { name: t.lookup }))
  fireEvent.click(await screen.findByRole('button', { name: t.account }))
  expect(open).toHaveBeenCalledWith(catalog.assets[0].id)
  expect(calls).toEqual(['send', 'lookup'])
  expect(JSON.stringify(sessionStorage)).not.toContain(op)
})

it.each(['expired', 'authorizing'])(
  'closes only the %s authorization and reads its original receipt',
  async (initial) => {
    const t = zh.connectionResults,
      operation = crypto.randomUUID()
    const calls: string[] = []
    const root = '/api/workbench/method-skill-center/'
    let cancelled = false
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string, init: RequestInit) => {
        const mutate = init.method === 'POST'
        expect(path).toBe(
          root +
            (mutate
              ? 'authorizations/' + operation + '/cancel'
              : 'connection-results/' + operation),
        )
        calls.push(init.method!)
        if (mutate) cancelled = true
        return Response.json({
          operation_id: operation,
          service_id: catalog.services[0].service_id,
          service_revision: 1,
          service_name: 'Office',
          connection_name: 'Office account',
          auth: 'oauth',
          target_id: null,
          target_revision: null,
          handoff_id: handoff,
          connection_id: null,
          revision: null,
          provider_id: 'example',
          requested: ['use'],
          granted: null,
          revocation: 'none',
          discovery_id: null,
          status: cancelled ? (initial === 'expired' ? 'expired' : 'cancelled') : initial,
          started_at: '2026-12-18T01:12:00Z',
          expires_at: '2026-12-18T01:22:00Z',
          finished_at: cancelled ? '2026-12-18T01:14:00Z' : null,
        })
      }),
    )
    page(<AuthorizationResult operation={operation} handoff={handoff} />)
    const label = initial === 'expired' ? t.closeExpired : t.cancel
    fireEvent.click(await screen.findByRole('button', { name: label }))
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: label })).not.toBeInTheDocument(),
    )
    expect(await screen.findByText(initial === 'expired' ? t.expired : t.cancelled)).toBeVisible()
    expect(calls).toEqual(['GET', 'POST', 'GET'])
  },
)

it('checks public definitions on demand before entering account credentials', async () => {
  const t = zh.publicOperations,
    c = zh.connectionOperations
  page(<Installation kind="connection" handoff={null} done={vi.fn()} />)
  const show = await screen.findByRole('button', { name: t.show.replace('{count}', '1') })
  expect(screen.queryByText(t.scope)).toBeNull()
  fireEvent.click(show)
  const op = fixtures.PublicOperations.items[0]
  expect(await screen.findByText(op.name)).toBeVisible()
  fireEvent.click(screen.getByText(c.original))
  expect(screen.getByText(op.description)).toBeVisible()
  fireEvent.click(screen.getByText(c.contract))
  expect(screen.getByText(c.digest.replace('{digest}', op.descriptor_digest))).toBeVisible()
  fireEvent.change(screen.getByLabelText(c.search), { target: { value: 'missing' } })
  fireEvent.click(screen.getByRole('button', { name: t.search }))
  expect(await screen.findByText(t.none)).toBeVisible()
  expect(screen.queryByText(op.name)).toBeNull()
  expect(writes).toHaveLength(0)
})

it('requires a separate approval and resolves a lost download reply by reading the original receipt', async () => {
  const t = zh.programOriginal
  const offer = fixtures.OriginalReceipt
  const approved = {
    ...offer,
    status: 'staged',
    approved_at: '2026-12-21T01:00:00Z',
    expires_at: '2026-12-21T01:30:00Z',
    received_at: '2026-12-21T01:00:02Z',
  }
  let result: unknown = offer
  const seen: string[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    expect(url).toBe(
      `/api/workbench/sessions/${offer.target.session_id}/capability-calls/${offer.target.call_id}/original`,
    )
    seen.push(init.method!)
    if (init.method === 'POST') {
      expect(new Headers(init.headers).get('X-CSRF-Token')).toBe('csrf-fixture')
      const body = JSON.parse(String(init.body))
      if (body.action === 'download') {
        expect(body).toEqual(fixtures.OriginalDecision)
        result = approved
        throw Error('lost response')
      }
      expect(body).toEqual({ action: 'discard', basis: offer.basis })
      result = { ...approved, status: 'discarded', cleared_at: '2026-12-21T01:01:00Z' }
    }
    return Response.json(result)
  })
  page(<CapabilityActionCard call={callSchema.parse(fixtures.BrowserListing)} />)
  expect(seen).toEqual([])
  fireEvent.click(screen.getByText(t.open))
  expect(await screen.findByText(t.available)).toBeVisible()
  expect(screen.getByText(/仅供本人程序试跑.*30 分钟/)).toBeVisible()
  expect(screen.getByText(new RegExp(offer.target.workspace))).toBeVisible()
  expect(seen).toEqual(['GET'])
  fireEvent.click(screen.getByText(t.download))
  expect(await screen.findByText(t.lost)).toBeVisible()
  expect(screen.queryByText(t.download)).toBeNull()
  fireEvent.click(screen.getByText(t.refresh))
  expect(await screen.findByText(t.staged)).toBeVisible()
  expect(screen.queryByText(t.download)).toBeNull()
  fireEvent.click(screen.getByText(t.discard))
  expect(await screen.findByText(t.discarded)).toBeVisible()
  expect(screen.queryByText(t.discard)).toBeNull()
  expect(seen).toEqual(['GET', 'POST', 'GET', 'POST'])
})

it.each([
  { call_id: fixtures.BrowserListing.owner_actor_id },
  { path: '/other' },
  { purpose: 'publish' },
  { file: { ...fixtures.OriginalReceipt.target.file, version: 'r14' } },
  { data_base64: 'hidden' },
])('blocks a substituted destination, original or unsolicited file %o', async (extra) => {
  const offer = fixtures.OriginalReceipt
  vi.stubGlobal('fetch', async () =>
    Response.json({ ...offer, target: { ...offer.target, ...extra } }),
  )
  page(<CapabilityActionCard call={callSchema.parse(fixtures.BrowserListing)} />)
  fireEvent.click(screen.getByText(zh.programOriginal.open))
  expect(await screen.findByText(zh.programOriginal.unavailable)).toBeVisible()
  expect(screen.queryByText(zh.programOriginal.download)).toBeNull()
})

it('shows the observed source listing and separates it from file delivery', () => {
  const call = callSchema.parse(fixtures.BrowserListing)
  page(<CapabilityActionCard call={call} />)
  expect(screen.getByText('shipments.csv')).toBeVisible()
  expect(screen.getByText(/来源版本 r13 · 544 字节/)).toBeVisible()
  expect(screen.getByText(/SHA-256 c6905667/)).toBeVisible()
  expect(screen.getByText(zh.browserOperation.listedOnly)).toBeVisible()
  expect(screen.queryByRole('link', { name: 'shipments.csv' })).toBeNull()
})

it.each([
  { name: '../x' },
  { bytes: 0 },
  { version: '' },
  { sha256: 'abc' },
  { url: 'https://other.example' },
])('rejects invalid file listing %o', (extra) => {
  const sample = structuredClone(fixtures.BrowserListing)
  Object.assign(sample.detail.result.structuredContent.file, extra)
  page(<CapabilityActionCard call={callSchema.parse(sample)} />)
  expect(screen.getByText(zh.browserOperation.check)).toBeVisible()
  expect(screen.queryByText(zh.browserOperation.listedOnly)).toBeNull()
})

it.each([fixtures.LocalListing, fixtures.BrowserRead, null])(
  'keeps only the permitted reply when the original operation is unavailable',
  (source) => {
    const call = readCall()
    if (source) toolDetail(call).approval = toolDetail(callSchema.parse(source)).approval
    call.business_decision!.options = ['decline']
    page(<CapabilityActionCard call={call} />)
    const t = zh.capabilities
    const effect = toolDetail(call).approval!.effect
    expect(screen.getByText(t.operationUnavailable)).toBeVisible()
    expect(screen.queryByRole('button', { name: t.approveEffect[effect] })).toBeNull()
    expect(screen.getByRole('button', { name: t.declineEffect[effect] })).toBeEnabled()
    expect(screen.queryByText(t.actionHint)).toBeNull()
  },
)

it('links a follow-up to the original checked result without exposing internal evidence', () => {
  const origin = fixtures.BrowserFollowup.detail.view_origin
  const follow = (ref: object) => ({
    ...fixtures.BrowserFollowup,
    detail: { ...fixtures.BrowserFollowup.detail, view_origin: ref },
  })
  const call = callSchema.parse(fixtures.BrowserFollowup)
  page(<CapabilityActionCard call={call} />)
  expect(screen.getByText(/实际发货日/)).toBeVisible()
  expect(screen.getByText(origin.call_id)).toBeVisible()
  expect(callSchema.safeParse(follow({ ...origin, entry_digest: 'private' })).success).toBe(false)
  expect(callSchema.safeParse(follow({ ...origin, valid_until: origin.verified_at })).success).toBe(
    false,
  )
})

it.each(['failed', 'unknown'] as const)(
  'reports a verified page change only for a definitive stop (%s)',
  (status) => {
    const call = callSchema.parse(fixtures.BrowserFollowup)
    const detail = call.detail
    if (!('view_origin' in detail && detail.view_origin)) throw new Error('missing origin')
    detail.view_origin.entry_changed = true
    detail.result = { isError: true }
    call.status = status
    call.browser_steps = call.browser_steps?.slice(0, 4)
    page(<CapabilityActionCard call={call} />)
    expect(screen.queryByText(/网页已变化/) !== null).toBe(status === 'failed')
    expect(screen.queryByText(zh.browserOperation.verified)).toBeNull()
  },
)

it('shows verified cloud data with the original evidence and scope', () => {
  const call = callSchema.parse(fixtures.BrowserRead)
  page(<CapabilityActionCard call={call} />)
  expect(screen.getByText(zh.browserOperation.where)).toBeVisible()
  expect(screen.getByText(zh.browserOperation.verified)).toBeVisible()
  expect(screen.getByText('2026-12-04')).toBeVisible()
  fireEvent.click(screen.getByText(/查阅网页操作记录/))
  expect(screen.getByText(/已核对查询值和结果/)).toBeVisible()
  expect(screen.getAllByText(/SHA-256 [a-f0-9]{64}/).length).toBeGreaterThanOrEqual(7)
})

it.each(['unknown', 'mismatch', 'incomplete', 'otherGeneration', 'wrongProof', 'noPage'])(
  'does not present %s as a verified browser result',
  (mode) => {
    const call = callSchema.parse(fixtures.BrowserRead)
    if (mode === 'unknown') call.status = 'unknown'
    if (mode === 'mismatch') toolDetail(call).arguments.order = 'Q007'
    if (mode === 'incomplete') call.browser_steps?.pop()
    if (mode === 'otherGeneration') call.browser_steps!.at(-1)!.generation++
    if (mode === 'wrongProof') call.browser_steps!.at(-1)!.proof = 'a'.repeat(64)
    if (mode === 'noPage')
      call.browser_steps = call.browser_steps!.filter((step) => step.event !== 'response')
    page(<CapabilityActionCard call={call} />)
    expect(screen.queryByText(zh.browserOperation.verified)).toBeNull()
    expect(
      screen.getByText(
        mode === 'unknown' ? zh.browserOperation.unknown : zh.browserOperation.check,
      ),
    ).toBeVisible()
  },
)

it('shows the paired listing only with its own verified result and no web download', () => {
  const call = callSchema.parse(fixtures.LocalListing)
  page(<CapabilityActionCard call={call} />)
  expect(screen.getByText(/在已放行的窗口按/)).toBeVisible()
  expect(screen.getByText('shipments.csv')).toBeVisible()
  expect(screen.getByText(zh.browserOperation.listedOnly)).toBeVisible()
  expect(screen.queryByText(zh.programOriginal.download)).toBeNull()
  expect(screen.queryByText(/核对同站/)).toBeNull()
  const extra = structuredClone(fixtures.LocalListing)
  Object.assign(extra.detail.approval.local.format, { path: '/export' })
  expect(callSchema.safeParse(extra).success).toBe(false)
})

it.each(['ok', 'noRoots', 'device', 'account', 'source', 'version', 'path'])(
  'binds the local handoff to the paired listing %s',
  async (mode) => {
    const call = fixtures.LocalListing
    const terms = call.detail.approval
    const { workspace, workspace_revision, purpose, retention_minutes } =
      fixtures.OriginalReceipt.target
    const target = {
      workspace,
      workspace_revision,
      purpose,
      retention_minutes,
      session_id: call.session_id,
      call_id: call.id,
      device_id: mode === 'device' ? crypto.randomUUID() : terms.paired.device_id,
      account: mode === 'account' ? 'someone else' : call.detail.account_label,
      source: mode === 'source' ? 'Other.exe' : terms.local.source,
      application_version: mode === 'version' ? '9.0' : terms.local.application_version,
      file: call.detail.result.structuredContent.file,
      key: call.detail.arguments.order,
      location: terms.local.location,
      ...(mode === 'path' ? { path: 'C:/secret' } : {}),
    }
    const receipt = {
      ...fixtures.OriginalReceipt,
      target,
      ...(mode === 'noRoots' ? { status: 'needs_directory' } : {}),
    }
    const sent: string[] = []
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      if (init.method === 'GET') return Response.json(receipt)
      sent.push(String(init.body))
      return Response.json({
        ...receipt,
        status: 'requesting',
        approved_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 1800000).toISOString(),
      })
    })
    page(<CapabilityActionCard call={callSchema.parse(call)} />)
    const t = zh.programOriginal
    fireEvent.click(screen.getByText(t.open))
    if (mode === 'noRoots') {
      expect(await screen.findByText(t.needs_directory)).toBeVisible()
      expect(screen.queryByText(t.select)).toBeNull()
      expect(screen.getByText(t.refresh)).toBeVisible()
      expect(sent).toHaveLength(0)
    } else if (mode === 'ok') {
      expect(await screen.findByText(t.localConsent)).toBeVisible()
      expect(screen.getByText(new RegExp(target.device_id))).toBeVisible()
      fireEvent.click(screen.getByText(t.select))
      expect(await screen.findByText(t.requesting)).toBeVisible()
      expect(sent.map((s) => JSON.parse(s))).toEqual([{ action: 'download', basis: receipt.basis }])
    } else {
      expect(await screen.findByText(t.unavailable)).toBeVisible()
      expect(sent).toHaveLength(0)
    }
    expect(screen.queryByText(t.download)).toBeNull()
  },
)

it.each(['wrongKey', 'noProof', 'unexpectedPath'])('hides an unverified local file %s', (mode) => {
  const call = structuredClone(fixtures.LocalListing)
  if (mode === 'wrongKey') call.detail.arguments.order = 'changed'
  if (mode === 'noProof') call.local_progress.events.pop()
  if (mode === 'unexpectedPath')
    Object.assign(call.detail.result.structuredContent.file, { path: 'C:/x' })
  page(<CapabilityActionCard call={callSchema.parse(call)} />)
  expect(screen.getByText(zh.browserOperation.check)).toBeVisible()
  expect(screen.queryByText(zh.browserOperation.listedOnly)).toBeNull()
})

it.each(['resume', 'stop', 'inspect'] as const)(
  'sends only %s for the original versioned Link action',
  async (command) => {
    const call = callSchema.parse(fixtures.LocalRead)
    if (command === 'inspect') call.status = 'unknown'
    page(<CapabilityActionCard call={call} />)
    expect(screen.getByText(/44556677/)).toBeVisible()
    expect(screen.getByText(/Delivery.exe/)).toBeVisible()
    expect(screen.queryByText(zh.browserOperation.where)).toBeNull()
    expect(screen.queryByText(zh.localOperation.verified)).toBeNull()
    if (command === 'inspect')
      expect(screen.queryByRole('button', { name: zh.localOperation.resume })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: zh.localOperation[command] }))
    await waitFor(() =>
      expect(writes[0]?.body).toEqual({ command, generation: 1, control_revision: 1 }),
    )
    expect(writes[0].path).toBe('/api/workbench/capability-calls/' + call.id + '/link')
    expect(writes).toHaveLength(1)
  },
)

it('keeps the original operation and policy after correcting a private description in place', async () => {
  const asset = catalog.assets[0],
    tool = asset.detail.tools[0],
    t = zh.operationLabels
  Object.assign(catalog.operation_evidence, {
    [tool.key]: {
      effect: 'send',
      eligibility: 'active',
      operation_version: '1',
      agent_approved: true,
      direct_approved: false,
      verified_zero_cost: false,
      resource_fields: [{ role: 'recipient', path: ['to'] }],
      attachment_field: null,
      descriptor_digest: 'c'.repeat(64),
      label: { source: 'native', revision: 0, audience: 'personal', wording: null },
    },
  })
  page(<Installation kind="connection" pin={asset} handoff={null} done={vi.fn()} />)
  fireEvent.click(await screen.findByText(/查看操作 · 本账号可见 1 项，可选 1 项/))
  fireEvent.click(screen.getByText(t.edit))
  fireEvent.click(screen.getByText(t.cancel))
  expect(writes).toHaveLength(0)
  fireEvent.click(screen.getByText(t.edit))
  fireEvent.change(screen.getByLabelText(t.title), { target: { value: '发出通知' } })
  fireEvent.change(screen.getByLabelText(t.purpose), { target: { value: '给收件人发送一条通知' } })
  fireEvent.change(screen.getByLabelText(t.category), { target: { value: '联络' } })
  fireEvent.click(screen.getByText(t.save))
  expect(await screen.findByText(/本人已纠正/)).toBeVisible()
  expect(writes).toHaveLength(1)
  expect(writes[0].body).toEqual({
    name: tool.name,
    operation_id: expect.any(String),
    revision: asset.revision,
    descriptor_digest: 'c'.repeat(64),
    label_revision: 0,
    wording: { title: '发出通知', purpose: '给收件人发送一条通知', category: '联络' },
  })
  const box = screen.getByRole('searchbox', { name: zh.connectionOperations.search })
  for (const key of [tool.name, '发出通知', '收件人', '联络']) {
    fireEvent.change(box, { target: { value: key } })
    expect(screen.getByText(/外发 · 可选用/)).toBeVisible()
    expect(screen.getByText('找到 1 项')).toBeVisible()
  }
})

async function openPrivateOperation() {
  const asset = catalog.assets[0]
  const tool = asset.detail.tools[0]
  Object.assign(catalog.operation_evidence, {
    [tool.key]: {
      effect: 'send',
      eligibility: 'active',
      operation_version: '1',
      agent_approved: true,
      direct_approved: false,
      verified_zero_cost: false,
      resource_fields: [{ role: 'recipient', path: ['to'] }],
      attachment_field: null,
      descriptor_digest: 'c'.repeat(64),
      label: { source: 'native', revision: 0, audience: 'personal', wording: null },
    },
  })
  const screenView = page(
    <Installation kind="connection" pin={asset} handoff={null} done={vi.fn()} />,
  )
  fireEvent.click(await screen.findByText(/查看操作 · 本账号可见 1 项，可选 1 项/))
  return { asset, tool, unmount: screenView.unmount }
}

it('keeps a lost wording approval read-only across stale previews and reopening', async () => {
  const t = zh.wordingRequest
  const normal = globalThis.fetch
  let receipt: Record<string, unknown> | undefined
  let reads = 0
  vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
    if (input.endsWith('/operations/wording')) {
      receipt = await (await normal(input, init)).json()
      throw new TypeError('lost response')
    }
    if (input.includes('/operations/wording?') && receipt) {
      reads++
      if (reads === 2) return Response.json({ ...receipt, operation_id: crypto.randomUUID() })
      if (reads > 2) return Response.json(receipt)
    }
    return normal(input, init)
  })
  const first = await openPrivateOperation()
  fireEvent.click(screen.getByText(t.review))
  fireEvent.click(await screen.findByText(t.confirm))
  await screen.findByText(t.uncertain)
  fireEvent.click(screen.getByText(t.check))
  await waitFor(() => expect(reads).toBe(1))
  await waitFor(() => expect(screen.getByText(t.check)).toBeEnabled())
  expect(screen.queryByText(t.confirm)).not.toBeInTheDocument()
  first.unmount()
  await openPrivateOperation()
  fireEvent.click(await screen.findByText(t.check))
  await waitFor(() => expect(reads).toBe(2))
  await waitFor(() => expect(screen.getByText(t.check)).toBeEnabled())
  expect(screen.queryByText(t.queued)).not.toBeInTheDocument()
  fireEvent.click(screen.getByText(t.check))
  expect(await screen.findByText(t.queued)).toBeVisible()
  expect(writes).toHaveLength(1)
})

it('previews just the approved description and charge before sending a single wording request', async () => {
  const { asset, tool } = await openPrivateOperation()
  const t = zh.wordingRequest
  expect(
    vi.mocked(fetch).mock.calls.filter(([path]) => String(path).includes('/operations/wording')),
  ).toHaveLength(0)
  fireEvent.click(screen.getByText(t.review))
  expect(await screen.findByText('Private notice text')).toBeVisible()
  expect(screen.getByText(/2.5 CNY/)).toBeVisible()
  expect(screen.getByText('https://example.test/v1/responses')).toBeVisible()
  fireEvent.click(screen.getByText(t.cancel))
  expect(writes).toHaveLength(0)
  fireEvent.click(screen.getByText(t.review))
  fireEvent.click(await screen.findByText(t.confirm))
  expect(await screen.findByText(t.queued)).toBeVisible()
  expect(screen.getByText(t.not_called)).toBeVisible()
  expect(writes).toHaveLength(1)
  expect(writes[0].body).toEqual({
    name: tool.name,
    revision: asset.revision,
    descriptor_digest: 'c'.repeat(64),
    operation_id: expect.any(String),
    basis: 'b'.repeat(64),
  })
})

it('keeps a refused receipt lookup separate from a refused new discovery', async () => {
  const { id, revision } = catalog.assets[0]
  const path = '/api/workbench/method-skill-center/connections/' + id + '/refresh'
  const original = global.fetch
  let posts = 0
  let gets = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init: RequestInit = {}) => {
      if (input === path) {
        posts++
        if (posts === 2) throw new Error('lost')
      } else if (input.startsWith(path + '/')) gets++
      else return original(input, init)
      return Response.json({ code: 'busy_before_acceptance' }, { status: 429 })
    }),
  )
  page(<Installation kind="connection" pin={{ id, revision }} handoff={null} done={vi.fn()} />)
  const submit = () => screen.findByRole('button', { name: zh.capabilities.refreshTools })
  fireEvent.click(await submit())
  await screen.findByText(zh.connectionRefresh.busy)
  expect(posts).toBe(1)
  fireEvent.click(await submit())
  await screen.findByText(zh.connectionRefresh.lost)
  fireEvent.click(await screen.findByRole('button', { name: zh.connectionRefresh.retrieve }))
  await waitFor(() => expect(gets).toBe(1))
  await waitFor(() =>
    expect(screen.getByRole('button', { name: zh.connectionRefresh.retrieve })).toBeEnabled(),
  )
  expect(posts).toBe(2)
})

it('keeps the whole Skill classification through preview, reads the lost receipt and never re-installs', async () => {
  const normal = globalThis.fetch
  const imported = vi.fn()
  const confirmed = fixtures.SkillImportResult
  let operation = '',
    reads = 0,
    cancelled = 0
  vi.stubGlobal('fetch', async (path: string, init: RequestInit = {}) => {
    if (path.includes('/results/')) {
      reads++
      expect(path.endsWith('/results/' + operation)).toBe(true)
      return Response.json({
        ...confirmed,
        operation_id: operation,
        classification: { ...confirmed.classification, operation },
      })
    }
    const response = await normal(path, init)
    if (init.method === 'DELETE') cancelled++
    if (path.endsWith('/confirm')) {
      operation = JSON.parse(String(init.body)).operation_id
      throw new TypeError('reply lost')
    }
    return response
  })
  const view = () =>
    page(<Installation kind="skill" handoff={null} done={vi.fn()} imported={imported} />)
  const prior = view()
  fireEvent.change(await screen.findByLabelText(zh.capabilities.repositoryUrl), {
    target: { value: 'https://github.com/owner/first' },
  })
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.previewSource }))
  fireEvent.change(await screen.findByLabelText(zh.specialty.addService), {
    target: { value: 'ind_bank' },
  })
  fireEvent.change(screen.getByLabelText(zh.specialty.addTopic), { target: { value: 'spc_loan' } })
  fireEvent.click(screen.getByRole('button', { name: zh.skillImport.confirm }))
  await screen.findByText(zh.skillImport.pending)
  expect(screen.getByText(operation)).toBeVisible()
  expect(writes[1].body.classification).toEqual({
    classification_revision: 3,
    service_industries: ['ind_bank'],
    specialties: ['spc_loan'],
  })
  prior.unmount()
  view()
  fireEvent.click(await screen.findByRole('button', { name: zh.skillImport.check }))
  await waitFor(() =>
    expect(imported).toHaveBeenCalledWith(
      expect.objectContaining({
        operation_id: operation,
        classification: expect.objectContaining({ operation, paths: ['Bank / Loans'] }),
      }),
    ),
  )
  expect(writes).toHaveLength(2)
  expect([reads, cancelled]).toEqual([1, 0])
  expect(JSON.stringify(sessionStorage)).not.toContain(operation)
})

it('keeps a separate draft per candidate and clears all choices when returning to the source', async () => {
  const normal = globalThis.fetch
  vi.stubGlobal('fetch', async (path: string, init: RequestInit = {}) => {
    const response = await normal(path, init)
    if (!path.endsWith('/skill-imports')) return response
    const data = await response.json()
    const [one] = data.candidates
    return Response.json({
      ...data,
      total: 2,
      count: 2,
      candidates: [
        { ...one, description: 'Bank / Loans' },
        { ...one, path: 'other', name: 'another', description: 'Not for Bank / Loans' },
      ],
    })
  })
  page(<Installation kind="skill" handoff={null} done={vi.fn()} />)
  fireEvent.change(await screen.findByLabelText(zh.capabilities.repositoryUrl), {
    target: { value: 'https://github.com/owner/pair' },
  })
  const preview = () =>
    fireEvent.click(screen.getByRole('button', { name: zh.capabilities.previewSource }))
  const select = async (name: RegExp) => fireEvent.click(await screen.findByRole('radio', { name }))
  const selected = () => screen.queryByRole('button', { name: zh.resourceSpecialties.omit })
  preview()
  await select(/notice/)
  const useSuggestion = () =>
    screen.queryByRole('button', { name: zh.resourceSpecialties.useSuggestion })
  expect(await screen.findByText('建议 · 依据用途')).toBeVisible()
  expect(selected()).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: zh.resourceSpecialties.useSuggestion }))
  expect(selected()).toBeVisible()
  expect(useSuggestion()).toBeNull()
  await select(/another/)
  expect(selected()).toBeNull()
  expect(useSuggestion()).toBeNull()
  await select(/notice/)
  expect(selected()).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: zh.skillImport.back }))
  preview()
  await select(/notice/)
  expect(selected()).toBeNull()
  expect(writes.filter((w) => w.path.endsWith('/confirm'))).toEqual([])
})

it('keeps only the preview number after losing its response and clears the content after loss of access', async () => {
  const normal = globalThis.fetch
  let id = '',
    attempts = 0,
    reads = 0
  let original: Response
  vi.stubGlobal('fetch', async (path: string, init: RequestInit = {}) => {
    if (path.endsWith('/skill-imports')) {
      id = JSON.parse(String(init.body)).preview_id
      original = await normal(path, init)
      attempts++
      throw new TypeError('preview lost')
    }
    if (id && path.includes('/skill-imports/' + id + '?')) {
      reads++
      return original
    }
    if (path.endsWith('/confirm')) return Response.json({ code: 'denied' }, { status: 403 })
    return normal(path, init)
  })
  const view = () => page(<Installation kind="skill" handoff={null} done={vi.fn()} />)
  const prior = view()
  fireEvent.change(await screen.findByLabelText(zh.capabilities.repositoryUrl), {
    target: { value: 'https://github.com/owner/restricted' },
  })
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.previewSource }))
  await screen.findByText(zh.skillImport.pendingPreview)
  expect(screen.getByText(id)).toBeVisible()
  prior.unmount()
  view()
  fireEvent.click(await screen.findByRole('button', { name: zh.skillImport.lookupPreview }))
  const confirm = await screen.findByRole('button', { name: zh.skillImport.confirm })
  fireEvent.change(await screen.findByLabelText(zh.specialty.addService), {
    target: { value: 'ind_bank' },
  })
  fireEvent.click(confirm)
  await waitFor(() => expect(screen.queryByRole('radio', { name: /notice/ })).toBeNull())
  expect(screen.queryByText(zh.skillImport.classify)).toBeNull()
  expect([attempts, reads]).toEqual([1, 1])
  expect(JSON.stringify(sessionStorage)).not.toContain(id)
})

it('narrows by source and specialty without losing a hidden operation or adding a sibling entry', async () => {
  const fetcher = globalThis.fetch
  const t = zh.resourceSpecialties
  const account = selection.operation_accounts[0],
    skill = selection.available_skills[0]
  const scopes: unknown[] = []
  const pin = {
    source_id: crypto.randomUUID(),
    version: 2,
    digest: 'sha256:' + 'a'.repeat(64),
    contract_digest: 'sha256:' + 'b'.repeat(64),
    control_revision: 3,
  }
  let error = true
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    if (path.endsWith('/resources/specialties'))
      return Response.json({ classification_revision: 7, industries: [], specialties: [] })
    if (path.endsWith('/resources/search')) {
      const body = JSON.parse(String(init.body))
      scopes.push(body.within)
      if (error) return new Response(null, { status: 503 })
      return Response.json({
        items: [],
        unit_count: 0,
        skill_count: 0,
        total: 0,
        source_count: 0,
        revision: 'b'.repeat(64),
        checked_at: new Date().toISOString(),
      })
    }
    if (path.endsWith('/program-choices')) {
      const body = JSON.parse(String(init.body))
      expect(body.classification).toMatchObject({ revision: 7, choices: [{ unclassified: true }] })
      return Response.json({
        items: [
          {
            pin,
            entries: ['function:tally'],
            entry: 'cli',
            name: '计数',
            purpose: '核对',
            status: 'active',
          },
        ],
        more: false,
      })
    }
    return fetcher(path, init)
  })
  page(<CapabilityPanel sessionId={selection.session_id} />)
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.thisRun }))
  const operation = () => screen.queryByRole('checkbox', { name: /Office mail/ })
  const filter = await screen.findByRole('checkbox', { name: zh.specialty.unclassified })
  expect(operation()).toBeChecked()
  fireEvent.click(filter)
  const retry = await screen.findByRole('button', { name: t.reloadMatches })
  expect(operation()).toBeNull()
  expect(screen.getByText(/本次已选 .*Office mail.*send/)).toBeVisible()
  expect(scopes).toEqual([
    [
      {
        kind: 'mcp',
        asset_id: account.connection_id,
        revision: account.revision,
        entry: account.tools[0].name,
      },
      { kind: 'skill', asset_id: skill.id, revision: skill.revision },
    ],
  ])
  error = false
  fireEvent.click(retry)
  await screen.findByText(/当前列表匹配 0 项/)
  const source = screen.getByRole('combobox', { name: t.scopeSource })
  fireEvent.change(source, { target: { value: account.connection_id } })
  await waitFor(() =>
    expect(scopes.at(-1)).toEqual([
      {
        kind: 'mcp',
        asset_id: account.connection_id,
        revision: account.revision,
        entry: account.tools[0].name,
      },
    ]),
  )
  fireEvent.change(source, { target: { value: 'program' } })
  expect(filter).toBeChecked()
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.programs.title }))
  fireEvent.click(await screen.findByRole('button', { name: /选用 v2 · function:tally/ }))
  expect(screen.queryByRole('button', { name: /选用 v2 · cli/ })).toBeNull()
  fireEvent.change(source, { target: { value: 'all' } })
  fireEvent.click(screen.getByRole('button', { name: zh.specialty.resetClassification }))
  expect(operation()).toBeChecked()
  expect(screen.getByText(/本次已选 .*function:tally/)).toBeVisible()
  expect(writes).toHaveLength(0)
  fireEvent.click(screen.getByRole('button', { name: zh.capabilities.saveSelection }))
  await waitFor(() => expect(writes).toHaveLength(1))
  expect(writes[0].body).toMatchObject({
    tool_proofs: { [account.tools[0].key]: account.tools[0].selection_proof },
    programs: [{ ...pin, scope: 'turn', entry_key: 'function:tally' }],
  })
  expect(writes[0].body).not.toHaveProperty('classification')
})
