'use client'

import type { ShowClassification } from './resource-specialties'
import { OperationBrowser } from '@/components/workbench/operation-browser'
import { PrivateLabel } from './private-label'
import { useTranslations } from 'next-intl'
import type { Asset, openInstallation, RefreshReceipt } from '@/lib/workbench/capabilities'

type Evidence = Awaited<ReturnType<typeof openInstallation>>['operation_evidence']

export function ConnectionOperations({
  asset,
  evidence,
  classify,
  operationName,
  units,
  published,
  added,
  listing,
}: {
  asset: Asset
  evidence: Evidence
  units: Awaited<ReturnType<typeof openInstallation>>['units']
  classify?: ShowClassification
  operationName?: string
  published?: number | null
  added?: string[]
  listing?: RefreshReceipt['status']
}) {
  const t = useTranslations('connectionOperations')
  const rows = (asset.detail.tools ?? []).map((tool) => {
    const review = tool.key ? evidence[tool.key] : undefined
    const extra = (
      <>
        {Object.hasOwn(units, tool.name) && classify?.(units[tool.name])}
        {review?.label?.audience === 'personal' && (
          <PrivateLabel
            key={[asset.id, asset.revision, review.descriptor_digest, review.label.revision].join(
              '/',
            )}
            id={asset.id}
            revision={asset.revision}
            label={review.label}
            requested={review.has_wording_turn}
            digest={review.descriptor_digest}
            name={tool.name}
          />
        )}
      </>
    )
    return { tool, review, extra, added: added?.includes(tool.name) }
  })
  const eligible = rows.filter((row) => row.review?.eligibility === 'active')
  return (
    <details open={!!operationName} className="min-w-0 text-sm [overflow-wrap:anywhere]">
      <summary className="min-h-11 cursor-pointer py-3 font-medium">
        {t('show', { visible: rows.length, eligible: eligible.length })}
      </summary>
      <p>
        {t('personalCounts', {
          published: published == null ? t('notPublished') : String(published),
          reviewed: rows.filter(({ review }) => review?.operation_version).length,
          direct: rows.filter(({ review }) => review?.direct_approved).length,
        })}
      </p>
      <p>{t('noStep')}</p>
      <OperationBrowser
        key={asset.id}
        operationName={operationName}
        service={asset.name}
        account={asset.detail.account_label ?? ''}
        revision={asset.revision}
        url={asset.detail.url ?? ''}
        listing={listing}
        paired={asset.detail.paired}
        rows={rows}
      />
    </details>
  )
}
