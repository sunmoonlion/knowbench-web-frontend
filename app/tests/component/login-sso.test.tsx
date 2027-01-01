import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import DashboardPage from '@/app/[locale]/(dashboard)/dashboard/page'
import LoginPage from '@/app/[locale]/(auth)/login/page'
import { getBrowserSession, requireBrowserSession } from '@/lib/server/auth-session'
import { redirect } from 'next/navigation'

vi.mock('@/components/auth/switch-account', () => ({
  SwitchAccount: () => <button>switch-account</button>,
}))
vi.mock('@/lib/server/auth-session', () => ({
  getBrowserSession: vi.fn(),
  requireBrowserSession: vi.fn(),
}))
vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string) => key }))
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('notFound')
  },
  redirect: vi.fn((url: string) => {
    throw new Error(`redirect:${url}`)
  }),
}))

function login(query: Record<string, string> = {}, locale = 'zh-CN') {
  return LoginPage({ params: Promise.resolve({ locale }), searchParams: Promise.resolve(query) })
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getBrowserSession).mockResolvedValue(null)
})

describe('automatic web SSO entry', () => {
  it.each(['zh-CN', 'en'])(
    'starts authentication without rendering a local form (%s)',
    async (locale) => {
      const target = `/${locale}/applications/new?from=knowbench&ref=expert`
      await expect(login({ next: target }, locale)).rejects.toThrow(
        `redirect:/api/auth/web/login?return_to=${encodeURIComponent(target)}`,
      )
    },
  )

  it('uses the dashboard when no destination was provided', async () => {
    await expect(login()).rejects.toThrow(
      'redirect:/api/auth/web/login?return_to=%2Fzh-CN%2Fdashboard',
    )
  })

  it.each(['https://other.test/path', '//other.test/path', '/zh-CN/login', '/en/dashboard'])(
    'rejects unsafe or recursive destinations: %s',
    async (next) => {
      await expect(login({ next })).rejects.toThrow(
        'redirect:/api/auth/web/login?return_to=%2Fzh-CN%2Fdashboard',
      )
    },
  )

  it('returns an existing local session directly to the requested page', async () => {
    vi.mocked(getBrowserSession).mockResolvedValue(
      {} as NonNullable<Awaited<ReturnType<typeof getBrowserSession>>>,
    )
    await expect(login({ next: '/zh-CN/applications/new' })).rejects.toThrow(
      'redirect:/zh-CN/applications/new',
    )
    expect(redirect).toHaveBeenCalledTimes(1)
  })

  it('shows callback errors and a manual retry instead of automatically looping', async () => {
    render(await login({ error: 'auth_failed', reason: 'provider_unavailable' }))
    expect(redirect).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('errorIdentityUnavailable')
    expect(screen.getByRole('link', { name: 'login' })).toHaveAttribute(
      'href',
      '/api/auth/web/login?return_to=%2Fzh-CN%2Fdashboard',
    )
  })

  it.each(['1', 'true'])('preserves the registration confirmation (%s)', async (registered) => {
    render(await login({ registered }))
    expect(redirect).not.toHaveBeenCalled()
    expect(screen.getByRole('status')).toHaveTextContent('signupSuccessHint')
  })

  it('does not retry authentication when the session backend is unavailable', async () => {
    vi.mocked(getBrowserSession).mockRejectedValue(new Error('backend_unavailable'))
    await expect(login()).rejects.toThrow('backend_unavailable')
    expect(redirect).not.toHaveBeenCalled()
  })
})

it.each([
  ['organization_not_allowed', 'errorAccountOrganization'],
  ['oidc_transaction_invalid', 'errorLoginTransaction'],
  ['token_invalid', 'errorIdentityRejected'],
  ['login_required', 'errorLoginRequired'],
  ['authorization_denied', 'errorOAuthGeneric'],
  ['unexpected', 'errorAuthFailed'],
])('shows the actual callback failure (%s)', async (reason, expected) => {
  render(await login({ error: 'auth_failed', reason }))
  expect(screen.getByRole('alert')).toHaveTextContent(expected)
  expect(redirect).not.toHaveBeenCalled()
})

describe('personal knowledge handoff', () => {
  const reading = '38dd4f3b-8320-40c3-a0bb-33b529a33e0a'
  const from = 'knowbase'
  function open(query: Record<string, string | string[] | undefined>) {
    return DashboardPage({
      params: Promise.resolve({ locale: 'zh-CN' }),
      searchParams: Promise.resolve(query),
    })
  }
  it('preserves a single task for an owner check after sign-in', async () => {
    const suffix = '?ref=' + reading
    await expect(open({ ref: reading })).rejects.toThrow('redirect:/zh-CN/workbench' + suffix)
    expect(requireBrowserSession).toHaveBeenCalledWith('zh-CN', '/zh-CN/dashboard' + suffix)
  })
  const pin = reading + '.' + crypto.randomUUID() + '.2'
  it.each([pin, pin + '.' + crypto.randomUUID()])(
    'checks the signed version after login %s',
    async (material_use) => {
      const suffix = '?material_use=' + material_use + '&from=knowbase'
      await expect(open({ from, material_use })).rejects.toThrow(
        'redirect:/zh-CN/workbench' + suffix,
      )
      expect(requireBrowserSession).toHaveBeenCalledWith('zh-CN', '/zh-CN/dashboard' + suffix)
      await expect(login({ next: '/zh-CN/dashboard' + suffix })).rejects.toThrow(
        'redirect:/api/auth/web/login?return_to=' + encodeURIComponent('/zh-CN/dashboard' + suffix),
      )
    },
  )
  it('keeps the locator across login without carrying text or a return URL', async () => {
    const suffix = '?reading=' + reading + '&from=knowbase'
    await expect(open({ from, reading })).rejects.toThrow('redirect:/zh-CN/workbench' + suffix)
    expect(requireBrowserSession).toHaveBeenCalledWith('zh-CN', '/zh-CN/dashboard' + suffix)
    await expect(login({ next: '/zh-CN/dashboard' + suffix })).rejects.toThrow(
      'redirect:/api/auth/web/login?return_to=' + encodeURIComponent('/zh-CN/dashboard' + suffix),
    )
  })
  it.each([
    { material_use: pin, from: 'knowmart' },
    { material_use: [pin, pin], from },
    { material_use: pin, from, ref: reading },
    { material_use: pin.slice(0, -1) + '0', from },
    { material_use: pin + '.extra', from },
    { reading, from: 'knowmart' },
    { reading: 'invalid', from },
    { reading: [reading, reading], from },
    { from, reading, report: reading },
    { reading, from, next: '/en' },
    { ref: [reading, reading] },
    { ref: 'invalid' },
    { ref: reading, next: '/en' },
    { ref: reading, report: reading },
  ])('rejects conflicting intent %#', async (data) => {
    await expect(open(data)).rejects.toThrow('notFound')
    expect(requireBrowserSession).not.toHaveBeenCalled()
  })
})
