'use client'
import { useTranslations } from 'next-intl'
import { draftLaunches, sameLaunches } from '@/lib/program-editor/launch'
import type { ProgramFields } from '@/lib/program-editor/drafts'
export const fieldLabels = {
  launch: 'launch.title',
  caller_limit: 'callers.title',
  name: 'name',
  purpose: 'purpose',
  content: 'content',
  input_schema: 'inputSchema',
  output_schema: 'outputSchema',
  entrypoint_path: 'entrypoint',
  python_version: 'pythonVersion',
  dependencies: 'dependencies',
} as const
export function DraftDiff({ mine, theirs }: { mine: ProgramFields; theirs: ProgramFields }) {
  const t = useTranslations('directRegistry')
  const keys = (Object.keys(fieldLabels) as (keyof typeof fieldLabels)[]).filter((k) =>
    k === 'launch' ? !sameLaunches(mine, theirs) : mine[k] !== theirs[k],
  )
  return (
    <div className="space-y-2 text-sm">
      {!keys.length && <p>{t('draft.identical')}</p>}
      {keys.map((key) => (
        <div key={key}>
          <p className="font-medium">{t(fieldLabels[key])}</p>
          <div className="grid min-w-0 gap-2 sm:grid-cols-2">
            {(['mine', 'theirs'] as const).map((side) => (
              <div key={side} className="min-w-0">
                <p>{t('draft.' + side)}</p>
                <pre className="max-h-44 overflow-auto rounded border p-2 [overflow-wrap:anywhere] whitespace-pre-wrap">
                  {key === 'launch'
                    ? JSON.stringify(draftLaunches(side === 'mine' ? mine : theirs), null, 2)
                    : key === 'caller_limit'
                      ? t('callers.' + ((side === 'mine' ? mine : theirs).caller_limit ?? 'both'))
                      : (side === 'mine' ? mine : theirs)[key] || '—'}
                </pre>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
