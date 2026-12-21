'use client'

import { useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useLocale, useTranslations } from 'next-intl'
import type {
  FileOffer,
  ProgramFile,
  ProgramFileReceipt,
  OriginalPin,
  OriginalRef,
  TrialOriginal,
} from '@/lib/program-editor/originals'
import { Button } from '@/components/ui/button'
import { RequestFailure } from '../host'

export type LoadOriginals = (
  after: string | null,
) => Promise<{ items: (OriginalPin | FileOffer)[]; after: string | null }>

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

function FileLabel({ item }: { item: OriginalPin | ProgramFile }) {
  const t = useTranslations('programTrial.files')
  const locale = useLocale()
  const file = 'target' in item ? item.target.file : item
  const call_id = 'target' in item ? item.target.call_id : item.call_id
  return (
    <span className="block min-w-0 space-y-1 [overflow-wrap:anywhere]">
      <strong className="block">
        <bdi>{file.name}</bdi> · {file.version} · {t('bytes', { n: file.bytes })}
      </strong>
      {'target' in item && (
        <span className="block">
          <OriginalOrigin target={item.target} />
        </span>
      )}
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

export function OriginalList({
  items,
}: {
  items: (OriginalPin | TrialOriginal | ProgramFile | ProgramFileReceipt)[]
}) {
  const first = items[0]
  const workspace = 'target' in first ? first.target : first
  const t = useTranslations('programTrial.files')
  const locale = useLocale()
  const when = (time: string) => new Date(time).toLocaleString(locale)
  return (
    <div className="min-w-0 space-y-2">
      <p className="font-medium">{t('summary', { n: items.length })}</p>
      <p>
        {t('workspace', {
          workspace: workspace.workspace,
          revision: workspace.workspace_revision,
        })}
      </p>
      <ul className="divide-y">
        {items.map((item) => (
          <li
            key={'target' in item ? item.target.call_id : item.call_id}
            className="space-y-1 py-2"
          >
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
  owner,
  unavailable = [],
  load,
  selected,
  choose,
}: {
  owner: string
  unavailable?: string[]
  load: LoadOriginals
  selected: OriginalRef[]
  choose: (items: OriginalRef[]) => void
}) {
  const t = useTranslations('programTrial.files')
  const [open, setOpen] = useState(false)
  const query = useInfiniteQuery({
    queryKey: ['trial-originals', owner],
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
                  const call_id = 'target' in item ? item.target.call_id : item.call_id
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
                          disabled={
                            !checked && (selected.length >= 7 || unavailable.includes(call_id))
                          }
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
