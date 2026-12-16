'use client'

import { useQuery } from '@tanstack/react-query'
import { fileVersionsSchema } from '@/contracts/workbench-v2'
import { getJson, seg } from '@/lib/workbench/http'
import { useWorkbench } from '@/lib/workbench/context'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { ReportRuntimeIssue } from '@/components/workbench/report-runtime-issue'
import { DiffBlock } from '@/components/workbench/step-line'
import { relativeTo, type FileOrigin } from '@/lib/workbench/items'

import type { FileChanges } from '@/lib/workbench/timeline'

function VersionPair({ origin }: { origin: FileOrigin }) {
  const t = useTranslations('work.changes')
  const actor = useWorkbench().user?.actorId
  const { session, eventId, turn, thread, index } = origin
  const query = useQuery({
    queryKey: ['workbench', 'file-versions', actor, session, eventId, thread, turn],
    queryFn: ({ signal }) =>
      getJson(
        fileVersionsSchema,
        `/api/workbench/sessions/${seg(session)}/events/${seg(eventId)}/file-versions`,
        (url, init) => fetch(url, { ...init, signal }),
      ),
    retry: false,
    gcTime: 0,
    enabled: !!actor,
  })
  if (query.isFetching)
    return <p className="text-muted-foreground text-xs">{t('checkingVersions')}</p>
  const result = query.isSuccess && actor ? query.data : null
  const versions =
    result &&
    result.session_id === session &&
    result.source_id === eventId &&
    result.turn_id === turn &&
    result.thread_id === thread
      ? result.versions.filter((row) => row.index === index)
      : []
  if (versions.length !== 1) return <p className="text-muted-foreground text-xs">{t('readonly')}</p>
  const [version] = versions
  return (
    <div className="space-y-1 text-xs">
      <p className="font-medium">{t('contentVersions')}</p>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-1">
        <dt>{t('before')}</dt>
        <dd className="font-mono break-all">{version.before ?? t('absent')}</dd>
        <dt>{t('after')}</dt>
        <dd className="font-mono break-all">{version.after ?? t('absent')}</dd>
      </dl>
      <p className="text-muted-foreground">{t('versionScope')}</p>
    </div>
  )
}

// 结果边栏里的「改动」：这段对话改了哪些文件、改了什么。
export function ChangesPanel({
  files,
  directory,
  onReturn,
  onSelect,
}: {
  files: FileChanges[]
  directory: string | null
  onReturn?: (id: string) => void
  onSelect?: (id: string, attempt?: string) => void
}) {
  const t = useTranslations('work')
  const tc = useTranslations('conversation')
  const [open, setOpen] = useState<string | null>(null)
  function select(source?: FileOrigin) {
    if (source)
      onSelect?.(
        source.request ? 'turn-' + source.request : 'change-' + source.eventId,
        source.opening ? (source.attempt ?? undefined) : undefined,
      )
  }
  return (
    <section aria-label={t('changes.title')}>
      <h2 className="flex items-baseline gap-2 text-sm font-medium">
        {t('changes.title')}
        {files.length > 0 ? (
          <span className="text-muted-foreground text-xs font-normal">
            {t('changes.files', { count: files.length })}
          </span>
        ) : null}
      </h2>
      {files.length === 0 ? (
        <p className="text-muted-foreground mt-2 text-[13px]">{t('changes.none')}</p>
      ) : (
        <ul className="mt-2 space-y-1">
          {files.map((file) => (
            <li key={file.path} className="text-[13px]">
              <button
                type="button"
                aria-expanded={open === file.path}
                onClick={() => {
                  setOpen(open === file.path ? null : file.path)
                  if (open !== file.path) select(file.diffs.at(-1)?.origin)
                }}
                title={open === file.path ? t('changes.hide') : t('changes.show')}
                className="hover:bg-muted flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left"
              >
                <span className="text-muted-foreground shrink-0">
                  {tc(`step.change.${file.how}`)}
                </span>
                <span className="min-w-0 flex-1 truncate font-mono">
                  {relativeTo(directory, file.path)}
                </span>
                <span className="shrink-0 font-mono tabular-nums">
                  <span className="text-green-700 dark:text-green-400">+{file.added}</span>{' '}
                  <span className="text-red-700 dark:text-red-400">−{file.removed}</span>
                </span>
              </button>
              {open === file.path ? (
                <div className="mt-1 space-y-1.5">
                  {file.diffs.map(({ diff, origin }, index) => (
                    <article
                      key={origin ? origin.eventId + ':' + origin.index : index}
                      onFocusCapture={() => select(origin)}
                      className="min-w-0 space-y-2 border-l pl-2"
                    >
                      {origin ? (
                        <div className="text-muted-foreground space-y-1 text-xs">
                          <p>
                            #{origin.cursor} · {new Date(origin.at).toLocaleString()}
                          </p>
                          {origin.turn ? (
                            <p className="break-all">{t('changes.turn', { id: origin.turn })}</p>
                          ) : null}
                          {origin.attempt ? (
                            <p className="break-all">
                              {t('changes.attempt', { id: origin.attempt })}
                            </p>
                          ) : null}
                        </div>
                      ) : null}
                      <DiffBlock diff={diff} />
                      {origin?.turn &&
                      origin.thread &&
                      ((origin.finished && origin.request) || origin.opening) ? (
                        <VersionPair origin={origin} />
                      ) : (
                        <p className="text-muted-foreground text-xs">{t('changes.readonly')}</p>
                      )}
                      <div className="flex flex-wrap items-center gap-3">
                        {onReturn && origin ? (
                          <button
                            type="button"
                            className="text-xs underline"
                            onClick={() =>
                              onReturn(
                                origin.request
                                  ? 'turn-' + origin.request
                                  : 'change-' + origin.eventId,
                              )
                            }
                          >
                            {t('changes.back')}
                          </button>
                        ) : null}
                        {origin?.task && origin.opening ? (
                          <ReportRuntimeIssue
                            task={origin.task}
                            event={origin.opening}
                            file={{ event: origin.eventId, index: origin.index }}
                          />
                        ) : origin?.request ? (
                          <ReportRuntimeIssue
                            request={origin.request}
                            file={
                              origin.thread && origin.turn && origin.finished
                                ? { event: origin.eventId, index: origin.index }
                                : undefined
                            }
                          />
                        ) : null}
                      </div>
                    </article>
                  ))}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <p className="text-muted-foreground mt-4 border-t pt-3 text-xs leading-5">
        {t('changes.note')}
      </p>
    </section>
  )
}
