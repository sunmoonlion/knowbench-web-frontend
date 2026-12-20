import { useTranslations } from 'next-intl'
import type { Asset, OperationLabel, DependencyOption } from '@/lib/workbench/capabilities'

export function OperationCaption({ name, label }: { name: string; label?: OperationLabel | null }) {
  const t = useTranslations('operationLabels')
  const wording = label?.wording
  if (!wording) return <>{name}</>
  return (
    <span className="block [overflow-wrap:anywhere] break-words">
      {wording.title} <span className="text-muted-foreground font-mono text-xs">{name}</span>
      {wording.purpose && <span className="block font-normal">{wording.purpose}</span>}
      <small className="text-muted-foreground block">
        {wording.category || t('ungrouped')} · {t(label.source)}
      </small>
    </span>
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

export function OperationResources({
  op,
}: {
  op: Pick<DependencyOption, 'resource_fields' | 'attachment_field'> & {
    effect: DependencyOption['effect'] | null
  }
}) {
  const t = useTranslations('skillVersions')
  return (
    <>
      {op.resource_fields.map((resource) => (
        <p key={resource.role}>
          {resource.role === 'recipient'
            ? t('recipient', { path: resource.path.join('.') })
            : t('resource', { role: resource.role, path: resource.path.join('.') })}
        </p>
      ))}
      {op.attachment_field && <p>{t('attachment', { field: op.attachment_field })}</p>}
      {op.effect === 'send' && <p>{t('confirmRecipient')}</p>}
    </>
  )
}
