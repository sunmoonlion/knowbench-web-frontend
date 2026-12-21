'use client'

import { useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useLocale, useTranslations } from 'next-intl'
import type {
  OriginalPage,
  OriginalPin,
  OriginalRef,
  TrialOriginal,
} from '@/lib/program-editor/originals'
import { Button } from '@/components/ui/button'
import { useEditor, RequestFailure } from '../host'

export type LoadOriginals = (after: string | null) => Promise<OriginalPage>

export function OriginalOrigin({ target }: { target: OriginalPin['target'] }) {
  const t = useTranslations('programTrial.files')
  const { key } = target
  if ('site' in target) return t('origin', { key, site: target.site, path: target.path })
  return t('localOrigin', {
    key,
    source: [target.source, target.application_version].filter(Boolean).join(' '),
    account: target.account,
    device: target.device_id,
  })
}

function FileLabel({ item }: { item: OriginalPin }) {
  const t = useTranslations('programTrial.files')
  const locale = useLocale()
  const { file, call_id } = item.target
  return (
    <span className="block min-w-0 space-y-1 [overflow-wrap:anywhere]">
      <strong className="block">
        <bdi>{file.name}</bdi> · {file.version} · {t('bytes', { n: file.bytes })}
      </strong>
      <span className="block">
        <OriginalOrigin target={item.target} />
      </span>
      <span className="block text-xs">{t('action', { id: call_id })}</span>
      <span className="block font-mono text-xs break-all select-all">SHA-256 {file.sha256}</span>
      {!('cleared_at' in item) && (
        <span className="block">
          {t('expires', { time: new Date(item.expires_at).toLocaleString(locale) })}
        </span>
      )}
    </span>
  )
}

export function OriginalList({ items }: { items: (OriginalPin | TrialOriginal)[] }) {
  const t = useTranslations('programTrial.files')
  const locale = useLocale()
  const when = (time: string) => new Date(time).toLocaleString(locale)
  return (
    <div className="min-w-0 space-y-2">
      <p className="font-medium">{t('summary', { n: items.length })}</p>
      <p>
        {t('workspace', {
          workspace: items[0].target.workspace,
          revision: items[0].target.workspace_revision,
        })}
      </p>
      <ul className="divide-y">
        {items.map((item) => (
          <li key={item.target.call_id} className="space-y-1 py-2">
            <FileLabel item={item} />
            {'cleared_at' in item && (
              <>
                <p>
                  {item.program_received_at
                    ? t('received', { time: when(item.program_received_at) })
                    : t('unconfirmed')}
                </p>
                <p>
                  {item.cleared_at ? t('cleared', { time: when(item.cleared_at) }) : t('pending')}
                </p>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

export function OriginalPicker({
  load,
  selected,
  choose,
}: {
  load: LoadOriginals
  selected: OriginalRef[]
  choose: (items: OriginalRef[]) => void
}) {
  const t = useTranslations('programTrial.files')
  const { user } = useEditor()
  const [open, setOpen] = useState(false)
  const query = useInfiniteQuery({
    queryKey: ['trial-originals', user?.actorId],
    queryFn: ({ pageParam }) => load(pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.after,
    retry: false,
    gcTime: 0,
    enabled: open,
    refetchOnWindowFocus: false,
  })
  const items = query.data?.pages.flatMap((p) => p.items) ?? []
  return (
    <div className="min-w-0 space-y-2">
      <Button
        type="button"
        variant="outline"
        className="min-h-11"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {t('pick', { n: selected.length })}
      </Button>
      {selected.length > 0 && (
        <Button type="button" variant="ghost" className="min-h-11" onClick={() => choose([])}>
          {t('reset')}
        </Button>
      )}
      {open && (
        <>
          <p>{t('limits')}</p>
          {query.isError ? (
            <RequestFailure error={query.error} retry={() => void query.refetch()} />
          ) : (
            <>
              {query.isFetching && <p role="status">{t('loading')}</p>}
              {!items.length && !query.hasNextPage && !query.isFetching && <p>{t('empty')}</p>}
              <ul className="max-h-80 divide-y overflow-auto">
                {items.map((item) => {
                  const { call_id } = item.target
                  const checked = selected.some(
                    (ref) => ref.call_id === call_id && ref.basis === item.basis,
                  )
                  return (
                    <li key={call_id}>
                      <label className="flex min-h-11 items-start gap-2 py-3">
                        <input
                          type="checkbox"
                          className="size-5 shrink-0"
                          checked={checked}
                          disabled={!checked && selected.length >= 7}
                          onChange={(event) =>
                            choose(
                              event.target.checked
                                ? [...selected, { call_id, basis: item.basis }]
                                : selected.filter((ref) => ref.call_id !== call_id),
                            )
                          }
                        />
                        <FileLabel item={item} />
                      </label>
                    </li>
                  )
                })}
              </ul>
              {query.hasNextPage && (
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  disabled={query.isFetching}
                  onClick={() => void query.fetchNextPage()}
                >
                  {t('more')}
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                className="min-h-11"
                disabled={query.isFetching}
                onClick={() => {
                  choose([])
                  void query.refetch()
                }}
              >
                {t('refresh')}
              </Button>
            </>
          )}
        </>
      )}
    </div>
  )
}
