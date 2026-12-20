'use client'

import { LookupTerms } from '@/components/workbench/lookup-evidence'
import { Clock3, ShieldQuestion } from 'lucide-react'
import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'
import type { z } from 'zod'
import type { CapabilityCall, connectorApproval } from '@/lib/workbench/capabilities'
import { useWorkbench } from '@/lib/workbench/context'

type Approval = z.infer<typeof connectorApproval>

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 grid-cols-[5.75rem_minmax(0,1fr)] gap-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 [overflow-wrap:anywhere]">{children}</dd>
    </div>
  )
}

function destinationName(destination: string) {
  try {
    const url = new URL(destination)
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.host
  } catch {
    // A recipient can be a mailbox or account instead of an HTTP endpoint.
  }
  return destination
}

export function ConnectorSummary({
  detail,
  approval,
  deadline,
  expired,
}: {
  detail: Exclude<CapabilityCall['detail'], { execution_kind: 'registry_script' }>
  approval: Approval
  deadline?: string | null
  expired: boolean
}) {
  const t = useTranslations('capabilities')
  const { locale } = useWorkbench()
  const { resources, effect } = approval
  const first = resources[0]
  // Only the approved resource is authoritative. Never infer the target from a tool name or free text.
  const record =
    effect === 'read' &&
    resources.length === 1 &&
    first?.resource_role === 'record' &&
    first.values.length === 1
      ? first.values[0]
      : undefined
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="flex items-center gap-1.5 font-medium">
          <ShieldQuestion className="size-4" aria-hidden />
          {t('businessTitle')}
        </span>
        <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-100">
          {expired ? t('replyOver') : t('state.awaiting_approval')}
        </span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h4 className="min-w-0 text-lg leading-snug font-semibold tracking-tight sm:text-xl">
          {record && record.length <= 60
            ? t('recordQuestion', { name: record })
            : t(`question.${effect}`)}
        </h4>
        {deadline && (
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
            <Clock3 className="text-muted-foreground size-4" aria-hidden />
            {t('replyBy')}
            <time dateTime={deadline}>{new Date(deadline).toLocaleString(locale)}</time>
          </p>
        )}
      </div>
      <LookupTerms scope={approval.browser ?? approval.local} paired={approval.paired} />
      <dl className="bg-muted/45 grid gap-2.5 rounded-lg p-3 text-sm leading-relaxed sm:gap-1.5 sm:px-4">
        <Fact label={t('usingAccount')}>{detail.account_label || t('unspecified')}</Fact>
        <Fact label={t('purpose')}>{detail.purpose || t('unspecified')}</Fact>
        <Fact label={t('connectedService')}>
          {detail.connection_name}{' '}
          <bdi className="text-muted-foreground">{destinationName(approval.destination)}</bdi>
        </Fact>
        {resources.map((resource, index) => {
          const role = resource.resource_role
          const label = role === 'record' ? t('record') : role === 'to' ? t('recipient') : role
          return (
            <Fact key={index} label={label}>
              <bdi>{resource.values.join(', ')}</bdi>
            </Fact>
          )
        })}
        {approval.attachments.map((file, index) => (
          <Fact key={index} label={t('attachedFile')}>
            {file.name} · {file.size} B · SHA-256 {file.sha256}
          </Fact>
        ))}
        <Fact label={t('providerCost')}>
          {t(approval.verified_zero_cost ? 'zeroActionCost' : 'unknownActionCost')}
        </Fact>
      </dl>
    </>
  )
}
