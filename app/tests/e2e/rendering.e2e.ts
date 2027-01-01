import { createHash } from 'node:crypto'
import { runActionSchema, runEventSchema, runSnapshotSchema } from '../fixtures/run-contract'
import { inspected } from '../fixtures/program-inspection'
import { readFile } from 'node:fs/promises'
import { expect, type Locator, type Page, test } from '@playwright/test'
import samples from '../fixtures/capabilities-v1.samples.json'

test('runtime health endpoint is dynamic and non-cacheable', async ({ request }) => {
  const response = await request.get('/healthz')

  expect(response.status()).toBe(200)
  expect(response.headers()['cache-control']).toContain('no-store')
  expect(response.headers()['x-deployment-id']).toBe('arch-v2-r2-web-e2e')
  expect(await response.json()).toMatchObject({
    status: 'ok',
    surface: 'web',
    deployment_id: 'arch-v2-r2-web-e2e',
  })
})

test('public route is rendered and indexable', async ({ page }) => {
  const response = await page.goto('/en')

  expect(response?.status()).toBe(200)
  await expect(
    page.getByRole('heading', {
      name: 'A dependable foundation for product web applications',
    }),
  ).toBeVisible()
  await expect(page.locator('[data-route-class="public-content"]')).toBeVisible()
  await expect(page.locator('meta[name="robots"]')).toHaveCount(0)
})

test('anonymous workspace request is redirected by the SSR authorization boundary', async ({
  page,
}) => {
  // Stop at the provider entry: this test covers the real SSR redirect chain,
  // without depending on an external identity provider or its login state.
  await page.route('**/api/auth/web/login?**', (route) =>
    route.fulfill({ contentType: 'text/plain', body: 'SSO authorization started' }),
  )
  await page.goto('/en/dashboard')

  await expect(page).toHaveURL(/\/api\/auth\/web\/login\?return_to=%2Fen%2Fdashboard$/)
  await expect(page.getByText('SSO authorization started')).toBeVisible()
  await expect(page.locator('[data-route-class="login"]')).toHaveCount(0)
})

test('sign-in preserves only the localized center destination', async ({ page }) => {
  await page.route('**/api/auth/web/login?**', (route) =>
    route.fulfill({ contentType: 'text/plain', body: 'SSO authorization started' }),
  )
  for (const language of ['zh-CN', 'en']) {
    const base = `/${language}/workbench`
    await page.goto(base + '/methods?from=knowlab&ref=other&next=https://example.test')
    await expect(page.getByText('SSO authorization started')).toBeVisible()
    expect(new URL(page.url()).searchParams.get('return_to')).toBe(base + '/methods')
  }
  await page.setExtraHTTPHeaders({ 'x-workbench-entry': 'methods' })
  await page.goto('/en/workbench/settings')
  await expect(page.getByText('SSO authorization started')).toBeVisible()
  expect(new URL(page.url()).searchParams.get('return_to')).toBe('/en/dashboard')
})

test('anonymous task and usage return keeps only one verified id for the current locale', async ({
  page,
}) => {
  const id = '2c0584ad-326a-4736-923c-b841abe61275'
  await page.route('**/api/auth/web/login?**', (route) =>
    route.fulfill({ contentType: 'text/plain', body: 'SSO authorization started' }),
  )
  await page.setExtraHTTPHeaders({ 'x-workbench-entry': id })
  for (const [path, expected] of [
    ['/en/workbench/usage/' + id, '/en/workbench/usage/' + id],
    ['/zh-CN/workbench/usage/' + id, '/zh-CN/workbench/usage/' + id],
    ['/en/workbench/usage/unknown', '/en/dashboard'],
    ['/en/workbench/usage/' + id + '?ref=' + id, '/en/dashboard'],
    ['/en/workbench?ref=' + id, '/en/dashboard?ref=' + id],
    ['/zh-CN/workbench?from=knowbase&ref=' + id, '/zh-CN/dashboard?ref=' + id],
    ['/en/workbench?ref=' + id + '&ref=' + id, '/en/dashboard'],
    ['/en/workbench?ref=' + id + '&next=/en/login', '/en/dashboard'],
    ['/en/workbench?from=knowmart&ref=' + id, '/en/dashboard'],
    ['/en/workbench?ref=invalid', '/en/dashboard'],
    ['/en/workbench/settings?ref=' + id, '/en/dashboard'],
  ]) {
    await page.goto(path)
    await expect(page.getByText('SSO authorization started')).toBeVisible()
    expect(new URL(page.url()).searchParams.get('return_to')).toBe(expected)
  }
})

test('an anonymous report link retains only one validated issue through login', async ({
  page,
}) => {
  const id = '2c0584ad-326a-4736-923c-b841abe61275'
  await page.route('**/api/auth/web/login?**', (route) =>
    route.fulfill({ contentType: 'text/plain', body: 'SSO authorization started' }),
  )
  const target = '/zh-CN/dashboard?report=' + id
  await page.goto(target)
  await expect(page.getByText('SSO authorization started')).toBeVisible()
  expect(new URL(page.url()).searchParams.get('return_to')).toBe(target)
  for (const suffix of ['&report=' + id, '&ref=' + id]) {
    await page.goto(target + suffix)
    await expect(page.getByText('SSO authorization started')).toHaveCount(0)
    expect(new URL(page.url()).pathname).toBe('/zh-CN/dashboard')
  }
})

test('workspace route renders only after the paired backend validates its opaque session', async ({
  context,
  page,
}) => {
  await context.addCookies([
    {
      name: 'sunmoonai_knowbench_web_sid',
      value: 'e2e-session',
      domain: '127.0.0.1',
      path: '/',
      httpOnly: true,
      sameSite: 'Lax',
    },
  ])
  const response = await page.goto('/en/dashboard')

  expect(response?.status()).toBe(200)
  expect(response?.headers()['cache-control']).toContain('no-store')
  await expect(page.locator('[data-route-class="authenticated-workspace"]')).toBeVisible()
  const account = 'Signed in as Paired E2E User'
  await expect(
    page.getByText(account).or(page.getByRole('button', { name: account })),
  ).toBeVisible()
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/)
})

test('paired run API streams evidence and accepts the authenticated confirmation', async ({
  context,
  baseURL,
  request,
}) => {
  await context.addCookies([
    {
      name: 'sunmoonai_knowbench_web_sid',
      value: 'e2e-session',
      domain: '127.0.0.1',
      path: '/',
      httpOnly: true,
      sameSite: 'Lax',
    },
  ])
  const api = context.request
  const me = await api.get('/api/auth/web/me')
  const headers = { Origin: baseURL!, 'X-CSRF-Token': (await me.json()).csrf_token }
  const created = await api.post('/api/web/v1/runs', {
    headers,
    data: {
      contract_version: 1,
      idempotency_key: crypto.randomUUID(),
      title: null,
      input: { text: 'Use the authorized evidence' },
    },
  })
  expect(created.ok()).toBe(true)
  const snapshot = runSnapshotSchema.parse(await created.json())
  expect(runSnapshotSchema.safeParse({ ...snapshot, provider_token: 'forbidden' }).success).toBe(
    false,
  )
  const path = `/api/web/v1/runs/${snapshot.run_id}`
  const stream = await api.get(`${path}/events`)
  expect(stream.headers()['content-type']).toContain('text/event-stream')
  const events = (await stream.text())
    .split('\n')
    .filter((line) => line.startsWith('data: '))
    .map((line) => JSON.parse(line.slice(6)))
  expect(events.map((event) => event.type)).toEqual(['delta', 'citation', 'input_required'])
  expect(events[0].data.text.trim()).toBe('A streamed FastAPI response fragment.')
  for (const event of events) {
    expect(runEventSchema.parse(event).run_id).toBe(snapshot.run_id)
  }
  const citation = events[1].data.citation
  expect(citation.title).toBe('FastAPI authorized reference')
  expect((await request.get(citation.source_href, { maxRedirects: 0 })).status()).toBe(401)
  const authorized = await api.get(citation.source_href, { maxRedirects: 0 })
  expect(authorized.status()).toBe(302)
  expect(authorized.headers().location).toContain('/api/web/v1/reference/sources/')
  const completed = await api.post(`${path}/actions`, {
    headers,
    data: runActionSchema.parse({
      contract_version: 1,
      action_id: events[2].data.action.action_id,
      value: 'confirm',
    }),
  })
  expect(completed.ok()).toBe(true)
  expect(runSnapshotSchema.parse(await completed.json())).toMatchObject({
    run_id: snapshot.run_id,
    status: 'succeeded',
    required_action: null,
  })
})

test('unknown route renders a not-found boundary', async ({ page }) => {
  const response = await page.goto('/en/route-that-does-not-exist')

  expect(response?.status()).toBe(404)
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
})

test('sitemap uses the runtime application origin', async ({ request, baseURL }) => {
  const response = await request.get('/sitemap.xml')

  expect(response.status()).toBe(200)
  expect(await response.text()).toContain(`${baseURL}/en`)
})

test('center account details redirect the browser for the selected account revision', async ({
  context,
  page,
}) => {
  await context.addCookies([
    {
      name: 'sunmoonai_knowbench_web_sid',
      value: 'e2e-session',
      domain: '127.0.0.1',
      path: '/',
      httpOnly: true,
      sameSite: 'Lax',
    },
  ])
  const provider = 'https://login.example.test/authorize?state=fixture'
  const asset = {
    id: '11111111-1111-4111-8111-111111111111',
    kind: 'connection',
    name: 'Agent workspace',
    revision: 2,
    status: 'reauth_required',
    created_at: '2026-11-19T12:00:00Z',
    updated_at: '2026-11-20T12:00:00Z',
    detail: {
      service_id: '908834bb-1366-4ce4-ae67-a5c5c838cff6',
      service_revision: 2,
      url: 'https://agent.example.test/rpc',
      account_label: 'Office (external-one)',
      auth: 'oauth',
      oauth: {
        provider_id: 'agent',
        protocol: 'mcp',
        issuer: 'https://login.example.test',
        account_id: 'external-one',
        scopes: ['task.read'],
      },
      tools: [],
      checked_at: '2026-11-19T12:00:00Z',
    },
  }
  await page.route('**/api/workbench/method-skill-center/resources/search', (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: asset.id,
            kind: 'mcp',
            revision: 2,
            name: asset.name,
            account: asset.detail.account_label,
            purpose: '',
            attention: true,
            status: 'reauth_required',
            version: null,
            changed_at: null,
          },
        ],
        source_count: 1,
        unit_count: 0,
        skill_count: 0,
        total: 1,
        revision: 'b'.repeat(64),
        checked_at: asset.updated_at,
      },
    }),
  )
  await page.route('**/api/workbench/method-skill-center/installations/connection?**', (route) =>
    route.fulfill({
      json: {
        asset,
        services: [],
        requirements: [],
        units: {},
        operation_evidence: {},
        authorization: {
          provider_id: 'office',
          scopes: ['read', 'profile'],
          required: ['read'],
          basis_digest: 'b'.repeat(64),
        },
        runtime_enabled: true,
        script_execution_enabled: false,
      },
    }),
  )
  await page.route('**/api/workbench/method-skill-center/authorizations', (route) =>
    route.fulfill({ json: { authorization_url: provider } }),
  )
  await page.route('https://login.example.test/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<title>Test account service</title>' }),
  )
  const handoff = '21111111-1111-4111-8111-111111111111'
  const sid = '22222222-2222-4222-8222-222222222222'
  const need = '33333333-3333-4333-8333-333333333333'
  await page.route('**/api/workbench/method-skill-center/handoffs/' + handoff, (route) =>
    route.fulfill({
      json: {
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
          session_id: sid,
          project_id: null,
          commission_id: null,
          task_id: null,
          request_id: null,
          need_id: need,
        },
      },
    }),
  )
  const returnTo = '/en/workbench/chat/' + sid
  await page.goto('/en/workbench/settings/connections?returnTo=' + encodeURIComponent(returnTo))
  await expect(page).toHaveURL(/\/en\/workbench\/methods\?kind=mcp$/)
  await page.goto('/en/workbench/methods?kind=mcp&returnTo=' + encodeURIComponent(returnTo))
  await expect(page.getByRole('link', { name: 'Return to conversation and recheck' })).toHaveCount(
    0,
  )
  await page.goto('/en/workbench/methods?handoff=' + handoff)
  await expect(
    page.getByRole('link', { name: 'Return to conversation and recheck' }),
  ).toHaveAttribute('href', returnTo + '?maintenance=' + handoff + '#operation-' + need)
  await page.getByRole('button', { name: /Agent workspace/ }).click()
  await expect(page.getByText('Reauthorization required', { exact: true })).toBeVisible()
  await expect(page.getByText(/The provider also requires profile/)).toBeVisible()
  const started = page.waitForRequest('**/api/workbench/method-skill-center/authorizations')
  await page.getByRole('button', { name: 'Reauthorize account' }).click()
  expect((await started).postDataJSON()).toEqual({
    operation_id: expect.any(String),
    basis_digest: 'b'.repeat(64),
    service_id: asset.detail.service_id,
    service_revision: asset.detail.service_revision,
    name: asset.name,
    locale: 'en',
    handoff_id: handoff,
    connection_id: asset.id,
    revision: asset.revision,
  })
  await expect(page).toHaveURL(provider)
})

test('chat approves a named resource scope and revokes the same receipt', async ({
  context,
  page,
  hasTouch,
}) => {
  await context.addCookies([
    {
      name: 'sunmoonai_knowbench_web_sid',
      value: 'e2e-session',
      domain: '127.0.0.1',
      path: '/',
      httpOnly: true,
      sameSite: 'Lax',
    },
  ])
  const me = await (await context.request.get('/api/auth/web/me')).json()
  const call = {
    ...samples.Call,
    owner_actor_id: me.user.actor_id,
    business_decision: {
      ...samples.Call.business_decision,
      options: ['accept', 'decline', 'accept_read_scope'],
    },
    detail: {
      ...samples.Call.detail,
      tool: { ...samples.Call.detail.tool, name: 'read_status' },
      arguments: { id: 'task-7' },
      purpose: 'Check delivery',
      approval: {
        effect: 'read',
        operation: 'status',
        destination: 'https://tools.example.test/mcp',
        resources: [{ resource_kind: 'connector', resource_role: 'task', values: ['task-7'] }],
        arguments_digest: 'b'.repeat(64),
        attachments: [],
        read_until: '2099-01-01T00:00:00Z',
        granted: false,
        revoked: false,
        origin: null,
        verified_zero_cost: false,
      },
    },
  }
  const session = '/api/workbench/sessions/' + call.session_id
  await page.route('**' + session, (route) =>
    route.fulfill({
      json: {
        session: {
          id: call.session_id,
          owner_actor_id: me.user.actor_id,
          kind: 'chat',
          project_id: null,
          title: 'Delivery status',
          environment_id: null,
          project_root: null,
          thread_id: null,
          wheel: 'user',
          active_task_id: null,
          created_at: call.created_at,
          last_active_at: call.updated_at,
        },
        pending_interactions: [],
      },
    }),
  )
  await page.route('**' + session + '/events*', (route) =>
    route.fulfill({ json: { events: [], next_cursor: null } }),
  )
  await page.route('**' + session + '/capability-calls', (route) =>
    route.fulfill({ json: { calls: [call] } }),
  )
  await page.route('**/api/workbench/capability-calls/*/decision', (route) => {
    expect(route.request().postDataJSON()).toEqual({
      decision: 'accept',
      token: call.detail.approval_token,
      subject_digest: call.digest,
      interaction_id: call.interaction_id,
      answer_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      remember_read: true,
    })
    call.status = 'succeeded'
    call.detail.approval.granted = true
    return route.fulfill({ json: call })
  })
  const url = '/api/workbench/read-approvals/' + call.id
  const revision = 'a'.repeat(64)
  let receipt: Record<string, string> | null = null
  await page.route('**' + url, (route) =>
    route.fulfill({
      json: {
        approval_id: call.id,
        session_id: call.session_id,
        task_id: null,
        revision,
        operation: 'status',
        resources: call.detail.approval.resources,
        expires_at: call.detail.approval.read_until,
        state: receipt ? 'withdrawn' : 'approved',
        impact: null,
        receipt,
      },
    }),
  )
  await page.route('**' + url + '/withdrawals', (route) => {
    const body = route.request().postDataJSON()
    expect(body).toEqual({ operation_id: expect.stringMatching(/^[0-9a-f-]{36}$/), revision })
    call.detail.approval.revoked = true
    receipt = { ...body, approval_id: call.id, withdrawn_at: new Date().toISOString() }
    return route.fulfill({ json: receipt })
  })
  await page.goto(`/en/workbench/chat/${call.session_id}`)
  const press = async (name: string | RegExp) => {
    const button = page.getByRole('button', { name })
    if (hasTouch) await button.tap()
    else await button.click()
  }
  await press(/Capabilities for this conversation/)
  await expect(page.getByRole('term').filter({ hasText: /^task$/ })).toBeVisible()
  await expect(page.getByRole('definition').filter({ hasText: /^task-7$/ })).toBeVisible()
  await press('Allow repeat reads')
  await press('Revoke read approval')
  await expect(page.getByText(/Counts are unavailable/)).toBeVisible()
  await press('Confirm revocation')
  await expect(page.getByText('Read approval revoked.')).toBeVisible()
})

test('live isolated script card approves, downloads, resumes and stops the original calls', async ({
  context,
  page,
  hasTouch,
}) => {
  const sid = process.env.SCRIPT_CARD_SESSION
  test.skip(!sid, 'requires a fresh isolated session from script_card.py')
  const press = (target: Locator) => (hasTouch ? target.tap() : target.click())
  test.setTimeout(100_000)
  await context.addCookies([
    {
      name: 'sunmoonai_knowbench_web_sid',
      value: 'e2e-session',
      domain: '127.0.0.1',
      path: '/',
      httpOnly: true,
      sameSite: 'Lax',
    },
  ])
  await page.goto(`/en/workbench/chat/${sid}`)
  const open = () => press(page.getByRole('button', { name: /Capabilities for this conversation/ }))
  await open()
  const cards = page.locator('section').filter({ has: page.locator(':scope > h4') })
  const finish = cards.filter({ hasText: '"finish"' })
  const stop = cards.filter({ hasText: '"stop"' })
  await press(finish.getByRole('button', { name: 'Allow once' }))
  const artifact = finish.getByRole('link', { name: 'Download answer.txt' })
  await expect(artifact).toBeVisible({ timeout: 40_000 })
  const download = page.waitForEvent('download')
  await press(artifact)
  expect(await readFile((await (await download).path())!, 'utf8')).toBe('42')
  await press(stop.getByRole('button', { name: 'Allow once' }))
  await expect(stop.getByRole('button', { name: 'Stop script' })).toBeVisible({ timeout: 30_000 })
  await page.reload()
  await open()
  await press(stop.getByRole('button', { name: 'Stop script' }))
  await expect(stop.getByRole('heading')).toContainText('Provider reported failure', {
    timeout: 20_000,
  })
  await expect(finish.getByRole('link', { name: 'Download answer.txt' })).toBeVisible()
})

test('the resource page leaves method selection and declaration checks to the expert workspace', async ({
  context,
  page,
}) => {
  await context.addCookies([
    {
      name: 'sunmoonai_knowbench_web_sid',
      value: 'e2e-session',
      domain: '127.0.0.1',
      path: '/',
      httpOnly: true,
      sameSite: 'Lax',
    },
  ])
  const id = '088208b5-a2b2-4f7b-a2b8-b5abdedff75d'
  const requested: string[] = []
  page.on('request', (req) => {
    if (req.url().includes('/api/workbench/')) requested.push(new URL(req.url()).pathname)
  })
  await page.route('**/api/workbench/method-skill-center/resources/search', (route) =>
    route.fulfill({
      json: {
        items: [],
        source_count: 0,
        unit_count: 0,
        skill_count: 0,
        total: 0,
        revision: 'b'.repeat(64),
        checked_at: '2026-12-16T04:00:00Z',
      },
    }),
  )
  await page.goto('/en/workbench/settings/method-skill-center')
  await expect(page).toHaveURL(/\/en\/workbench\/methods$/)
  await expect(page.getByRole('button', { name: 'Resources', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(page.getByRole('button', { name: 'New program' })).toBeVisible()
  await expect(page.getByLabel('What question are you working on?')).toHaveCount(0)
  expect(
    requested.some((p) => p.endsWith('/method-skill-center') || p.includes('/planning/methods')),
  ).toBe(false)
  const queries: unknown[] = []
  await page.route('**/api/workbench/planning/methods?**', (route) => {
    expect(route.request().method()).toBe('POST')
    queries.push(route.request().postDataJSON())
    return route.fulfill({
      json: {
        items: [
          {
            method_id: id,
            latest_version: 2,
            digest: 'sha256:' + 'c'.repeat(64),
            method_kind: 'expert',
            title: 'Acquired reviewer',
            summary: 'Review a monthly report',
          },
        ],
        next: null,
      },
    })
  })
  await page.route('**/api/workbench/planning/methods/browse', (route) =>
    route.fulfill({ json: { items: [], next: null, total: 0, categories: [] } }),
  )
  await page.goto('/en/workbench/expert')
  const question = 'Check the November report'
  await page.getByLabel('What question are you working on?').fill(question)
  await page.getByRole('button', { name: 'Find available experts' }).click()
  await expect.poll(() => queries.at(-1)).toEqual({ stage: 'expert', question })
  await page.getByRole('button', { name: 'Show tools and experts for composition' }).click()
  await expect.poll(() => queries.at(-1)).toEqual({ stage: 'composition', question })
  await expect(page.getByRole('heading', { name: 'Acquired reviewer · v2' })).toBeVisible()
  await page.route('**/planning/methods/declaration', (route) => {
    const ref = route.request().postDataJSON()
    expect(ref).toEqual({ method_id: id, version: 2, digest: 'sha256:' + 'c'.repeat(64) })
    return route.fulfill({
      json: {
        reference: ref,
        promise_outputs: { review: ['differences'] },
        declaration: {
          title: 'Reviewer',
          purpose: 'Audit reports',
          applies_when: ['Monthly filing'],
          excludes: ['Forecasts'],
          promises: { review: 'Checked figures' },
          conditions: { review: { when: 'Both ledgers supplied', input_slots: ['ledger'] } },
        },
      },
    })
  })
  await page
    .getByRole('article')
    .filter({ has: page.getByRole('heading', { name: 'Acquired reviewer · v2' }) })
    .getByText('View version declaration', { exact: true })
    .click()
  await expect(page.getByText('Forecasts', { exact: true })).toBeVisible()
  await expect(page.getByText(/Both ledgers supplied/)).toBeVisible()
  await expect(page.getByText(/Output fields · differences/)).toBeVisible()
  await page.getByRole('button', { name: 'Browse all available versions' }).click()
  await expect(page.getByLabel('What question are you working on?')).toHaveValue('')
  const categoriesSeen: (string | null)[] = []
  await page.route('**/api/workbench/planning/methods/browse', (route) => {
    categoriesSeen.push(route.request().postDataJSON().category)
    return route.fulfill({
      json: {
        items: [],
        next: null,
        total: 0,
        categories: [
          {
            code: 'financial.reconciliation',
            group: 'financial',
            group_name: '财务核验',
            name: '报表勾稽',
            count: 0,
          },
        ],
      },
    })
  })
  await page.getByRole('combobox', { name: 'Method type', exact: true }).selectOption('tool')
  await page.getByRole('combobox', { name: 'Category', exact: true }).selectOption('financial')
  await page
    .getByRole('combobox', { name: 'Subcategory', exact: true })
    .selectOption('financial.reconciliation')
  await expect.poll(() => categoriesSeen.at(-1)).toBe('financial.reconciliation')
  await expect(page.getByText('0 methods', { exact: true })).toBeVisible()
})

test('author registers a standalone script and publishes a second text revision', async ({
  context,
  page,
  hasTouch,
}) => {
  await context.addCookies([
    {
      name: 'sunmoonai_knowbench_web_sid',
      value: 'e2e-session',
      domain: '127.0.0.1',
      path: '/',
      httpOnly: true,
      secure: false,
      sameSite: 'Lax',
    },
  ])
  const records: {
    source_id: string
    version: number
    name: string
    kind: string
    content: string
    digest: string
    program_contract: {
      purpose: string
      input_schema: Record<string, unknown>
      output_schema: Record<string, unknown>
      entrypoint: { kind: 'script_file'; path: string }
      environment: { runtime: 'python'; version: string; dependencies: string[] }
    }
  }[] = []
  await page.route('**/api/workbench/method-skill-center/resources/search', (route) => {
    const latest = records.at(-1)
    return route.fulfill({
      json: {
        items: latest
          ? [
              {
                id: latest.source_id,
                name: latest.name,
                revision: latest.version,
                version: String(latest.version),
                kind: 'program',
                status: 'active',
                account: null,
                attention: false,
                changed_at: null,
                purpose: latest.program_contract.purpose,
              },
            ]
          : [],
        source_count: latest ? 1 : 0,
        unit_count: latest ? 1 : 0,
        skill_count: 0,
        total: latest ? 1 : 0,
        revision: 'b'.repeat(64),
        checked_at: '2026-12-16T04:00:00Z',
      },
    })
  })
  const checked: number[] = []
  await page.route('**/api/workbench/method-skill-center/program-inspections', async (route) => {
    const { revision, content, candidate_id, filename } = route.request().postDataJSON()
    return route.fulfill({
      json: {
        ...inspected,
        candidate_id,
        revision,
        digest: 'sha256:' + createHash('sha256').update(content).digest('hex'),
        name: filename,
        entrypoint: filename ?? 'main.py',
      },
    })
  })
  const work = new Map<string, import('@/lib/program-editor/drafts').ProgramDraft>()
  await page.route('**/api/workbench/method-skill-center/program-drafts**', async (route) => {
    const req = route.request()
    const parts = new URL(req.url()).pathname.split('/')
    if (req.method() === 'GET') return route.fulfill({ json: { items: [], more: false } })
    const data = req.postDataJSON()
    if (req.method() === 'PUT') {
      const draft_id = parts.at(-1)!
      const row = {
        draft_id,
        revision: data.revision + 1,
        stamp: 'b'.repeat(64),
        updated_at: '2026-12-20T08:00:00Z',
        origin: data.origin,
        latest: data.origin && { ...data.origin, removed: false },
        compared: data.compared,
        fields: data.fields,
        operation_id: null,
        saved: null,
      }
      work.set(draft_id, row)
      return route.fulfill({ json: row })
    }
    const before = work.get(parts.at(-2)!)!
    expect(data.action).toBe('register')
    expect(data.revision).toBe(before.revision)
    expect(data.stamp).toBe(before.stamp)
    const { name, content, purpose, input_schema, output_schema, entrypoint_path, python_version } =
      before.fields!
    const version = (before.origin?.version ?? 0) + 1
    const saved = {
      source_id: before.origin?.source_id ?? before.draft_id,
      version,
      name,
      kind: 'script',
      digest: 'sha256:' + String(version).repeat(64),
      program_contract: {
        purpose,
        input_schema: JSON.parse(input_schema),
        output_schema: JSON.parse(output_schema),
        entrypoint: { kind: 'script_file' as const, path: entrypoint_path },
        environment: { runtime: 'python' as const, version: python_version, dependencies: [] },
      },
    }
    records.push({ ...saved, content })
    return route.fulfill({
      json: { ...before, fields: null, latest: null, operation_id: data.operation_id, saved },
    })
  })
  await page.route('**/api/workbench/method-skill-center/sources**', async (route) => {
    const url = new URL(route.request().url())
    if (url.searchParams.has('revision'))
      return route.fulfill({
        json: records
          .slice()
          .reverse()
          .map(({ source_id, version, name, kind, digest, program_contract }) => ({
            state: 'active',
            unread: false,
            recommended: false,
            recommendation_basis: 'a'.repeat(64),
            access: 'owner',
            units: {},
            source_id,
            version,
            name,
            kind,
            digest,
            program_contract,
          })),
      })
    const parts = url.pathname.split('/')
    const checking = parts.at(-1) === 'environment-request'
    if (checking) parts.pop()
    const version = Number(parts.pop()),
      source_id = parts.pop()!
    expect(route.request().method()).toBe('GET')
    const row = records.find(
      (row) =>
        row.source_id === source_id &&
        row.version === version &&
        row.digest === url.searchParams.get('digest'),
    )
    if (checking && row) {
      checked.push(row.version)
      return route.fulfill({ json: { choice: null, supported: true, request: null } })
    }
    return route.fulfill({ status: row ? 200 : 404, json: row ?? {} })
  })
  await page.goto('/en/workbench/methods')
  await page.getByRole('button', { name: 'New program' }).click()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  )
  const activate = async (locator: ReturnType<typeof page.getByLabel>) => {
    if (hasTouch) await locator.tap()
    else await locator.click()
  }
  await page.getByLabel('Load from file').setInputFiles({
    name: 'reconcile.py',
    mimeType: 'text/plain',
    buffer: Buffer.from('print(1)\n'),
  })
  await expect(page.getByRole('textbox', { name: 'Content', exact: true })).toHaveValue(
    'print(1)\n',
  )
  await page
    .getByRole('textbox', { name: 'Purpose', exact: true })
    .fill('Calculate the difference between two dates.')
  await activate(page.getByText('Advanced · Entry, dependencies and interface', { exact: true }))
  const entry = page.getByRole('textbox', { name: 'Entry file', exact: true })
  await expect(entry).toHaveValue('reconcile.py')
  await entry.fill('../other.py')
  await expect(page.getByRole('button', { name: 'Save private version v1' })).toBeDisabled()
  await entry.fill('reconcile.py')
  await expect(page.getByRole('button', { name: 'Save private version v1' })).toBeEnabled()
  await activate(page.getByRole('button', { name: 'Save private version v1' }))
  await activate(page.getByRole('button', { name: /reconcile.py.*v1/ }))
  await expect.poll(() => checked.includes(1)).toBe(true)
  await activate(page.getByRole('button', { name: 'View source' }))
  await activate(page.getByRole('button', { name: 'Create new version' }))
  await page.getByRole('textbox', { name: 'Content', exact: true }).fill('print(2)')
  await page
    .getByRole('textbox', { name: 'Purpose', exact: true })
    .fill('Calculate the business-day difference between two dates.')
  await activate(page.getByRole('button', { name: 'Save private version v2' }))
  await expect(page.getByRole('button', { name: /reconcile.py.*v2/ })).toBeVisible()
  expect(records.map((r) => [r.version, r.content])).toEqual([
    [1, 'print(1)\n'],
    [2, 'print(2)'],
  ])
  expect(records[0].source_id).toBe(records[1].source_id)
  expect(records.map((r) => r.program_contract.purpose)).toEqual([
    'Calculate the difference between two dates.',
    'Calculate the business-day difference between two dates.',
  ])
  expect(records.map((r) => r.program_contract.entrypoint.path)).toEqual([
    'reconcile.py',
    'reconcile.py',
  ])
  expect(records.every((r) => r.program_contract.input_schema.type === 'object')).toBe(true)
  expect(records[0].program_contract.input_schema.properties).toEqual({})
  expect(records[0].program_contract.output_schema.properties).toEqual({})
})

test('previews a private MCP wording charge before a single explicit request', async ({
  page,
  hasTouch,
}) => {
  await privateWording(page, hasTouch, false)
})

test('checks only the original private MCP wording request after a lost response', async ({
  page,
  hasTouch,
}) => {
  await privateWording(page, hasTouch, true)
})

async function privateWording(page: Page, hasTouch: boolean, lost: boolean) {
  await page.context().addCookies([
    {
      name: 'sunmoonai_knowbench_web_sid',
      value: 'e2e-session',
      domain: '127.0.0.1',
      path: '/',
      httpOnly: true,
      secure: false,
      sameSite: 'Lax',
    },
  ])
  const assetId = '11111111-1111-4111-8111-111111111111'
  const toolKey = 'c_11111111111141118111111111111111_27ce1d1bf4270020'
  const descriptor = 'a'.repeat(64)
  const asset = {
    id: assetId,
    kind: 'connection',
    name: 'Personal model connection',
    revision: 2,
    status: 'active',
    created_at: '2026-12-19T10:00:00Z',
    updated_at: '2026-12-20T10:00:00Z',
    detail: {
      service_id: 'a470cd7f-288f-4b56-bea0-14c1e955fabc',
      service_revision: 1,
      url: 'https://tools.example.test/mcp',
      account_label: 'owner@example.test',
      auth: 'bearer',
      bearer_verified: true,
      tools: [
        {
          name: 'lookup_notice',
          description: 'Original private operation description',
          inputSchema: { type: 'object', properties: {}, additionalProperties: false },
          outputSchema: null,
          key: toolKey,
        },
      ],
      checked_at: '2026-12-20T10:00:00Z',
    },
  }
  const requests: Record<string, unknown>[] = []
  await page.route('**/api/workbench/method-skill-center/resources/search', (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: assetId,
            kind: 'mcp',
            revision: 2,
            name: asset.name,
            account: asset.detail.account_label,
            purpose: 'One private test operation',
            attention: false,
            status: 'active',
            version: null,
            changed_at: asset.updated_at,
          },
        ],
        source_count: 1,
        unit_count: 1,
        skill_count: 0,
        total: 1,
        revision: 'b'.repeat(64),
        checked_at: asset.updated_at,
      },
    }),
  )
  await page.route('**/api/workbench/method-skill-center/installations/connection?**', (route) =>
    route.fulfill({
      json: {
        asset,
        services: [],
        requirements: [],
        units: {},
        operation_evidence: {
          [toolKey]: {
            effect: 'read',
            eligibility: 'active',
            operation_version: '1',
            agent_approved: true,
            direct_approved: false,
            verified_zero_cost: false,
            resource_fields: [],
            attachment_field: null,
            descriptor_digest: descriptor,
            label: { source: 'native', revision: 0, audience: 'personal', wording: null },
          },
        },
        authorization: null,
        runtime_enabled: true,
        script_execution_enabled: false,
      },
    }),
  )
  let lookups = 0
  await page.route(
    `**/api/workbench/method-skill-center/connections/${assetId}/operations/wording**`,
    (route) => {
      const reading = route.request().method() === 'GET'
      if (reading && (!requests.length || ++lookups === 1))
        return route.fulfill({
          json: {
            basis: 'b'.repeat(64),
            description: 'Original private operation description',
            role: 'executor',
            version: '1',
            provider: 'isolated-provider',
            model: 'isolated-model',
            connection: 'owner test account',
            destination: 'https://model.example.test/v1/responses',
            maximum: '0.20',
            currency: 'CNY',
            price_as_of: '2026-12-20T10:00:00Z',
            payer: 'personal_external',
          },
        })
      if (!reading) {
        requests.push(route.request().postDataJSON())
        if (lost) return route.abort('failed')
      }
      return route.fulfill({
        json: {
          revision: 2,
          operation_id: requests[0].operation_id,
          task_id: '22222222-2222-4222-8222-222222222222',
          attempt_id: null,
          state: 'queued',
          meter: 'not_called',
          estimated: null,
          currency: 'CNY',
          maximum: '0.20',
          provider: 'isolated-provider',
          model: 'isolated-model',
          tokens: null,
          request_time: '2026-12-20T10:01:00Z',
        },
      })
    },
  )
  await page.goto('/en/workbench/methods?kind=mcp')
  const open = async (name: string | RegExp) => {
    const button = page.getByRole('button', { name })
    if (hasTouch) await button.tap()
    else await button.click()
  }
  await open(/Personal model connection/)
  const operations = page.getByText(/View operations · 1 visible to this account, 1 selectable/)
  if (hasTouch) await operations.tap()
  else await operations.click()
  await open('Ask AI to organize')
  await expect(page.getByText('0.20 CNY', { exact: false })).toBeVisible()
  await expect(page.getByText('https://model.example.test/v1/responses')).toBeVisible()
  await open('Cancel review')
  expect(requests).toHaveLength(0)
  await open('Ask AI to organize')
  await open('Send and organize once')
  if (lost) {
    const pending = page.getByRole('alert').filter({ hasText: 'No confirmed response' })
    await expect(pending).toBeVisible()
    await page.reload()
    await open(/Personal model connection/)
    if (hasTouch) await operations.tap()
    else await operations.click()
    await open('Check request and cost')
    await expect(pending).toBeVisible()
    await expect(page.getByText('Send and organize once')).toHaveCount(0)
    await open('Check request and cost')
    await expect(page.getByText(String(requests[0].operation_id))).toBeVisible()
  }
  await expect(page.getByRole('status').filter({ hasText: 'Request queued.' })).toBeVisible()
  expect(requests).toHaveLength(1)
  expect(requests[0]).toEqual({
    name: 'lookup_notice',
    revision: 2,
    descriptor_digest: descriptor,
    operation_id: expect.any(String),
    basis: 'b'.repeat(64),
  })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  )
}
