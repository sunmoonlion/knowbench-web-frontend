'use client'

import { useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { useEffect } from 'react'

import { useWorkbench } from '@/lib/workbench/context'
import { routes } from '@/lib/workbench/routes'
import { settingsFrom } from '@/lib/workbench/settings-return'
import { formatPairingCode, pairingCodeComplete } from '../model/onboarding'

// 旧地址 /workbench/settings：带 #computer 的（接入电脑的各处链接、旧版代理打开的核对页）去「我的电脑」，
// 其余去「云端与模型」。只保留对应操作的配对码或受限返回位置。
export function SettingsRedirect() {
  const t = useTranslations('settings')
  const { locale } = useWorkbench()
  const router = useRouter()
  useEffect(() => {
    const wantsComputer = window.location.hash === '#computer'
    const params = new URLSearchParams(window.location.search)
    if (wantsComputer) {
      const codes = params.getAll('code')
      const code =
        codes.length === 1 && /^[A-Za-z0-9]{4}-?[A-Za-z0-9]{4}$/.test(codes[0])
          ? formatPairingCode(codes[0])
          : ''
      const query = pairingCodeComplete(code) ? '?' + new URLSearchParams({ code }) : ''
      router.replace(routes.computer(locale) + query + '#computer')
      return
    }
    const targets = params.getAll('returnTo')
    router.replace(settingsFrom(locale, targets.length === 1 ? targets[0] : null))
  }, [locale, router])
  return (
    <p className="p-6 text-sm">
      <a href={routes.settings(locale)}>{t('title')}</a>
    </p>
  )
}
