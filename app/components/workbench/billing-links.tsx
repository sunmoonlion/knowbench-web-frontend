'use client'

import { useFormatter, useLocale, useTranslations } from 'next-intl'
import type { BillingReceipt } from '@/contracts/workbench-v2'
import { destinations } from '@/lib/cross-app/destinations'
import { crossAppAnchorProps, crossAppHref } from '@/lib/cross-app/links'
import { useCrossAppLinks } from '@/lib/cross-app/use-cross-app'

export function AccountLink({
  currency,
  reference,
  label,
}: {
  currency: string
  reference?: string
  label: string
}) {
  const locale = useLocale()
  const links = useCrossAppLinks()
  const t = useTranslations('usageOrigin')
  const url =
    links.data &&
    !links.isError &&
    crossAppHref({
      links: links.data,
      locale,
      destination: destinations['knowservice.usage'],
      values: { section: 'account', currency, usage_ref: reference },
    })
  return url ? (
    <a
      className="inline-flex min-h-11 items-center py-2 underline underline-offset-4"
      href={url}
      {...crossAppAnchorProps}
    >
      {label}
    </a>
  ) : (
    <span>
      {label} · {t(links.isPending ? 'loading' : 'noLink')}
    </span>
  )
}

export function BillingLinks({ receipts }: { receipts: BillingReceipt[] }) {
  const fmt = useFormatter()
  const t = useTranslations('usageOrigin')
  return (
    <ul className="space-y-1">
      {receipts.map((receipt) => {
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
            <AccountLink currency={receipt.currency} reference={receipt.reference} label={label} />
          </li>
        )
      })}
    </ul>
  )
}
