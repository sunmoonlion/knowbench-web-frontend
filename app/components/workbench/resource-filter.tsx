'use client'

import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { SpecialtySearch, type Groups } from '@/components/common/specialty-search'
import { useSpecialties } from '@/components/program-editor/shared/entry-specialties'
import { Button } from '@/components/ui/button'
import { classificationIssue } from '@/contracts/specialty'
import type { Selection } from '@/lib/workbench/capabilities'
import { useWorkbench } from '@/lib/workbench/context'
import { resourcePages, searchResources } from '@/lib/workbench/method-skill-center'

import { resourceItems, type ResourceItem } from '@/lib/workbench/message-resources'

// Scope the read to the caller's candidates. A filter never supplies a selection proof.
export function useResourceFilter(
  value: Selection | undefined,
  visible: boolean,
  message?: ResourceItem[],
) {
  const t = useTranslations('resourceSpecialties')
  const p = useTranslations('capabilities.programs')
  const { user, locale, csrfToken } = useWorkbench()
  const [groups, apply] = useState<Groups>(null)
  const [source, select] = useState('all')
  const [cursor, move] = useState<{ key: string; page: number; revision: string }>()
  const vocab = useSpecialties(visible)
  const v = vocab.isSuccess ? vocab.data : undefined
  const invalid = groups && (!v || groups.some((g) => classificationIssue(g, v, false)))
  const unfiltered = !groups && source === 'all'
  const items = unfiltered || !value ? [] : (message ?? resourceItems(value, false))
  const choices = items.filter(
    ({ target: r }) =>
      r && (source === 'all' || source === r.kind || (r.kind === 'mcp' && r.asset_id === source)),
  )
  const within = groups
    ? choices.flatMap(({ target, scriptFor }) => (!scriptFor && target ? [target] : []))
    : []
  const key = JSON.stringify([within, groups])
  const position = cursor?.key === key ? cursor : undefined
  const page = position?.page ?? 1
  const filters = {
    within,
    groups,
    kind: null,
    term: '',
    attention: false,
    view: 'units' as const,
    page,
    revision: position?.revision,
  }
  const enabled = visible && !invalid && within.length > 0
  const result = useQuery({
    queryKey: [...resourcePages(user?.actorId, locale), filters],
    queryFn: () => searchResources(filters, locale, csrfToken),
    enabled,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: 'always',
  })
  const data = enabled && result.isSuccess && !result.isFetching ? result.data : undefined
  const allowed = new Map<string, boolean>()
  for (const { ref, target } of choices) {
    if (!groups) {
      allowed.set(ref, false)
      continue
    }
    if (!target) continue
    const matches = data?.items.filter(
      (i) =>
        i.kind === target.kind &&
        i.id === target.asset_id &&
        i.unit?.revision === target.revision &&
        (!target.entry || i.unit.entry === target.entry),
    )
    if (matches?.length)
      allowed.set(
        ref,
        matches.every((i) => !!i.unit?.suggestion),
      )
  }
  const reload = () => void vocab.refetch()
  const retry = () => (position ? move(undefined) : void result.refetch())
  return {
    matches: (key: string) => unfiltered || allowed.has(key),
    badge: (key: string) => (allowed.get(key) ? ' · ' + t('suggested') : ''),
    unfiltered,
    programGroups: (source === 'program' || source === 'all') && !invalid ? groups : undefined,
    controls: (
      <div className="min-w-0 space-y-2 text-sm">
        <label className="block">
          {t('scopeSource')}
          <select
            className="block min-h-11 w-full rounded border p-2"
            value={source}
            onChange={(e) => {
              move(undefined)
              select(e.target.value)
            }}
          >
            <option value="all">{t('allSources')}</option>
            <option value="mcp">MCP</option>
            <option value="skill">Skill</option>
            <option value="program">{p('title')}</option>
            {value?.operation_accounts
              .filter((a) => !message || a.tools.some((op) => value.tools.includes(op.key)))
              .map((a) => (
                <option key={a.connection_id} value={a.connection_id}>
                  {a.connection_name} · {a.account_label}
                </option>
              ))}
          </select>
        </label>
        <SpecialtySearch
          v={v}
          groups={groups}
          apply={(next) => {
            move(undefined)
            apply(next)
          }}
          reload={reload}
        />
        {invalid && (
          <p role="alert">
            {t('unavailable')}{' '}
            <Button type="button" onClick={reload}>
              {t('reload')}
            </Button>
          </p>
        )}
        {enabled &&
          (result.isError ? (
            <p role="alert">
              {t('recheck')}{' '}
              <Button type="button" onClick={retry}>
                {t('reloadMatches')}
              </Button>
            </p>
          ) : !data ? (
            <p role="status">{p('loading')}</p>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span role="status">{t('matchesWithin', { count: data.total, page })}</span>
              {page > 1 && (
                <Button
                  type="button"
                  onClick={() => move({ key, page: page - 1, revision: data.revision })}
                >
                  {p('previous')}
                </Button>
              )}
              {page * 20 < data.total && (
                <Button
                  type="button"
                  onClick={() => move({ key, page: page + 1, revision: data.revision })}
                >
                  {p('next')}
                </Button>
              )}
            </div>
          ))}
      </div>
    ),
  }
}
