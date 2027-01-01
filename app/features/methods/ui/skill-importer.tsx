'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'
import { selection, type Assignment } from '@/contracts/specialty'
import { RequestFailure } from '@/components/common/request-failure'
import { Button } from '@/components/ui/button'
import * as api from '@/lib/workbench/capabilities'
import { useWorkbench } from '@/lib/workbench/context'
import { WorkbenchError } from '@/lib/workbench/http'
import { methodSkillCenterKey } from '@/lib/workbench/method-skill-center'
import { useCheckResult } from './maintenance'
import { rejected, useCenterOperation } from './center-operation'
import { denied } from './resource-specialties'
import { SkillReview } from './skill-review'
import { SkillAdviceHistory } from './skill-suggestions'

type Source = 'repository' | 'file' | 'written'
type Candidate = api.SkillPage['candidates'][number]
type Props = {
  offers?: api.PlatformOffer[]
  update?: {
    pin: api.SkillHistory['pin']
    mode: Source
    offer?: api.PlatformOffer
    url?: string
    instructions?: string
  }
  options: api.DependencyOption[]
  scriptsEnabled: boolean
  handoff: string | null
  done: (result: api.SkillImportResult) => void
}
const input = 'mt-1 w-full min-w-0 rounded-lg border bg-background px-3 py-2 text-sm'

export function SkillImporter({ options, scriptsEnabled, handoff, done, update, offers }: Props) {
  const t = useTranslations('skillImport')
  const c = useTranslations('capabilities')
  const op = useCenterOperation('skill-import', handoff)
  const previewOp = useCenterOperation('skill-preview', handoff)
  const [choices, updateChoices] = useState(() => new Map<string, Assignment>())
  const { csrfToken } = useWorkbench()
  const client = useQueryClient()
  const check = useCheckResult(handoff)
  const [mode, choose] = useState<Source>(update?.mode ?? 'repository')
  const [guide, setGuide] = useState<api.PlatformOffer | undefined>(update?.offer)
  const [url, setUrl] = useState(update?.url ?? '')
  const [text, setText] = useState(update?.instructions ?? '')
  const [file, setFile] = useState<File>()
  const [page, setPage] = useState<api.SkillPage>()
  const [selected, select] = useState<Candidate>()
  const candidateKey = JSON.stringify([page?.preview_id, selected?.path, selected?.digest])
  const [search, type] = useState('')
  const [offset, move] = useState(0)
  const [fileError, invalid] = useState(false)
  const pending = useRef<string | null>(null)
  const sent = useRef(false)
  const creating = useRef<symbol | null>(null)
  const [busy, wait] = useState(false)
  const [failed, fail] = useState<unknown>()
  const [cancelError, notice] = useState(false)
  const panel = useRef<HTMLHeadingElement>(null)

  useEffect(
    () => () => {
      creating.current = null
      const id = pending.current
      pending.current = null
      if (id && !sent.current) void api.cancelPreview(id, csrfToken).catch(() => {})
    },
    [csrfToken],
  )

  async function installed(asset: api.SkillImportResult) {
    pending.current = null
    done(asset)
    await Promise.all([
      client.invalidateQueries({ queryKey: [...methodSkillCenterKey, op.owner, 'page'] }),
      client.invalidateQueries({ queryKey: ['capability-selection'] }),
    ])
  }
  const result = useMutation({
    mutationFn: api.skillImportReceipt,
    retry: false,
    onSuccess: (asset, id) => {
      op.clear(id)
      return installed(asset)
    },
    onError: check,
  })
  const save = useMutation({
    mutationFn: ({ id, body }: { id: string; body: api.SkillConfirmation }) =>
      op.run((operation) => api.confirmSkill(id, operation, body, csrfToken, handoff)),
    retry: false,
    onSuccess: installed,
    onError: (error) => {
      if (denied(error)) pending.current = null
      if (rejected(error)) sent.current = false
      if (error instanceof WorkbenchError && error.status === 409)
        void client.invalidateQueries({
          queryKey: [...methodSkillCenterKey, op.owner, 'specialties'],
        })
      check()
    },
  })

  function discard(next: Source) {
    if (sent.current || op.waiting) return
    creating.current = null
    const id = pending.current
    pending.current = null
    if (id) void api.cancelPreview(id, csrfToken).catch(() => notice(true))
    if (next !== mode) {
      setFile(undefined)
      setUrl('')
    }
    setGuide(update?.offer)
    setPage(undefined)
    updateChoices(new Map())
    select(undefined)
    choose(next)
    fail(undefined)
    if (!previewOp.busy) wait(false)
    invalid(false)
    type('')
    move(0)
    save.reset()
  }
  function show(data: api.SkillPage, at: number) {
    setPage(data)
    move(at)
    select(data.total === 1 ? data.candidates[0] : undefined)
    requestAnimationFrame(() => panel.current?.focus())
  }
  async function preview(published?: api.PlatformOffer) {
    if (pending.current || busy || creating.current || previewOp.busy) return
    const request = Symbol()
    creating.current = request
    wait(true)
    invalid(false)
    fail(undefined)
    try {
      let source: api.SkillSource
      setGuide(published)
      if (published)
        source = {
          kind: 'platform',
          slug: published.slug,
          release: published.release,
          sha256: published.sha256,
        }
      else if (mode === 'file') {
        if (!file) throw new Error('missing file')
        try {
          source = await api.readSkillUpload(file)
        } catch {
          if (creating.current === request) invalid(true)
          return
        }
      } else
        source =
          mode === 'written'
            ? { kind: 'written', content: text }
            : { kind: 'repository', url: url.trim() }
      if (creating.current !== request) return
      const data = await previewOp.run((id) => api.previewSkill(id, source, csrfToken, update?.pin))
      if (creating.current !== request) {
        void api.cancelPreview(data.preview_id, csrfToken).catch(() => notice(true))
        return
      }
      pending.current = data.preview_id
      show(data, 0)
    } catch (error) {
      if (creating.current === request) fail(error)
    } finally {
      if (!creating.current || creating.current === request) {
        creating.current = null
        wait(false)
      }
    }
  }
  const recover = useMutation({
    mutationFn: (id: string) => api.skillPage(id, '', 0),
    retry: false,
    onSuccess: (data) => {
      previewOp.clear(data.preview_id)
      pending.current = data.preview_id
      choose(
        data.kind === 'written' ? 'written' : data.kind === 'repository' ? 'repository' : 'file',
      )
      show(data, 0)
    },
  })
  async function find(at: number) {
    const id = pending.current
    if (!id || busy) return
    wait(true)
    fail(undefined)
    select(undefined)
    try {
      const data = await api.skillPage(id, search, at)
      if (pending.current === id) show(data, at)
    } catch (error) {
      if (pending.current === id) fail(error)
    } finally {
      if (pending.current === id) wait(false)
    }
  }
  if (denied(save.error) || denied(failed)) return <RequestFailure error={save.error ?? failed} />
  if (op.waiting)
    return (
      <div className="space-y-2 text-sm wrap-anywhere">
        <p role="status">{t('pending')}</p>
        <code>{op.waiting}</code>
        <Button disabled={result.isPending} onClick={() => result.mutate(op.waiting!)}>
          {t('check')}
        </Button>
        {result.isError && <p role="alert">{t('unconfirmed')}</p>}
      </div>
    )
  if (previewOp.waiting)
    return (
      <div className="space-y-2 text-sm wrap-anywhere">
        <p role="status">{t('pendingPreview')}</p>
        <code>{previewOp.waiting}</code>
        <Button disabled={recover.isPending} onClick={() => recover.mutate(previewOp.waiting!)}>
          {t('lookupPreview')}
        </Button>
        {recover.isError && <p role="alert">{t('previewUnconfirmed')}</p>}
      </div>
    )
  const locked = op.busy || save.isPending || busy || previewOp.busy
  const problem = failed instanceof WorkbenchError ? failed.code : null
  const hint =
    problem === 'skill_entry_missing'
      ? 'entry'
      : problem === 'skill_file_conflict'
        ? 'conflict'
        : problem === 'skill_repository_unavailable'
          ? 'unavailable'
          : failed instanceof WorkbenchError && [409, 422, 413].includes(failed.status ?? 0)
            ? guide
              ? 'platformChanged'
              : mode === 'repository'
                ? 'repositoryInvalid'
                : mode === 'file'
                  ? 'fileInvalid'
                  : 'writtenInvalid'
            : null
  return (
    <div className="min-w-0 space-y-4 text-sm [overflow-wrap:anywhere]">
      {!update?.offer && <SkillAdviceHistory />}
      <div className="flex flex-wrap gap-2">
        {!update?.offer &&
          (['repository', 'file', 'written'] as const)
            .filter((k) => !update || k === update.mode)
            .map((key) => (
              <Button
                type="button"
                key={key}
                disabled={locked}
                aria-pressed={key === mode}
                variant={key === mode ? 'default' : 'outline'}
                onClick={() => {
                  if (mode !== key) discard(key)
                }}
              >
                {t(key)}
              </Button>
            ))}
      </div>
      {cancelError && <p role="status">{t('expire')}</p>}
      {!page && (!update || update.offer) && !!offers?.length && (
        <section className="space-y-2">
          <h4 className="font-medium">{t('platform')}</h4>
          <p>{t('guidance')}</p>
          {(update?.offer ? [update.offer] : offers).map((o) => (
            <article key={o.slug} className="space-y-1 rounded-lg border p-3">
              <p className="font-medium">
                {o.name} · v{o.version}
              </p>
              <p>{o.description}</p>
              <p className="text-muted-foreground">{o.locations.map((k) => t(k)).join(' · ')}</p>
              <Button
                size="sm"
                disabled={locked}
                type="button"
                variant="outline"
                onClick={() => void preview(o)}
              >
                {t('previewGuide', { name: o.name })}
              </Button>
            </article>
          ))}
        </section>
      )}
      {!page ? (
        update?.offer ? null : (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault()
              void preview()
            }}
          >
            <fieldset key={mode} disabled={busy} className="min-w-0">
              {mode === 'repository' ? (
                <>
                  <label>
                    {c('repositoryUrl')}
                    <input
                      className={input}
                      required
                      type="url"
                      maxLength={1000}
                      value={url}
                      readOnly={!!update}
                      onChange={(e) => {
                        discard(mode)
                        setUrl(e.target.value)
                      }}
                    />
                  </label>
                  <p className="text-muted-foreground mt-1">{c('repositoryHint')}</p>
                </>
              ) : mode === 'file' ? (
                <>
                  <label>
                    {c('importFile')}
                    <input
                      type="file"
                      accept=".md,.zip,text/markdown,application/zip"
                      className={input}
                      onChange={(e) => {
                        discard(mode)
                        setFile(e.target.files?.[0])
                      }}
                    />
                  </label>
                  {file && <p>{file.name}</p>}
                </>
              ) : (
                <label>
                  {t('write')}
                  <textarea
                    className={input}
                    rows={8}
                    maxLength={65536}
                    required
                    value={text}
                    onChange={(e) => {
                      discard(mode)
                      setText(e.target.value)
                    }}
                  />
                </label>
              )}
            </fieldset>
            {fileError && <p role="alert">{c('fileError')}</p>}
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={
                  busy || (mode === 'file' && !file) || (mode === 'written' && !text.trim())
                }
                type="submit"
              >
                {busy ? c('checking') : c('previewSource')}
              </Button>
              {busy && (
                <Button type="button" variant="outline" onClick={() => discard(mode)}>
                  {t('cancel')}
                </Button>
              )}
            </div>
          </form>
        )
      ) : (
        <>
          <div className="space-y-2">
            <h3 className="font-medium" tabIndex={-1} ref={panel}>
              {c('chooseSkill')}
            </h3>
            {guide ? (
              <>
                <p>
                  {t('platform')} · {guide.name} · {t('publication', { release: guide.release })}
                </p>
                <p>{t('guidance')}</p>
              </>
            ) : (
              <p>{page.repository ?? file?.name ?? t('written')}</p>
            )}
            {page.commit && (
              <p>
                {t('commit')} <code>{page.commit}</code>
              </p>
            )}
            <Button disabled={locked} type="button" variant="outline" onClick={() => discard(mode)}>
              {t('back')}
            </Button>
          </div>
          {page.total > 1 && (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault()
                void find(0)
              }}
            >
              <label>
                {t('filter')}
                <input
                  maxLength={100}
                  disabled={locked}
                  className={input}
                  value={search}
                  onChange={(e) => type(e.target.value)}
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={locked}>
                  {t('find')}
                </Button>
                {offset > 0 && (
                  <Button
                    type="button"
                    disabled={locked}
                    variant="outline"
                    onClick={() => void find(offset - 5)}
                  >
                    {t('previous')}
                  </Button>
                )}
                {offset + page.candidates.length < page.count && (
                  <Button
                    type="button"
                    disabled={locked}
                    variant="outline"
                    onClick={() => void find(offset + 5)}
                  >
                    {t('next')}
                  </Button>
                )}
              </div>
            </form>
          )}
          {page.count === 0 && <p role="status">{t('noMatch')}</p>}
          <fieldset disabled={locked} className="space-y-2">
            {page.candidates.map((item) => (
              <label key={item.path} className="flex items-start gap-2 rounded-lg border p-2">
                <input
                  type="radio"
                  name="skill-candidate"
                  className="mt-1"
                  checked={selected?.path === item.path}
                  onChange={() => {
                    save.reset()
                    select(item)
                  }}
                />
                <span>
                  {item.name ?? t('unnamed')} · {item.path || '/'} ·{' '}
                  {c('packageFiles', { count: item.files.length })}
                  <span className="text-muted-foreground block">{item.description}</span>
                </span>
              </label>
            ))}
          </fieldset>
          {selected && (
            <SkillReview
              key={candidateKey}
              assignment={choices.get(candidateKey) ?? selection(null)}
              choose={(next) => updateChoices((old) => new Map(old).set(candidateKey, next))}
              item={selected}
              page={page}
              options={options}
              scriptsEnabled={scriptsEnabled}
              locked={locked}
              confirm={(body) => {
                if (!sent.current && pending.current === page.preview_id) {
                  sent.current = true
                  save.mutate({ body, id: page.preview_id })
                }
              }}
            />
          )}
          {save.isError && <RequestFailure error={save.error} retry={() => discard(mode)} />}
        </>
      )}
      {hint ? <p role="alert">{t(hint)}</p> : failed != null && <RequestFailure error={failed} />}
    </div>
  )
}
