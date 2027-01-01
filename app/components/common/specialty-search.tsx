'use client'

import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { ChoicePanel, useCompactPicker } from './specialty-picker'
import { SpecialtyFilters } from './specialty-filters'
import {
  classificationIssue,
  nodePaths,
  type SearchGroup,
  type SpecialtyVocabulary,
} from '@/contracts/specialty'

export type Groups = SearchGroup[] | null
export function SpecialtySearch({
  v,
  groups,
  apply,
  reload,
}: {
  v?: SpecialtyVocabulary
  groups: Groups
  apply: (groups: Groups) => void
  reload: () => void
}) {
  const t = useTranslations('resourceSpecialties')
  const s = useTranslations('specialty')
  const mobile = useCompactPicker()
  const [draft, edit] = useState<Groups | undefined>()
  if (!mobile && v) return <SpecialtyFilters vocabulary={v} groups={groups} set={apply} />
  const paths = v && nodePaths(v)
  const labels = groups?.map((g) =>
    [...g.service_industries, ...g.specialties]
      .map((k) => paths?.get(k) ?? k)
      .concat(g.unclassified ? [s('unclassified')] : [], g.descendants ? [s('descendants')] : [])
      .join(' + '),
  )
  return (
    <div className="min-w-0 space-y-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          onClick={() => {
            edit(groups)
            reload()
          }}
          aria-expanded={draft !== undefined}
        >
          {t('filter')}
        </Button>
        {groups && (
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              edit(undefined)
              apply(null)
            }}
          >
            {s('resetClassification')}
          </Button>
        )}
        <span>{labels?.join(t('or'))}</span>
      </div>
      {draft !== undefined && (
        <ChoicePanel
          title={t('filter')}
          mobile={mobile}
          count={
            draft?.reduce(
              (n, g) =>
                n + g.service_industries.length + g.specialties.length + Number(g.unclassified),
              0,
            ) ?? 0
          }
          cancel={() => edit(undefined)}
          apply={() => {
            apply(draft)
            edit(undefined)
          }}
          invalid={!v || draft?.some((g) => !!classificationIssue(g, v, false))}
        >
          {v ? (
            <>
              <p className="mb-2">{t('rules')}</p>
              <SpecialtyFilters vocabulary={v} groups={draft} set={edit} />
            </>
          ) : (
            <p role="alert">
              {t('unavailable')}{' '}
              <Button type="button" onClick={reload}>
                {t('reload')}
              </Button>
            </p>
          )}
        </ChoicePanel>
      )}
    </div>
  )
}
