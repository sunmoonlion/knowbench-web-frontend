'use client'

import { useResourceFilter } from './resource-filter'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { useWorkbench } from '@/lib/workbench/context'
import { useTabDraft } from '@/lib/workbench/drafts'
import { selection } from '@/lib/workbench/capabilities'
import {
  resourceItems,
  messageResources,
  type MessageResources,
  type ResourceMode,
} from '@/lib/workbench/message-resources'

export function FirstResources({
  disabled,
  value,
  change,
}: {
  disabled: boolean
  value: 'session' | 'none'
  change: (value: 'session' | 'none') => void
}) {
  const t = useTranslations('conversation.resources')
  return (
    <label className="flex min-h-9 items-center gap-2 px-2 text-sm">
      <input
        type="checkbox"
        checked={value === 'none'}
        disabled={disabled}
        onChange={(e) => change(e.target.checked ? 'none' : 'session')}
      />
      {t('first')}
    </label>
  )
}

export function useMessageResources(id: string, enabled: boolean, sending: boolean) {
  const t = useTranslations('conversation.resources')
  const actor = useWorkbench().user?.actorId
  const { saved, write, clearIfUnchanged } = useTabDraft(
    'workbench:draft:' + (actor ?? '') + ':scope:' + id,
    messageResources,
    !!actor,
  )
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(12)
  function searchFor(term: string) {
    setSearch(term)
    setLimit(12)
  }
  const query = useQuery({
    queryKey: ['capability-selection', id],
    queryFn: () => selection(id),
    enabled,
    refetchOnWindowFocus: true,
    retry: false,
  })
  const selectionView = query.data?.session_id === id && !query.data.method ? query.data : undefined
  const revision = selectionView?.revision
  const mode = saved?.mode ?? 'session'
  const items = selectionView ? resourceItems(selectionView, true) : []
  const selected = new Set(saved?.refs ?? [])
  const stale =
    mode === 'only' &&
    (!selectionView ||
      query.isError ||
      revision !== saved?.revision ||
      [...selected].some((key) => !items.some((i) => i.ref === key)))
  const value: MessageResources = mode === 'session' ? { mode, revision } : { ...saved, mode }
  const invalid = mode === 'only' && (stale || !selected.size)
  function choose(next: ResourceMode) {
    write(next === 'only' ? { mode: next, refs: [], revision } : { mode: next })
    searchFor('')
  }
  function toggle(ref: string, checked: boolean) {
    if (checked) selected.add(ref)
    else {
      selected.delete(ref)
      for (const item of items) if (item.scriptFor === ref) selected.delete(item.ref)
    }
    write({ mode: 'only', refs: [...selected].sort(), revision })
  }
  const filter = useResourceFilter(
    selectionView,
    enabled && mode === 'only' && !stale && items.length > 0,
    items,
  )
  const matching = items.filter(
    (i) => filter.matches(i.ref) && i.label.toLowerCase().includes(search.trim().toLowerCase()),
  )
  return {
    value,
    invalid,
    clear: () => {
      clearIfUnchanged()
      searchFor('')
    },
    refresh: () => query.refetch(),
    view: enabled && (
      <fieldset disabled={sending} className="px-2 text-sm">
        <legend className="sr-only">{t('choose')}</legend>
        <div className="flex flex-wrap gap-x-3">
          {(['session', 'only', 'none'] as const).map((m) => (
            <label key={m} className="flex min-h-9 items-center gap-1">
              <input
                type="radio"
                name="resources"
                value={m}
                checked={m === mode}
                onChange={() => choose(m)}
              />
              {t(m)}
            </label>
          ))}
        </div>
        {mode === 'only' && (
          <div className="max-h-[40dvh] overflow-y-auto rounded-md border px-2">
            {query.isError ? (
              <button type="button" onClick={() => void query.refetch()}>
                {t('retry')}
              </button>
            ) : !selectionView ? (
              <p role="status">{t('loading')}</p>
            ) : stale ? (
              <button type="button" onClick={() => choose('only')}>
                {t('changed')}
              </button>
            ) : !items.length ? (
              <p>{t('empty')}</p>
            ) : (
              <>
                <p role="status">{t('selected', { count: selected.size })}</p>
                <p className="[overflow-wrap:anywhere]">
                  {items
                    .filter((i) => selected.has(i.ref))
                    .map((i) => (i.scriptFor ? t('script', { name: i.label }) : i.label))
                    .join(' / ')}
                </p>
                {filter.controls}
                <input
                  type="search"
                  className="w-full rounded-md border p-1"
                  aria-label={t('filter')}
                  placeholder={t('filter')}
                  value={search}
                  onChange={(e) => searchFor(e.target.value)}
                />
                {matching.slice(0, limit).map((item) => (
                  <label key={item.ref} className="flex min-h-10 items-center gap-2 break-all">
                    <input
                      type="checkbox"
                      checked={selected.has(item.ref)}
                      disabled={!!item.scriptFor && !selected.has(item.scriptFor)}
                      onChange={(e) => toggle(item.ref, e.target.checked)}
                    />
                    {item.scriptFor ? t('script', { name: item.label }) : item.label}
                    {filter.badge(item.ref)}
                  </label>
                ))}
                {matching.length > limit && (
                  <button
                    type="button"
                    className="min-h-10 underline"
                    onClick={() => setLimit(limit + 12)}
                  >
                    {t('more', { count: matching.length - limit })}
                  </button>
                )}
                {!matching.length && <p>{t('noMatch')}</p>}
              </>
            )}
          </div>
        )}
        {mode === 'none' && <p className="text-muted-foreground text-xs">{t('noTools')}</p>}
      </fieldset>
    ),
  }
}
