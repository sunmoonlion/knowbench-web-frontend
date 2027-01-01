'use client'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { SpecialtyPicker } from '@/components/common/specialty-picker'
import { Button } from '@/components/ui/button'
import {
  classificationIssue,
  selection,
  type Assignment,
  type SpecialtyVocabulary,
} from '@/contracts/specialty'
import type { ProgramFields } from '@/lib/program-editor/drafts'
import {
  draftLaunches,
  launchKey,
  replaceLaunches,
  type ResourceChoice,
} from '@/lib/program-editor/launch'
import { receiptPrefix, useEditor } from '../host'

export function useSpecialties(enabled = true) {
  const { user, readSpecialties, specialtyScope } = useEditor()
  return useScopedSpecialties(user?.actorId, readSpecialties, specialtyScope, enabled)
}

export function useScopedSpecialties(
  actorId: string | undefined,
  readSpecialties: () => Promise<SpecialtyVocabulary>,
  specialtyScope: readonly unknown[],
  enabled: boolean,
) {
  return useQuery({
    queryKey: [...receiptPrefix, actorId, 'specialties', ...specialtyScope],
    queryFn: readSpecialties,
    staleTime: 30_000,
    refetchOnWindowFocus: 'always',
    enabled,
    retry: false,
    gcTime: 0,
  })
}
type Vocabulary = ReturnType<typeof useSpecialties>

export function entryChoice({
  classification_revision,
  service_industries,
  specialties,
}: Assignment) {
  if (!classification_revision || !(service_industries.length || specialties.length))
    return undefined
  return { classification_revision, service_industries, specialties }
}

export function needsReview(choice: ResourceChoice | undefined, vocabulary: Vocabulary) {
  return (
    !!choice &&
    (vocabulary.isError ||
      !vocabulary.data ||
      !!classificationIssue({ industry: '', ...choice }, vocabulary.data, true))
  )
}

export function EntrySpecialties({
  title,
  hint,
  vocabulary,
  value,
  choose,
}: {
  title: string
  hint: string
  vocabulary: Vocabulary
  value: Assignment
  choose: (value: Assignment) => void
}) {
  const t = useTranslations('resourceSpecialties')
  const choice = entryChoice(value)
  return (
    <fieldset className="min-w-0 space-y-2 rounded-lg border p-3 text-sm [overflow-wrap:anywhere]">
      <legend className="font-medium">{title}</legend>
      <p>{hint}</p>
      {vocabulary.isError ? (
        <p role={choice ? 'alert' : 'status'}>{t('unavailable')}</p>
      ) : (
        vocabulary.data && (
          <SpecialtyPicker
            vocabulary={vocabulary.data}
            value={value}
            set={(patch) => choose({ ...value, ...patch })}
          />
        )
      )}
      {choice && (
        <Button type="button" variant="outline" onClick={() => choose(selection(null))}>
          {t('omit')}
        </Button>
      )}
      {(vocabulary.isError || (vocabulary.data && needsReview(choice, vocabulary))) && (
        <Button type="button" variant="outline" onClick={() => void vocabulary.refetch()}>
          {t('reload')}
        </Button>
      )}
    </fieldset>
  )
}

export function ProgramSpecialties({
  fields,
  set,
  vocabulary,
}: {
  fields: ProgramFields
  set: (fields: ProgramFields) => void
  vocabulary: Vocabulary
}) {
  const t = useTranslations('directRegistry.launch')
  const entries = draftLaunches(fields)
  return entries.map((entry, index) => {
    const name = entry.kind === 'function' && entry.name ? entry.name : t(entry.kind)
    const label = entries.length === 1 ? name : t('number', { number: index + 1 }) + ' · ' + name
    return (
      <EntrySpecialties
        key={index + '-' + launchKey(entry)}
        title={t('classify', { name: label })}
        hint={t('scope')}
        vocabulary={vocabulary}
        value={{ ...selection(null), ...entry.classification }}
        choose={(value) =>
          set(
            replaceLaunches(
              fields,
              entries.map((item, i) =>
                i === index ? { ...item, classification: entryChoice(value) } : item,
              ),
            ),
          )
        }
      />
    )
  })
}
