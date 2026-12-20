'use client'

import { OperationCaption } from '@/components/workbench/operation-caption'
import { PrivateLabel } from './private-label'
import { LookupTerms } from '@/components/workbench/lookup-evidence'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import type { Asset, openInstallation } from '@/lib/workbench/capabilities'

type Evidence = Awaited<ReturnType<typeof openInstallation>>['operation_evidence']

export function ConnectionOperations({
  asset,
  evidence,
  added,
}: {
  asset: Asset
  evidence: Evidence
  added?: string[]
}) {
  const t = useTranslations('connectionOperations')
  const [search, setSearch] = useState('')
  const tools = asset.detail.tools ?? []
  const query = search.trim().toLocaleLowerCase()
  const words = useTranslations('operationLabels')
  const matches = tools.filter(
    (tool) =>
      !query ||
      [
        tool.name,
        tool.description,
        ...Object.values((tool.key && evidence[tool.key]?.label?.wording) || {}),
      ].some((value) => value.toLocaleLowerCase().includes(query)),
  )
  const groups = new Map<string, typeof tools>()
  for (const tool of matches) {
    const label = tool.key ? evidence[tool.key]?.label : null
    const category = tools.length > 10 ? label?.wording?.category || words('ungrouped') : ''
    if (!groups.has(category)) groups.set(category, [])
    groups.get(category)?.push(tool)
  }
  const eligible = tools.filter((tool) => tool.key && evidence[tool.key]?.eligibility === 'active')
  return (
    <details className="min-w-0 text-sm [overflow-wrap:anywhere]">
      <summary className="min-h-11 cursor-pointer py-3 font-medium">
        {t('show', { visible: tools.length, eligible: eligible.length })}
      </summary>
      <p className="text-muted-foreground">
        {t('account', { account: asset.detail.account_label ?? '', revision: asset.revision })}
      </p>
      <p className="text-muted-foreground">{t('destination', { url: asset.detail.url ?? '' })}</p>
      {tools.length > 0 && (
        <div className="my-3 flex flex-wrap items-end gap-2">
          <label className="min-w-0 grow">
            {t('search')}
            <input
              type="search"
              className="block min-h-11 w-full rounded-md border px-3 text-base"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={() => setSearch('')}
            disabled={!search}
          >
            {t('clear')}
          </Button>
        </div>
      )}
      {query && <p role="status">{t('matches', { count: matches.length })}</p>}
      {[...groups].map(([category, items]) => (
        <section key={category}>
          {category && (
            <h3 className="mt-4 font-medium">
              {category} · {items.length}
            </h3>
          )}
          <ul className="divide-y">
            {items.map((tool) => {
              const policy = tool.key ? evidence[tool.key] : undefined
              return (
                <li key={tool.name} className="space-y-2 py-3">
                  <h4 className="font-medium">
                    <OperationCaption name={tool.name} label={policy?.label} />
                    {added?.includes(tool.name) && ' · ' + t('added')}
                  </h4>
                  <p>
                    {t(policy?.effect ?? 'unknown')} · {t(policy?.eligibility ?? 'unverified')}
                  </p>
                  <LookupTerms
                    scope={policy?.browser ?? policy?.local}
                    paired={asset.detail.paired}
                  />
                  <OperationDefinition tool={tool} digest={policy?.descriptor_digest} />
                  {policy?.label?.audience === 'personal' && (
                    <PrivateLabel
                      key={[
                        asset.id,
                        asset.revision,
                        policy.descriptor_digest,
                        policy.label.revision,
                      ].join('/')}
                      id={asset.id}
                      revision={asset.revision}
                      label={policy.label}
                      requested={policy.has_wording_turn}
                      digest={policy.descriptor_digest}
                      name={tool.name}
                    />
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </details>
  )
}

export function OperationDefinition({
  tool,
  digest,
}: {
  tool: NonNullable<Asset['detail']['tools']>[number]
  digest?: string
}) {
  const t = useTranslations('connectionOperations')
  return (
    <>
      {tool.description && (
        <details>
          <summary className="cursor-pointer py-2">{t('original')}</summary>
          <p className="whitespace-pre-wrap">{tool.description}</p>
        </details>
      )}
      <details>
        <summary className="cursor-pointer py-2">{t('contract')}</summary>
        {digest && <p className="text-muted-foreground">{t('digest', { digest })}</p>}
        <p>{t('input')}</p>
        <pre className="max-h-60 overflow-auto text-xs whitespace-pre-wrap">
          {JSON.stringify(tool.inputSchema, null, 2)}
        </pre>
        {tool.outputSchema ? (
          <>
            <p>{t('output')}</p>
            <pre className="max-h-60 overflow-auto text-xs whitespace-pre-wrap">
              {JSON.stringify(tool.outputSchema, null, 2)}
            </pre>
          </>
        ) : (
          <p>{t('noOutput')}</p>
        )}
      </details>
    </>
  )
}
