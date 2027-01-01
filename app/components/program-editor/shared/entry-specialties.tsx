'use client'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { SpecialtyPicker } from '@/components/common/specialty-picker'
import { Button } from '@/components/ui/button'
import {
  classificationIssue,
  selection,
  nodePaths,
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

type Fields = Partial<Record<'name' | 'purpose' | 'input' | 'output', string>>
function title(schema: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(schema)
    return parsed &&
      typeof parsed === 'object' &&
      'title' in parsed &&
      typeof parsed.title === 'string'
      ? parsed.title
      : undefined
  } catch (error) {
    if (error instanceof SyntaxError) return
    throw error
  }
}

// Unsaved drafts stay local. Use complete, unambiguous paths only, as in the directory.
function preview(v: SpecialtyVocabulary, fields: Fields) {
  const paths = nodePaths(v)
  const found = v.specialties.filter((n) => Object.values(fields).includes(paths.get(n.code) ?? ''))
  const [item] = found
  if (
    found.length !== 1 ||
    !item.active ||
    !v.industries.some((n) => n.code === item.industry && n.active)
  )
    return
  const path = paths.get(item.code)
  const source = (['input', 'name', 'output', 'purpose'] as const).find(
    (k) => path && fields[k] === path,
  )
  if (!source) return
  return {
    source,
    path,
    value: selection({
      classification_revision: v.classification_revision,
      affiliations: { [item.industry]: [item.code] },
    }),
  }
}

export function AdviceLabel({ source }: { source: keyof Fields | 'agent_name' | 'agent_purpose' }) {
  const t = useTranslations('resourceSpecialties')
  const key = (
    {
      name: 'basisName',
      purpose: 'basisPurpose',
      input: 'basisInput',
      output: 'basisOutput',
      agent_name: 'agentName',
      agent_purpose: 'agentPurpose',
    } as const
  )[source]
  return <span>{t('suggestedBy', { field: t(key) })}</span>
}

export function EntrySpecialties({
  title,
  hint,
  evidence,
  vocabulary,
  value,
  choose,
}: {
  title: string
  hint: string
  evidence?: Fields
  vocabulary: Vocabulary
  value: Assignment
  choose: (value: Assignment) => void
}) {
  const t = useTranslations('resourceSpecialties')
  const choice = entryChoice(value)
  const suggestion =
    !choice && evidence && vocabulary.isSuccess ? preview(vocabulary.data, evidence) : undefined
  return (
    <fieldset className="min-w-0 space-y-2 rounded-lg border p-3 text-sm [overflow-wrap:anywhere]">
      <legend className="font-medium">{title}</legend>
      <p>{hint}</p>
      {suggestion && (
        <div className="space-y-1">
          <p>
            {suggestion.path} · <AdviceLabel source={suggestion.source} />
          </p>
          <Button type="button" variant="outline" onClick={() => choose(suggestion.value)}>
            {t('useSuggestion')}
          </Button>
        </div>
      )}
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
        evidence={
          entries.length === 1
            ? {
                name: fields.name,
                purpose: fields.purpose,
                input: title(fields.input_schema),
                output: title(fields.output_schema),
              }
            : undefined
        }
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
