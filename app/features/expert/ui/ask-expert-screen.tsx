'use client'

import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { settingsFrom } from '@/lib/workbench/settings-return'
import { RequestFailure } from '@/components/common/request-failure'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { ConnectComputerLink } from '@/components/workbench/connect-computer'
import { useWorkbench } from '@/lib/workbench/context'
import {
  useConversations,
  useMachines,
  useProjectDetail,
  useSandboxes,
} from '@/lib/workbench/queries'
import { sourceMaterials, type SourceMaterial } from '@/lib/workbench/start-formal-match'
import { conversationRoute, routes } from '@/lib/workbench/routes'
import { cn } from '@/lib/utils'
import { useSaid } from '../api/desk'
import { useIntakeDraft } from '../model/intake-draft'
import { findBlocker } from '../model/ask'
import { FormalExpertIntake } from './formal-expert-intake'

function sameVersion(a: SourceMaterial, b: SourceMaterial) {
  return a.material_id === b.material_id && a.version_no === b.version_no && a.sha256 === b.sha256
}

const label = 'text-muted-foreground mb-1.5 text-xs font-medium'
export function AskExpertScreen({
  project: projectId,
  from,
}: {
  project: string
  from: string | null
}) {
  const t = useTranslations('askExpert')
  const home = useTranslations('home')
  const { locale } = useWorkbench()
  const search = useSearchParams()
  const back =
    routes.askExpert(locale, projectId) + (search.toString() ? '?' + search.toString() : '')
  const project = useProjectDetail(projectId)
  const machines = useMachines(5000)
  const sandboxes = useSandboxes()
  const said = useSaid(from)
  const origin = useConversations().data?.find((row) => row.id === from)
  const eventId = said.data?.eventId
  const draft = useIntakeDraft(projectId, from, eventId)
  const { browse, typed, items: chosen } = draft
  const library = useQuery({
    queryKey: ['workbench', 'expert-materials', projectId, from, eventId],
    enabled: browse && !!from && !!eventId && !draft.changed && !said.isError,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: () => sourceMaterials(projectId, from!, eventId!),
  })
  const source =
    from && eventId
      ? { source_session: from, source_event: eventId, source_materials: chosen }
      : null
  const stale = chosen.some((row) => !library.data?.materials.some((pin) => sameVersion(row, pin)))
  const [restored, setRestored] = useState<string | null>(null)
  const question = typed ?? restored ?? (from ? said.data?.last : null) ?? ''

  if (project.isError || project.data?.project.archived)
    return (
      <section className="space-y-2 p-6">
        {project.isError ? (
          <RequestFailure error={project.error} retry={() => void project.refetch()} />
        ) : (
          <p role="alert">{home('blocker.missingProject')}</p>
        )}
        <Link className="underline" href={routes.projects(locale)}>
          {home('project.return')}
        </Link>
      </section>
    )
  const findBlocked = findBlocker({
    question,
    project: project.data,
    sandboxes: sandboxes.data?.length,
    machines: machines.data,
  })
  return (
    <div className="h-full overflow-y-auto">
      <section className="mx-auto max-w-3xl space-y-4 px-6 py-8">
        <h1 className="text-xl font-semibold">{t('title')}</h1>
        {from && (
          <div className="space-y-2 text-sm">
            <p>{t('sourcePreview')}</p>
            <Link
              className="underline"
              href={origin ? conversationRoute(locale, origin) : routes.chat(locale, from)}
            >
              {t('backToSource')}
            </Link>
            {said.isPending ? (
              <p role="status">{t('checking')}</p>
            ) : said.isError || !eventId ? (
              <div role="alert">
                {t('missingSource')}{' '}
                <Link className="underline" href={routes.askExpert(locale, projectId)}>
                  {t('independent')}
                </Link>
              </div>
            ) : null}
          </div>
        )}
        <label htmlFor="ask-question" className={cn(label, 'block')}>
          {t('question')}
        </label>
        <Textarea
          id="ask-question"
          rows={4}
          value={question}
          onChange={(event) => draft.edit({ typed: event.target.value })}
          className="min-h-24"
        />
        {source && !said.isError && draft.changed && (
          <div role="alert">
            {t('sourceChanged')}
            <Button variant="outline" onClick={draft.acceptLatest}>
              {t('acceptLatest')}
            </Button>
          </div>
        )}
        {source && !said.isError && !draft.changed && (
          <fieldset className="space-y-2 text-sm">
            <legend className={label}>{t('materialSelection')}</legend>
            {!browse ? (
              <Button variant="outline" size="sm" onClick={() => draft.edit({ browse: true })}>
                {t('browse')}
              </Button>
            ) : library.isError ? (
              <p role="alert">
                {t('libraryError')}{' '}
                <button className="underline" onClick={() => void library.refetch()}>
                  {t('retry')}
                </button>
              </p>
            ) : library.isPending ? (
              <p role="status">{t('checking')}</p>
            ) : library.data.materials.length === 0 ? (
              <p>{t('emptyLibrary')}</p>
            ) : (
              <ul className="max-h-56 space-y-2 overflow-auto">
                {library.data.materials.map(({ name, ...pin }) => {
                  const selected = chosen.some((row) => sameVersion(row, pin))
                  return (
                    <li key={pin.material_id}>
                      <label className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          className="mt-1 shrink-0"
                          checked={selected}
                          disabled={!selected && chosen.length >= 64}
                          onChange={(e) => {
                            const others = chosen.filter(
                              (row) => row.material_id !== pin.material_id,
                            )
                            draft.edit({
                              items: e.target.checked ? [...others, pin] : others,
                            })
                          }}
                        />
                        <span className="min-w-0 break-all">
                          {name} · v{pin.version_no} · {pin.sha256.slice(0, 12)}
                        </span>
                      </label>
                    </li>
                  )
                })}
              </ul>
            )}
            {stale && library.isSuccess && <p role="alert">{t('selectionChanged')}</p>}
            <p className="text-muted-foreground">{t('selected', { count: chosen.length })}</p>
            {chosen.length > 0 && (
              <button className="underline" onClick={() => draft.edit({ items: [] })}>
                {t('clear')}
              </button>
            )}
          </fieldset>
        )}
        <p id="ask-find-reason" role="status" tabIndex={-1} className="mb-2 text-sm">
          {findBlocked === 'needDirectory' ? (
            <>
              {home('blocker.needDirectory')}
              <Link href={routes.project(locale, projectId)} className="ml-2 underline">
                {home('project.prepare')}
              </Link>
            </>
          ) : findBlocked ? (
            t(`blocker.${findBlocked}`)
          ) : null}
          {findBlocked === 'noMachine' || findBlocked === 'offline' ? (
            <ConnectComputerLink className="ml-2" />
          ) : null}
          {findBlocked === 'noSandbox' ? (
            <Link href={settingsFrom(locale, back)} className="ml-2 underline">
              {t('toSettings')}
            </Link>
          ) : null}
        </p>

        <FormalExpertIntake
          blocked={
            draft.changed ||
            stale ||
            !project.data ||
            findBlocked !== null ||
            (!!from && (!source || said.isError || said.isFetching)) ||
            (chosen.length > 0 && (library.isError || library.isFetching))
          }
          key={projectId + (from ?? '')}
          from={source}
          project={projectId}
          question={question}
          clarificationDraft={draft.clarification}
          onSubmitted={(question) => {
            draft.clearIfUnchanged()
            setRestored(question)
          }}
          onRestore={typed === null ? setRestored : undefined}
        />
      </section>
    </div>
  )
}
