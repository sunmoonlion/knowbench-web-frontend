import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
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
