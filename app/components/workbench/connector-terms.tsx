'use client'
import { LookupTerms } from '@/components/workbench/lookup-evidence'
import { useTranslations } from 'next-intl'
import type { z } from 'zod'
import type { connectorApproval } from '@/lib/workbench/capabilities'
import { useWorkbench } from '@/lib/workbench/context'

export function ProviderFee({ reviewedZero }: { reviewedZero: boolean }) {
  const t = useTranslations('capabilities')
  return <p>{t(reviewedZero ? 'zeroActionCost' : 'unknownActionCost')}</p>
}

export function ConnectorTerms({
  approval,
  revision,
}: {
  approval: z.infer<typeof connectorApproval>
  revision: string | number
}) {
  const t = useTranslations('capabilities')
  const { locale } = useWorkbench()
  return (
    <div className="space-y-1 text-sm break-all">
      {' '}
      <p>
        {t('actionTarget', {
          effect: t(`actionEffect.${approval.effect}`),
          name: approval.operation,
          destination: approval.destination,
          revision: revision,
        })}
      </p>
      <ProviderFee reviewedZero={approval.verified_zero_cost} />
      <LookupTerms scope={approval.browser ?? approval.local} paired={approval.paired} />
      {approval.resources.map((resource) => (
        <p key={resource.resource_role}>
          {resource.resource_role} · {resource.values.join(', ')}
        </p>
      ))}
      {approval.attachments.map((file, index) => (
        <p key={index}>
          {file.name} · {file.size} B · SHA-256 {file.sha256}
        </p>
      ))}
      {approval.read_until && (
        <p>{t('readTerms', { date: new Date(approval.read_until).toLocaleString(locale) })}</p>
      )}
      {approval.origin && <p>{t('readOrigin', { id: approval.origin })}</p>}
    </div>
  )
}
