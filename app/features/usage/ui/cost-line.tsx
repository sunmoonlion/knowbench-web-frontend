'use client'

import { useTranslations } from 'next-intl'
import { useState } from 'react'

import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from '@/components/ui/popover'
import { useConversationEvents } from '@/lib/workbench/conversation-events'

import { BillingLinks } from '@/components/workbench/billing-links'
import { useUsage } from '../api/usage'
import { money, symbol, toMicros } from '@/lib/workbench/money'

import { spent } from '../model/spent'

// 没有模型用量也可查本会话的程序账项。模型估算与平台收支分列。
export function CostLine({ conversation }: { conversation: string }) {
  const t = useTranslations('usage')
  const { events } = useConversationEvents()
  const [open, setOpen] = useState(false)
  const total = spent(events)
  const usage = useUsage(conversation, total.calls, open)
  const sign = symbol(total.currency)
  const data = usage.isSuccess && !usage.isFetching && !usage.isPlaceholderData ? usage.data : null
  const price = data?.calls ? data.price : null

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label={t('button')}
            className="hover:text-foreground flex min-h-11 max-w-full min-w-0 flex-wrap items-center gap-1 text-xs"
          />
        }
      >
        {total.calls === 0 ? (
          t('check')
        ) : (
          <>
            <span>{t('prefix')}</span>
            <span className="tabular-nums" data-testid="cost-amount">
              {total.micros === null
                ? t('tokens', { count: total.tokens })
                : `${sign}${money(total.micros)}`}
            </span>
            <span>{t('estimated')}</span>
            <span>· {t('callCount', { count: total.calls })}</span>
          </>
        )}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="max-h-[min(75dvh,var(--available-height))] w-96 max-w-[calc(100vw-1.5rem)] overflow-y-auto wrap-anywhere"
      >
        <PopoverHeader>
          <PopoverTitle>{t('title')}</PopoverTitle>
          <PopoverDescription>{t('why')}</PopoverDescription>
        </PopoverHeader>
        {data && (
          <div className="space-y-1 text-sm">
            <h3 className="font-medium">{t('entries')}</h3>
            {data.receipts.length > 0 && <BillingLinks receipts={data.receipts} />}
            {data.pending_receipts > 0 ? (
              <p>{t('awaiting', { count: data.pending_receipts })}</p>
            ) : data.receipts.length === 0 ? (
              <p>{t('noEntries')}</p>
            ) : null}
          </div>
        )}
        {usage.isPending || usage.isFetching ? (
          <p className="text-muted-foreground text-sm">{t('loading')}</p>
        ) : !data ? (
          <p className="text-destructive text-sm">{t('failed')}</p>
        ) : data.turns.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t('none')}</p>
        ) : (
          <table className="w-full text-[13px] tabular-nums">
            <thead>
              <tr className="text-muted-foreground border-b text-left">
                <th className="py-1 font-normal">{t('turn')}</th>
                <th className="py-1 text-right font-normal">{t('calls')}</th>
                <th className="py-1 text-right font-normal">{t('tokenColumn')}</th>
                <th className="py-1 text-right font-normal">{t('amount')}</th>
              </tr>
            </thead>
            <tbody>
              {data.turns.map((turn, index) => {
                const micros = turn.cost === null ? null : toMicros(turn.cost)
                return (
                  <tr key={turn.turn_id ?? index} className="border-b last:border-0">
                    <td className="py-1">{t('turnNumber', { n: index + 1 })}</td>
                    <td className="py-1 text-right">{turn.calls}</td>
                    <td className="py-1 text-right">{turn.tokens.total.toLocaleString()}</td>
                    <td className="py-1 text-right">
                      {micros === null
                        ? '—'
                        : `${symbol(turn.currency ?? data?.currency ?? price?.currency ?? total.currency)}${money(micros)}`}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
        {price ? (
          <p className="text-muted-foreground text-xs leading-5">
            {price.per_million
              ? t('price', {
                  model: price.model ?? '',
                  input: price.per_million.input,
                  cached: price.per_million.cached_input,
                  write: price.per_million.cache_write,
                  output: price.per_million.output,
                  asOf: price.as_of,
                  currency: price.currency,
                })
              : t('noPrice', { model: price.model ?? '' })}
          </p>
        ) : null}
        <button
          type="button"
          className="min-h-11 self-start underline"
          disabled={usage.isFetching}
          onClick={() => void usage.refetch()}
        >
          {t('refresh')}
        </button>
      </PopoverContent>
    </Popover>
  )
}
