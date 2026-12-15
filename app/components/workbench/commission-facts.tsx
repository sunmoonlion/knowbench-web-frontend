'use client'

import { useTranslations } from 'next-intl'
import type { Commission } from '@/contracts/workbench-v2'
import { money, symbol, toMicros } from '@/lib/workbench/money'

export function displayCosts(costs: Commission['costs']) {
  return costs
    .map(({ spent, currency }) => {
      const micros = toMicros(spent)
      return micros === null ? spent : symbol(currency) + money(micros)
    })
    .join(' · ')
}

export function CommissionFacts({ item }: { item: Commission }) {
  const t = useTranslations('commission')
  return (
    <span className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
      <span
        className={item.phase === 'delivered' ? 'text-green-700 dark:text-green-400' : undefined}
      >
        {item.phase === 'ended' && item.state !== 'SUCCEEDED' && item.state_word
          ? item.state_word
          : t(`phase.${item.phase}`)}
      </span>
      {item.pending_ids.length ? <span>{t('pending', { n: item.pending_ids.length })}</span> : null}
      {item.partial_count ? <span>{t('partial', { n: item.partial_count })}</span> : null}
      <span className="tabular-nums" title={t('spent')}>
        {displayCosts(item.costs)}
      </span>
      {!item.cost_verified ? <span>{t('checkCosts')}</span> : null}
    </span>
  )
}
