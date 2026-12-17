'use client'

import { clearOtherDrafts } from '@/lib/workbench/drafts'

import { OwnerBoundary } from '@/components/platform/owner-boundary'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
  useCallback,
  useRef,
} from 'react'

import { PlatformPreferences } from '@/components/platform/platform-preferences'
import { browserSessionSchema, type BrowserSession } from '@/contracts/auth'
import { nextPath } from '@/lib/auth/next-path'
import { sessionRecovery } from '@/lib/auth/session-recovery'
import { applyPreferences, usePreferences } from '@/lib/preferences'
import { leaveTo } from '@/lib/leave-to'

const expireSession = () => sessionRecovery.expire()

const RecoveredSession = createContext<BrowserSession | null>(null)
export const useRecoveredSession = () => useContext(RecoveredSession)

// Keep the protected subtree mounted (but hidden/inert) so drafts stay only in
// memory. Reauthentication uses another tab, never local/session storage.
export function SessionBoundary({
  session,
  locale,
  children,
}: {
  session: BrowserSession
  locale: string
  children: React.ReactNode
}) {
  const t = useTranslations('sessionRecovery')
  const client = useQueryClient()
  const expired = useSyncExternalStore(
    sessionRecovery.subscribe,
    sessionRecovery.snapshot,
    () => false,
  )
  const [recovered, setRecovered] = useState<BrowserSession | null>(null)
  const [busy, setBusy] = useState(false)
  const checking = useRef(false)
  const [failed, setFailed] = useState(false)
  const [changedAccount, setChangedAccount] = useState(false)
  const receiveTheme = useCallback(
    (appearance: 'light' | 'dark' | 'system') => {
      const store = usePreferences.getState()
      if (store.owner !== session.user.actor_id) return
      usePreferences.setState({ preferences: { ...store.preferences, appearance } })
      applyPreferences({ ...store.preferences, appearance })
    },
    [session.user.actor_id],
  )
  const owner = changedAccount ? null : session.user.actor_id
  useLayoutEffect(() => {
    const { restore } = usePreferences.getState()
    clearOtherDrafts(owner ?? undefined)
    restore(owner)
    return () => restore(null)
  }, [owner])
  const [returnTo, setReturnTo] = useState(`/${locale}/dashboard`)

  useEffect(() => {
    if (!expired) return
    setReturnTo(
      nextPath(
        locale,
        window.location.pathname + window.location.search + window.location.hash,
        `/${locale}/dashboard`,
      ),
    )
    void client.cancelQueries()
  }, [expired, client, locale])

  const resume = useCallback(
    async (manual = true) => {
      if (checking.current || changedAccount) return
      checking.current = true
      setBusy(true)
      setFailed(false)
      try {
        // Explicit read-only check bypasses the expired-session request gate.
        const response = await fetch('/api/auth/web/me', {
          credentials: 'same-origin',
          cache: 'no-store',
          redirect: 'manual',
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(10_000),
        })
        if (!response.ok) throw new Error('session_check_failed')
        const current = browserSessionSchema.parse(await response.json())
        if (
          current.user.app !== session.user.app ||
          current.user.actor_id !== session.user.actor_id
        ) {
          setChangedAccount(true)
          return
        }
        if (Date.parse(current.user.expires_at) <= Date.now()) throw new Error('expired')
        // A live browser session may still lack a usable delegated token. Require
        // a new OIDC session, including on a second recovery in the same tab.
        if (current.csrf_token === (recovered ?? session).csrf_token) {
          throw new Error('reauthentication_not_completed')
        }
        setRecovered(current)
        // Publish the fresh CSRF context before refetching. Failed mutations are
        // never resumed: only GET queries reset, after the next React commit.
      } catch {
        if (manual) setFailed(true)
      } finally {
        checking.current = false
        setBusy(false)
      }
    },
    [changedAccount, recovered, session],
  )

  // An account switch unmounts the old subtree before clearing its cache;
  // otherwise still-mounted observers can immediately recreate private queries.
  useEffect(() => {
    if (changedAccount) {
      void client.cancelQueries().then(() => client.clear())
    }
  }, [changedAccount, client])

  // Returning from the SSO tab should resume automatically, preserving drafts.
  useEffect(() => {
    if (!expired || changedAccount) return
    const check = () => {
      if (document.visibilityState === 'visible') void resume(false)
    }
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [expired, changedAccount, resume])

  useEffect(() => {
    if (!recovered) return
    sessionRecovery.recover()
    void client.resetQueries()
  }, [recovered, client])

  return (
    <RecoveredSession.Provider value={recovered}>
      <div className="flex h-dvh min-h-0 flex-col">
        {owner && !expired && (
          <PlatformPreferences actor={owner} locale={locale} onTheme={receiveTheme} />
        )}
        <div
          className={expired ? 'hidden' : 'contents'}
          hidden={expired}
          inert={expired || undefined}
          aria-hidden={expired || undefined}
        >
          {changedAccount ? null : (
            <OwnerBoundary
              actor={session.user.actor_id}
              locale={locale}
              recovering={expired}
              onExpired={expireSession}
            >
              {children}
            </OwnerBoundary>
          )}
        </div>
        {expired ? (
          <section
            className="bg-background fixed inset-0 z-50 flex items-center justify-center p-6"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="session-recovery-title"
          >
            <div className="max-w-lg space-y-4 rounded-xl border p-6 shadow-sm">
              <h1 id="session-recovery-title" className="text-lg font-semibold">
                {t(changedAccount ? 'accountChanged' : 'title')}
              </h1>
              <p>{t(changedAccount ? 'accountChangedHint' : 'hint')}</p>
              {changedAccount ? (
                <button type="button" onClick={() => leaveTo(returnTo)} className="underline">
                  {t('reopen')}
                </button>
              ) : (
                <div className="flex flex-wrap gap-4">
                  <a
                    href={`/api/auth/web/login?return_to=${encodeURIComponent(returnTo)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline"
                  >
                    {t('login')}
                  </a>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void resume()}
                    className="underline disabled:opacity-50"
                  >
                    {t(busy ? 'checking' : 'resume')}
                  </button>
                </div>
              )}
              {failed ? <p role="alert">{t('failed')}</p> : null}
            </div>
          </section>
        ) : null}
      </div>
    </RecoveredSession.Provider>
  )
}
