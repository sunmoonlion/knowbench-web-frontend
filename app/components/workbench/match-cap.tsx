'use client'

import { useTranslations } from 'next-intl'
import { useBudgetDefault } from '@/components/platform/budget-default'

export function useMatchCap(scene: 'expert' | 'scheduled', key: string, active = true) {
  const draft = useBudgetDefault(scene, key, active)
  const value = draft.amount
  return {
    ...draft,
    scene,
    valid:
      /^(?:0|[1-9]\d{0,2})(?:\.\d{1,6})?$/.test(value) && Number(value) > 0 && Number(value) <= 100,
    terms: { currency: 'CNY' as const, limit: value },
  }
}
export function MatchCap({
  cap,
  disabled,
}: {
  cap: ReturnType<typeof useMatchCap>
  disabled?: boolean
}) {
  const t = useTranslations('formalIntake')
  return (
    <div className="space-y-1">
      <label className="flex min-w-0 flex-wrap items-center gap-2">
        {t(cap.scene === 'scheduled' ? 'scheduledCap' : 'matchCap')}
        <input
          type="number"
          min="0.000001"
          max="100"
          step="0.000001"
          inputMode="decimal"
          name="match_cap"
          disabled={disabled}
          value={cap.amount}
          className="bg-background min-h-11 w-36 max-w-full rounded-lg border px-3 text-base"
          onChange={(e) => cap.setAmount(e.target.value)}
        />
      </label>
      <p className="text-muted-foreground text-sm">{cap.notice}</p>
      {!cap.valid && cap.amount !== '' && <p role="alert">{t('capInvalid')}</p>}
    </div>
  )
}
