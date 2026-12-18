import { useTranslations } from 'next-intl'
import type { OperationLabel } from '@/lib/workbench/capabilities'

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
