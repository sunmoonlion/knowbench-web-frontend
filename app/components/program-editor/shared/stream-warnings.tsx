'use client'
import { useTranslations } from 'next-intl'
import type { StreamCapture } from '@/lib/program-editor/trials'

export function StreamWarnings({ capture }: { capture?: StreamCapture | null }) {
  const t = useTranslations('programTrial.capture')
  if (!capture) return <p>{t('unverified')}</p>
  return (
    <>
      {(['stdout', 'stderr'] as const).map((name) => {
        const state = capture[name]
        return state === 'complete' ? null : (
          <p key={name}>
            {t(name)} · {t(state)}
          </p>
        )
      })}
    </>
  )
}
