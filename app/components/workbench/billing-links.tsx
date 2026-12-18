'use client'

import { useFormatter, useLocale, useTranslations } from 'next-intl'
import type { BillingReceipt } from '@/contracts/workbench-v2'
import { destinations } from '@/lib/cross-app/destinations'
import { crossAppHref } from '@/lib/cross-app/links'
import { useCrossAppLinks } from '@/lib/cross-app/use-cross-app'

export function BillingLinks({ receipts }: { receipts: BillingReceipt[] }) {
  const locale = useLocale()
  const fmt = useFormatter()
  const links = useCrossAppLinks()
  const t = useTranslations('usageOrigin')
  return (
    <ul className="space-y-1">
      {receipts.map((receipt) => {
        const url =
          links.data &&
          !links.isError &&
          crossAppHref({
            links: links.data,
            locale,
            destination: destinations['knowservice.usage'],
            values: {
              section: 'account',
              currency: receipt.currency,
              usage_ref: receipt.reference,
            },
          })
        const label = t('account', {
          number: receipt.reference.slice(0, 8),
          kind: t(receipt.kind),
          time: fmt.dateTime(new Date(receipt.occurred), {
            dateStyle: 'medium',
            timeStyle: 'medium',
            timeZone: 'Asia/Shanghai',
          }),
        })
        return (
          <li key={receipt.reference}>
            {url ? (
              <a
                className="inline-flex min-h-11 items-center py-2 underline underline-offset-4"
                href={url}
                target="_blank"
                rel="noreferrer"
              >
                {label}
              </a>
            ) : (
              <span>
                {label} · {t(links.isPending ? 'loading' : 'noLink')}
              </span>
            )}
          </li>
        )
      })}
    </ul>
  )
}
