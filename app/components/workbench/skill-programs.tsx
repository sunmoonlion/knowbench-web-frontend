'use client'

import { useTranslations } from 'next-intl'
import type { EditionProgram, ProgramMatch, ProgramNeed } from '@/lib/workbench/capabilities'

type Pin = Omit<ProgramNeed, 'purpose' | 'trigger' | 'entry'> & { entry: string | null }

export const programKey = (p: Pin) =>
  JSON.stringify([p.source_id, p.version, p.digest, p.contract_digest, p.entry])

export const programUseKey = (p: ProgramNeed | EditionProgram) =>
  JSON.stringify([programKey(p), p.purpose, p.trigger])

export function ProgramUse({
  use,
}: {
  use: { entry: string | null; purpose: string; trigger: string | null }
}) {
  const t = useTranslations('capabilities')
  return (
    <div className="space-y-1 [overflow-wrap:anywhere]">
      <p>{use.purpose}</p>
      {use.entry ? (
        <>
          <p>{t('useEntry', { entry: use.entry })}</p>
          <p>{use.trigger ? t('useWhen', { condition: use.trigger }) : t('useRequired')}</p>
        </>
      ) : (
        <p>{t('programMatch.review')}</p>
      )}
    </div>
  )
}

export function ProgramIdentity({ pin }: { pin: Pin }) {
  const t = useTranslations('capabilities')
  return (
    <details className="text-xs [overflow-wrap:anywhere]">
      <summary className="min-h-11 cursor-pointer py-3">
        {t('programIdentity')} · {pin.source_id} · v{pin.version}
      </summary>
      <p>
        {t('programContent')} · {pin.digest}
      </p>
      <p>
        {t('programInterface')} · {pin.contract_digest}
      </p>
    </details>
  )
}

export function SkillPrograms({
  needs = [],
  status = [],
}: {
  needs?: (ProgramNeed | EditionProgram)[]
  status?: ProgramMatch[]
}) {
  const t = useTranslations('capabilities')
  if (!needs.length) return null
  const matches = new Map(status.map((s) => [programKey(s), s]))
  const ready = []
  const missing = []
  for (const need of needs) {
    const key = programKey(need)
    const match = matches.get(key)
    const state = match?.status ?? 'unavailable'
    const row = (
      <div
        key={programUseKey(need)}
        className="space-y-1 rounded border p-3 text-sm [overflow-wrap:anywhere]"
      >
        <p className="font-medium">
          {match?.name ?? t('centerProgram')} · v{need.version} ·{' '}
          {t(`origin.${'origin' in need ? need.origin : 'declared'}`)}
        </p>
        <ProgramUse use={need} />
        {state !== 'review' && need.entry && <p>{t(`programMatch.${state}`)}</p>}
        <ProgramIdentity pin={need} />
      </div>
    )
    if (state === 'matched') ready.push(row)
    else missing.push(row)
  }
  return (
    <section className="min-w-0 space-y-2 text-sm">
      <h4 className="font-medium">{t('programNeeds', { count: needs.length })}</h4>
      {missing}
      {!!ready.length && (
        <details>
          <summary className="min-h-11 cursor-pointer py-3">
            {t('programMatched', { count: ready.length })}
          </summary>
          {ready}
        </details>
      )}
    </section>
  )
}
