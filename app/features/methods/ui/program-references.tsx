'use client'

import Link from 'next/link'
import { ProgramUse } from '@/components/workbench/skill-programs'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { CrossAppLink } from '@/components/common/cross-app-link'
import { Button } from '@/components/ui/button'
import { useWorkbench } from '@/lib/workbench/context'
import { methodSkillCenterKey } from '@/lib/workbench/method-skill-center'
import {
  programReferences,
  draftReferences,
  type ProgramReference,
} from '@/lib/workbench/program-references'
import { conversationRoute } from '@/lib/workbench/routes'
import type { ProgramListing } from '@/lib/program-editor/sources'

type Props = { source: ProgramListing; versions: ProgramListing[] }

export function ProgramReferences(props: Props) {
  const [open, set] = useState(false)
  const t = useTranslations('directRegistry.references')
  return (
    <section className="space-y-2">
      <Button
        className="min-h-11"
        variant="outline"
        aria-expanded={open}
        onClick={() => set(!open)}
      >
        {t('show', { version: props.source.version })}
      </Button>
      {open && <References {...props} />}
    </section>
  )
}

type ReferenceLink = { source: ProgramListing; candidate: ProgramListing | null }

function WorkshopLinks({
  values,
  candidate,
}: {
  values: Record<string, string>
  candidate: ProgramListing | null
}) {
  const t = useTranslations('directRegistry.references')
  return (
    <div className="flex flex-wrap gap-2">
      <CrossAppLink
        to="knowlab.studioDraft"
        values={values}
        className="inline-flex min-h-11 items-center underline"
        fallback={<span>{t('noLink')}</span>}
      >
        {values.frozen ? t('reviewFrozen') : t('review')}
      </CrossAppLink>
      {candidate && (
        <CrossAppLink
          to="knowlab.studioDraft"
          values={{ ...values, candidate: String(candidate.version) }}
          className="inline-flex min-h-11 items-center underline"
        >
          {t('try', { version: candidate.version })}
        </CrossAppLink>
      )}
    </div>
  )
}

function Heading({ item, source, candidate }: { item: ProgramReference } & ReferenceLink) {
  const t = useTranslations('directRegistry.references')
  const { locale } = useWorkbench()
  const title = item.title || item.id.slice(0, 8)
  return (
    <li className="space-y-1 py-2">
      <p>
        {t(item.kind)} ·{' '}
        {item.session_kind ? (
          <Link
            href={conversationRoute(locale, {
              id: item.id,
              kind: item.session_kind,
              project_id: item.project_id,
            })}
            className="underline"
          >
            {title}
          </Link>
        ) : (
          <strong>{title}</strong>
        )}
        {item.version && ' · v' + item.version} · {item.id.slice(0, 8)}
      </p>
      {item.kind === 'tool' && item.version && (
        <WorkshopLinks
          candidate={candidate}
          values={{
            method: item.id,
            program: source.source_id,
            bound: String(source.version),
            frozen: item.version,
          }}
        />
      )}
      {item.skill_uses.map((use) => (
        <ProgramUse key={JSON.stringify(use)} use={use} />
      ))}
      {item.program_scope && <p>{t(item.program_scope === 'turn' ? 'turn' : 'sessionPick')}</p>}
      {item.via_kind && (
        <p>
          {t('via')} {t(item.via_kind)} · {item.via} · v{item.via_version} ·{' '}
          {item.via_id?.slice(0, 8)}
        </p>
      )}
      {item.defaults.length > 0 && (
        <p>
          {t('defaults')} {item.defaults.map((v) => t(v)).join(' / ')}
        </p>
      )}
    </li>
  )
}

function References({ source, versions }: Props) {
  const { user } = useWorkbench()
  const t = useTranslations('directRegistry.references')
  const c = useTranslations('methodSkillCenter')
  const [position, move] = useState<{ page: number; revision?: string }>({ page: 1 })
  const [after, advance] = useState<string | null>(null)
  const [trial, select] = useState('')
  const key = [
    ...methodSkillCenterKey,
    'references',
    user?.actorId,
    source.source_id,
    source.version,
    source.digest,
    source.state,
  ]
  const local = useQuery({
    queryKey: [...key, 'local', position],
    queryFn: () => programReferences(source, position.page, position.revision),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: 'always',
  })
  const drafts = useQuery({
    queryKey: [...key, 'drafts', after],
    queryFn: () => draftReferences(source, after),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: 'always',
  })
  const candidates = versions.filter(
    (v) => v.version > source.version && v.state === 'active' && v.program_contract,
  )
  const candidate =
    candidates.find((v) => String(v.version) === trial) ??
    (candidates.length === 1 ? candidates[0] : null)
  const button = 'min-h-11 px-3 underline'
  function refresh() {
    if (after) advance(null)
    else void drafts.refetch()
    if (position.page !== 1) move({ page: 1 })
    else void local.refetch()
  }
  return (
    <div className="min-w-0 space-y-3 rounded border p-3 text-sm [overflow-wrap:anywhere]">
      <p>{t('scope')}</p>
      <Button
        className="min-h-11"
        variant="outline"
        onClick={refresh}
        disabled={local.isFetching || drafts.isFetching}
      >
        {t('refresh')}
      </Button>
      {candidates.length > 1 &&
        (!!drafts.data?.items.length || local.data?.items.some((r) => r.kind === 'tool')) && (
          <label className="block">
            {t('tryVersion')}
            <select
              className="bg-background block min-h-11 w-full max-w-full rounded border px-2"
              value={candidate ? String(candidate.version) : ''}
              onChange={(e) => select(e.target.value)}
            >
              <option value="">{t('pick')}</option>
              {candidates.map((v) => (
                <option key={v.version} value={v.version}>
                  v{v.version} · {v.name}
                </option>
              ))}
            </select>
          </label>
        )}
      <h4 className="font-semibold">{t('drafts')}</h4>
      {drafts.isFetching ? (
        <p role="status">{c('loading')}</p>
      ) : drafts.isError || !drafts.data ? (
        <p role="alert">{t('draftsUnknown')}</p>
      ) : (
        <>
          {!drafts.data.items.length && <p>{after ? t('end') : t('emptyDrafts')}</p>}

          <ul className="divide-y">
            {drafts.data.items.map((d) => {
              const values = {
                method: d.method_id,
                program: source.source_id,
                bound: String(source.version),
                draft_revision: String(d.revision),
              }
              return (
                <li key={d.method_id} className="py-2">
                  <strong>{d.title || d.method_id.slice(0, 8)}</strong> ·{' '}
                  {t('revision', { revision: d.revision })} · {d.method_id.slice(0, 8)}
                  <WorkshopLinks values={values} candidate={candidate} />
                </li>
              )
            })}
          </ul>
          {drafts.data.after && (
            <button className={button} onClick={() => advance(drafts.data!.after)}>
              {t('moreDrafts')}
            </button>
          )}
        </>
      )}
      <h4 className="font-semibold">{t('local')}</h4>
      {local.isFetching ? (
        <p role="status">{c('loading')}</p>
      ) : local.isError || !local.data ? (
        <p role="alert">{t('unknown')}</p>
      ) : (
        <>
          {local.data.presets.length > 0 && (
            <p>{t('preset', { scenes: local.data.presets.map((v) => t(v)).join(' / ') })}</p>
          )}
          {!local.data.total && !local.data.presets.length && <p>{t('empty')}</p>}
          <ul className="divide-y">
            {local.data.items.map((r) => (
              <Heading
                key={[r.kind, r.id, r.version, r.via_kind, r.via_id, r.via_version].join('/')}
                item={r}
                source={source}
                candidate={candidate}
              />
            ))}
          </ul>
          {local.data.total > 12 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                className={button}
                disabled={position.page === 1}
                onClick={() => move({ page: position.page - 1, revision: local.data!.revision })}
              >
                {c('previousPage')}
              </button>
              {position.page} / {Math.ceil(local.data.total / 12)}
              <button
                className={button}
                disabled={position.page * 12 >= local.data.total}
                onClick={() => move({ page: position.page + 1, revision: local.data!.revision })}
              >
                {c('nextPage')}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
