'use client'

import { useQuery, useMutation } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  ChoicePanel,
  SpecialtyPicker,
  useCompactPicker,
} from '@/components/common/specialty-picker'
import { SpecialtyFilters } from '@/components/common/specialty-filters'
import {
  classificationIssue,
  selection,
  selectedPaths,
  nodePaths,
  type Assignment,
  type SearchGroup,
  type SpecialtyVocabulary,
} from '@/contracts/specialty'
import { SessionRequestError } from '@/lib/auth/session-recovery'
import { useWorkbench } from '@/lib/workbench/context'
import { WorkbenchError } from '@/lib/workbench/http'
import {
  methodSkillCenterKey,
  readSpecialty,
  resourceVocabulary,
  saveSpecialty,
  type Resource,
  type Entry,
  type ResourceUnit,
  type SpecialtyReceipt,
} from '@/lib/workbench/method-skill-center'
import { useCenterOperation } from './center-operation'

export function denied(error: unknown) {
  return (
    error instanceof SessionRequestError ||
    (error instanceof WorkbenchError && [401, 403, 404].includes(error.status ?? 0))
  )
}

export function useSpecialties(enabled = true) {
  const { user } = useWorkbench()
  return useQuery({
    queryKey: [...methodSkillCenterKey, user?.actorId, 'specialties'],
    queryFn: resourceVocabulary,
    staleTime: 30_000,
    refetchOnWindowFocus: 'always',
    enabled,
    retry: false,
    gcTime: 0,
  })
}

type Groups = SearchGroup[] | null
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
              {t('unavailable')} <Button onClick={reload}>{t('reload')}</Button>
            </p>
          )}
        </ChoicePanel>
      )}
    </div>
  )
}

export function useResourceEdits(
  error: unknown,
  page: { items: Resource[]; revision: string } | undefined,
  refresh: () => void,
) {
  const { csrfToken } = useWorkbench()
  const op = useCenterOperation('resource-specialty', null)
  const [confirmed, record] = useState<{ receipt: SpecialtyReceipt; listed?: string }>()
  const receipt = confirmed?.receipt
  function saved(result: SpecialtyReceipt) {
    op.clear(result.classification.operation)
    record({ receipt: result, listed: page?.revision })
    refresh()
  }
  const lookup = useMutation({ mutationFn: readSpecialty, onSuccess: saved, retry: false })
  const save = useMutation({
    mutationFn: ({ item, value }: { item: Entry; value: Assignment }) =>
      op.run((id) => saveSpecialty(item, value, id, csrfToken)),
    onSuccess: (result) => {
      lookup.reset()
      saved(result)
    },
    retry: false,
  })
  const original = receipt?.classification.operation
  const outside =
    original &&
    page &&
    page.revision !== confirmed?.listed &&
    !page.items.some(
      (r) =>
        r.id === receipt.target.asset_id &&
        r.unit?.entry === receipt.target.entry &&
        r.unit.revision === receipt.target.revision &&
        r.unit.definition === receipt.target.definition,
    )
  const access = useQuery({
    queryKey: [
      ...methodSkillCenterKey,
      op.owner,
      'classification-receipt',
      original,
      page?.revision,
    ],
    queryFn: () => readSpecialty(original!),
    enabled: !!outside && !error,
    retry: false,
    gcTime: 0,
  })
  const forbidden = denied(error) || denied(save.error) || denied(lookup.error)
  if (receipt && (forbidden || denied(access.error))) record(undefined)
  return {
    op,
    save,
    lookup,
    forbidden,
    receipt: forbidden || denied(access.error) ? undefined : receipt,
    busy: op.busy || lookup.isPending || save.isPending,
  }
}
type Edits = ReturnType<typeof useResourceEdits>
export type ShowClassification = (unit: ResourceUnit | undefined) => React.ReactNode

export function ClassificationNotice({ edits, asset }: { edits: Edits; asset?: string | null }) {
  const t = useTranslations('resourceSpecialties')
  const { op, lookup, receipt, busy, forbidden } = edits
  const id =
    op.waiting ??
    (lookup.isError || lookup.isPending ? lookup.variables : receipt?.classification.operation)
  if (forbidden)
    return (
      <p role="alert">
        {t('revoked')} {op.waiting}
      </p>
    )
  if (!id) return null
  const result = receipt?.classification.operation === id ? receipt : undefined
  if (result && asset !== undefined && asset !== result.target.asset_id) return null
  return (
    <section
      role="status"
      className="min-w-0 space-y-1 rounded-lg border p-3 text-sm wrap-anywhere"
    >
      <p>
        {t(result ? 'recorded' : 'unknown')} <bdi>{id}</bdi>
      </p>
      {result && (
        <p>
          {t('original', {
            entry: result.target.entry,
            version: result.target.revision,
            revision: result.classification.revision,
            catalog: result.classification.classification_revision,
          })}{' '}
          · {result.classification.paths.join(' · ') || t('cleared')}
        </p>
      )}
      {lookup.isError && <p role="alert">{t('lookupFailed')}</p>}
      <Button variant="outline" disabled={busy} onClick={() => lookup.mutate(id)}>
        {t('lookup')}
      </Button>
    </section>
  )
}

export function UnitClassification({
  item,
  v,
  edits,
}: {
  item: Entry
  v?: SpecialtyVocabulary
  edits: Edits
}) {
  const t = useTranslations('resourceSpecialties')
  const s = useTranslations('specialty')
  const [draft, edit] = useState<Assignment>()
  const [base, pin] = useState(0)
  const { save, busy, op, lookup } = edits
  if (!item.unit) return null
  const { classification: tag, revision, entry, purpose } = item.unit
  const value = selection(tag)
  const paths = v ? selectedPaths(value, v) : tag?.paths
  const stale =
    v &&
    classificationIssue({ ...value, classification_revision: v.classification_revision }, v, true)
  const waiting = busy || !!op.waiting
  const conflict = (tag?.revision ?? 0) !== base
  return (
    <div className="min-w-0 space-y-2 pb-3 text-sm wrap-anywhere">
      <p className="font-semibold">
        {item.kind === 'skill' ? t('whole') : t('entry', { entry, version: revision })}
      </p>
      {purpose && <p>{purpose}</p>}
      <p>
        {paths?.join(' · ') || s('unclassified')} {tag && t('private')}
      </p>
      {stale && <p role="alert">{s('check')}</p>}
      {!v && <p role="alert">{t('unavailable')}</p>}
      <div className="flex flex-wrap gap-2">
        {tag && (
          <Button
            size="sm"
            variant="outline"
            disabled={waiting}
            onClick={() => lookup.mutate(tag.operation)}
          >
            {t('lookup')}
          </Button>
        )}
        {!draft && (
          <Button
            variant="outline"
            size="sm"
            disabled={!v || waiting}
            onClick={() => {
              pin(tag?.revision ?? 0)
              edit(value)
            }}
          >
            {t('edit')}
          </Button>
        )}
      </div>
      {draft && v && (
        <div className="min-w-0 space-y-2 rounded-lg border p-3">
          <p>{t('scope')}</p>
          <SpecialtyPicker
            vocabulary={v}
            value={draft}
            set={(change) => edit({ ...draft, ...change })}
          />
          {(conflict ||
            (save.isError &&
              save.variables.item.unit?.definition === item.unit.definition &&
              !op.waiting)) && <p role="alert">{t('conflict')}</p>}
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={
                waiting ||
                conflict ||
                !draft.classification_revision ||
                !!classificationIssue(draft, v, true)
              }
              onClick={() =>
                save.mutate({ item, value: draft }, { onSuccess: () => edit(undefined) })
              }
            >
              {t('save')}
            </Button>
            <Button variant="outline" disabled={busy} onClick={() => edit(undefined)}>
              {s('cancel')}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
