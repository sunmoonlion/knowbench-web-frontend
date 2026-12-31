import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, expect, it, vi } from 'vitest'

import { UsageOrigin } from '@/features/usage'
import { WorkbenchProvider } from '@/lib/workbench/context'
import messages from '@/messages/zh-CN.json'

const session = crypto.randomUUID()
const project = crypto.randomUUID()
const reference = crypto.randomUUID()
function view(number: string) {
  return (
    <NextIntlClientProvider locale="zh-CN" messages={messages} timeZone="Asia/Shanghai">
      <QueryClientProvider client={new QueryClient()}>
        <WorkbenchProvider
          locale="zh-CN"
          csrfToken="csrf"
          user={{ actorId: 'owner', name: 'tester', email: null }}
        >
          <UsageOrigin reference={number} />
        </WorkbenchProvider>
      </QueryClientProvider>
    </NextIntlClientProvider>
  )
}
afterEach(() => vi.unstubAllGlobals())
it('保留原账项币种和已归档会话，缺回合时不猜执行结果', async () => {
  const get = vi.fn(async (path: string) =>
    Response.json(
      path.endsWith('/cross-app/links')
        ? {
            app: 'knowbench',
            targets: { knowservice: { web_base_url: 'https://accounts.example.test' } },
          }
        : {
            receipt: {
              reference,
              currency: 'USD',
              kind: 'conversation',
              occurred: '2026-12-15T06:30:00Z',
            },
            session_id: session,
            project_id: project,
            kind: 'work',
            archived: true,
            task_id: null,
            attempt_id: null,
            step: null,
            execution: null,
          },
    ),
  )
  vi.stubGlobal('fetch', get)
  const ui = render(view(reference))
  await screen.findByText(messages.usageOrigin.pending)
  expect(screen.getByText(messages.usageOrigin.archived)).toBeVisible()
  const account = await screen.findByRole('link', { name: /查原账项/ })
  const url = new URL(account.getAttribute('href')!)
  expect(url.origin).toEqual('https://accounts.example.test')
  expect(url.searchParams.get('currency')).toEqual('USD')
  expect(url.searchParams.get('usage_ref')).toEqual(reference)
  expect(screen.getByRole('link', { name: messages.usageOrigin.open })).toHaveAttribute(
    'href',
    '/zh-CN/workbench/projects/' + project + '/c/' + session,
  )
  ui.rerender(view(crypto.randomUUID()))
  await screen.findByText(messages.usageOrigin.missing)
  expect(screen.queryByText(session)).toBeNull()
  expect(get).toHaveBeenCalledTimes(3)
})
it('拒绝非法编号，不请求会话或跨应用信息', () => {
  const fetcher = vi.fn()
  vi.stubGlobal('fetch', fetcher)
  render(view('../other'))
  expect(screen.getByText(messages.usageOrigin.missing)).toBeVisible()
  expect(fetcher).not.toHaveBeenCalled()
})

it('只保留同一凭据的核对时间，拒绝后再次断网也不能重现旧内容', async () => {
  let outcome = 200
  const get = vi.fn(async (path: string) => {
    if (path.endsWith('/cross-app/links')) return Response.json({ app: 'knowbench', targets: {} })
    return outcome === 200
      ? Response.json({
          receipt: {
            reference,
            currency: 'CNY',
            kind: 'conversation',
            occurred: '2026-12-15T06:30:00Z',
          },
          session_id: session,
          project_id: project,
          kind: 'work',
          archived: false,
          task_id: null,
          attempt_id: null,
          step: null,
          execution: null,
        })
      : Response.json({}, { status: outcome })
  })
  vi.stubGlobal('fetch', get)
  render(view(reference))
  await screen.findByText(session)
  const button = screen.getByRole('button', { name: messages.usageOrigin.refresh })
  outcome = 503
  fireEvent.click(button)
  expect(await screen.findByText(/上次已核对计量凭据/)).toHaveTextContent(reference)
  expect(screen.queryByText(session)).toBeNull()
  expect(screen.queryByRole('link', { name: messages.usageOrigin.open })).toBeNull()
  outcome = 403
  fireEvent.click(button)
  await screen.findByText(messages.usageOrigin.missing)
  outcome = 503
  fireEvent.click(button)
  await waitFor(() => expect(button).toBeEnabled())
  expect(screen.queryByText(/上次已核对计量凭据/)).toBeNull()
  expect(get.mock.calls.filter(([url]) => url.endsWith('/' + reference))).toHaveLength(4)
})

it.each(['draft', 'version'])('账户按凭据只定位本人原试跑，点开后才查固定版本 %s', async (kind) => {
  const trial = crypto.randomUUID()
  const digest = 'sha256:' + 'a'.repeat(64)
  const target =
    kind === 'draft'
      ? { draft_id: crypto.randomUUID(), revision: 3, stamp: 'b'.repeat(64), digest }
      : { source_id: crypto.randomUUID(), version: 1, digest }
  const response = {
    kind: 'program-trial',
    trial_id: trial,
    target,
    receipt: { reference, currency: 'CNY', kind: 'script', occurred: '2026-12-30T00:00:00Z' },
  }
  const calls: string[] = []
  const get = vi.fn(async (path: string, options?: RequestInit) => {
    expect(options?.method ?? 'GET').toBe('GET')
    if (path.endsWith('/usage/' + reference)) return Response.json(response)
    if (path.includes('/program-trials?')) calls.push(path)
    return Response.json({}, { status: 404 })
  })
  vi.stubGlobal('fetch', get)
  render(view(reference))
  const btn = await screen.findByRole('button', { name: messages.usageOrigin.openTrial })
  expect(screen.queryByRole('link', { name: messages.usageOrigin.open })).toBeNull()
  expect(calls).toHaveLength(0)
  fireEvent.click(btn)
  await waitFor(() => expect(calls).toHaveLength(1))
  const query = new URL(calls[0], 'https://test.invalid').searchParams
  expect(Object.fromEntries(query)).toEqual({
    ...target,
    trial_id: trial,
    ...(kind === 'draft' ? { revision: '3' } : { version: '1' }),
  })
  expect(screen.getByText(new RegExp(trial))).toBeVisible()
})

it('从本人用量沿整理请求回原库，不显示内部会话和原文', async () => {
  const operation = crypto.randomUUID()
  const fetcher = vi.fn(async (path: string, options?: RequestInit) => {
    expect(options?.method ?? 'GET').toBe('GET')
    if (path.endsWith('/cross-app/links'))
      return Response.json({
        app: 'knowbench',
        targets: { knowbase: { web_base_url: 'https://base.example.test' } },
      })
    expect(path).toMatch('/usage/' + reference)
    return Response.json({
      kind: 'library-organize',
      operation,
      receipt: {
        reference,
        currency: 'CNY',
        kind: 'instruction',
        occurred: '2026-12-31T12:34:56Z',
      },
    })
  })
  vi.stubGlobal('fetch', fetcher)
  render(view(reference))
  const link = await screen.findByRole('link', { name: '返回原整理请求' })
  const url = new URL(link.getAttribute('href')!)
  expect(url.origin + url.pathname).toBe('https://base.example.test/zh-CN/library')
  expect(url.searchParams.get('organization_work')).toBe(operation)
  expect(url.searchParams.has('session')).toBe(false)
  expect(url.searchParams.has('material')).toBe(false)
  expect(fetcher).toHaveBeenCalledTimes(2)
})
