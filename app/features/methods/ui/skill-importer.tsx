'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'
import { RequestFailure } from '@/components/common/request-failure'
import { Button } from '@/components/ui/button'
import * as api from '@/lib/workbench/capabilities'
import { useWorkbench } from '@/lib/workbench/context'
import { WorkbenchError } from '@/lib/workbench/http'
import { methodSkillCenterKey } from '@/lib/workbench/method-skill-center'
import { useCheckResult } from './maintenance'
import { useImportOperation } from './import-operation'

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
  done: (id: string) => void
}
const input = 'mt-1 w-full min-w-0 rounded-lg border bg-background px-3 py-2 text-sm'
const identity = (item: api.ToolRequirement) => JSON.stringify([item.url, item.name])

export function SkillImporter({ options, scriptsEnabled, handoff, done, update, offers }: Props) {
  const t = useTranslations('skillImport')
  const c = useTranslations('capabilities')
  const op = useImportOperation('skill-import', handoff)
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
  const [search, type] = useState('')
  const [offset, move] = useState(0)
  const [fileError, invalid] = useState(false)
  const pending = useRef<string | null>(null)
  const sent = useRef(false)
  const [busy, wait] = useState(false)
  const [failed, fail] = useState<unknown>()
  const [cancelError, notice] = useState(false)
  const panel = useRef<HTMLHeadingElement>(null)

  useEffect(
    () => () => {
      const id = pending.current
      pending.current = null
      if (id && !sent.current) void api.cancelPreview(id, csrfToken).catch(() => {})
    },
    [csrfToken],
  )

  async function installed(asset: api.Asset) {
    pending.current = null
    done(asset.id)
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
    onError: () => {
      sent.current = false
      check()
    },
  })

  function discard(next: Source) {
    if (sent.current || op.waiting) return
    const id = pending.current
    pending.current = null
    if (id) void api.cancelPreview(id, csrfToken).catch(() => notice(true))
    if (next !== mode) {
      setFile(undefined)
      setUrl('')
    }
    setGuide(update?.offer)
    setPage(undefined)
    select(undefined)
    choose(next)
    fail(undefined)
    wait(false)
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
    if (pending.current || busy) return
    const id = crypto.randomUUID()
    pending.current = id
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
          if (pending.current === id) {
            invalid(true)
            pending.current = null
            wait(false)
          }
          return
        }
      } else
        source =
          mode === 'written'
            ? { kind: 'written', content: text }
            : { kind: 'repository', url: url.trim() }
      if (pending.current !== id) return
      const data = await api.previewSkill(id, source, csrfToken, update?.pin)
      if (pending.current !== id) return
      if (data.preview_id !== id || data.kind !== source.kind) throw new Error('unexpected preview')
      show(data, 0)
    } catch (error) {
      if (pending.current === id) {
        discard(mode)
        fail(error)
      }
    } finally {
      if (pending.current === id) {
        wait(false)
      }
    }
  }
  async function find(at: number) {
    const id = pending.current
    if (!id || busy) return
    wait(true)
    fail(undefined)
    select(undefined)
    try {
      const data = await api.skillPage(id, search, at)
      if (pending.current === id && data.preview_id === id) show(data, at)
    } catch (error) {
      if (pending.current === id) fail(error)
    } finally {
      if (pending.current === id) wait(false)
    }
  }
  if (op.waiting)
    return (
      <div className="space-y-2 text-sm">
        <p role="status">{t('pending')}</p>
        <Button disabled={result.isPending} onClick={() => result.mutate(op.waiting!)}>
          {t('check')}
        </Button>
        {result.isError && <p role="alert">{t('unconfirmed')}</p>}
      </div>
    )
  const locked = op.busy || save.isPending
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
                disabled={locked || busy}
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
            <fieldset disabled={busy} className="min-w-0">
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
                  disabled={locked || busy}
                  className={input}
                  value={search}
                  onChange={(e) => type(e.target.value)}
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={locked || busy}>
                  {t('find')}
                </Button>
                {offset > 0 && (
                  <Button
                    type="button"
                    disabled={locked || busy}
                    variant="outline"
                    onClick={() => void find(offset - 5)}
                  >
                    {t('previous')}
                  </Button>
                )}
                {offset + page.candidates.length < page.count && (
                  <Button
                    type="button"
                    disabled={locked || busy}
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
          <fieldset disabled={busy || locked} className="space-y-2">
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
            <Review
              key={selected.path}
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

function Review({
  item,
  page,
  options,
  scriptsEnabled,
  locked,
  confirm,
}: {
  item: Candidate
  page: api.SkillPage
  options: api.DependencyOption[]
  scriptsEnabled: boolean
  locked: boolean
  confirm: (body: api.SkillConfirmation) => void
}) {
  const c = useTranslations('capabilities')
  const t = useTranslations('skillImport')
  const [additional, set] = useState<string[]>([])
  const declared = item.requirements
  const choices =
    page.kind === 'platform'
      ? []
      : options.filter((o) => !declared.some((r) => identity(r) === identity(o)))
  const extra = choices.filter((o) => additional.includes(identity(o)))
  const version = item.version ?? page.commit
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (locked || item.nested.length || extra.length !== additional.length) return
        const form = new FormData(e.currentTarget)
        const missing = (key: string) => String(form.get(key) ?? '').trim()
        confirm({
          kind: page.kind,
          switch: item.comparison?.switch,
          path: item.path,
          digest: item.digest,
          ...(!item.name && { name: missing('name') }),
          ...(!item.description && { description: missing('description') }),
          ...(!version && { version: missing('version') }),
          tool_requirements: [...declared, ...extra.map(({ url, name }) => ({ url, name }))],
        })
      }}
    >
      {item.comparison && (
        <Difference
          current={item.comparison.current}
          candidate={{ ...item, version: version ?? '' }}
        />
      )}
      <details open>
        <summary className="cursor-pointer">{c('previewInstructions')}</summary>
        <pre
          dir="auto"
          className="bg-muted my-2 max-h-60 overflow-y-auto rounded-md p-3 text-sm [overflow-wrap:anywhere] whitespace-pre-wrap"
        >
          {item.instructions}
        </pre>
      </details>
      <details>
        <summary className="cursor-pointer">
          {c('packageFiles', { count: item.files.length })}
        </summary>
        <ul className="space-y-2">
          {item.files.map((f) => (
            <li key={f.path}>
              {f.path} · {f.size} B<code className="block text-xs">{f.sha256}</code>
            </li>
          ))}
        </ul>
      </details>
      <p className="text-muted-foreground text-xs">
        {t('digest')} <code>{item.digest}</code>
      </p>
      {item.scripts.length > 0 && (
        <div className="rounded-lg border p-3">
          <p>{t('scripts')}</p>
          <ul>
            {item.scripts.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
          <p>{c(scriptsEnabled ? 'scriptsSupported' : 'scriptsNotSupported')}</p>
        </div>
      )}
      {item.nested.length > 0 ? (
        <div role="alert" className="space-y-1 rounded-lg border p-3">
          <p>{t('nested')}</p>
          {item.nested.map((path) => (
            <p key={path}>{path}</p>
          ))}
        </div>
      ) : (
        <fieldset className="min-w-0 space-y-3" disabled={locked}>
          {!item.name && (
            <label className="block">
              {t('name')}
              <input required maxLength={100} name="name" className={input} />
            </label>
          )}
          {!item.description && (
            <label className="block">
              {c('description')}
              <textarea required maxLength={1000} name="description" rows={2} className={input} />
            </label>
          )}
          {version ? (
            <p>
              {c('version')} · {version}
            </p>
          ) : (
            <label className="block">
              {c('version')}
              <input required name="version" maxLength={50} className={input} />
            </label>
          )}
          <h4 className="font-medium">{c('manageDependencies')}</h4>
          <p>{c('dependencyDeclarationHint')}</p>
          {declared.map((r) => (
            <p key={identity(r)}>
              {r.name} · {r.url} ·{' '}
              {t(options.some((o) => identity(o) === identity(r)) ? 'known' : 'missing')}
            </p>
          ))}
          {choices.map((tool) => (
            <label key={identity(tool)} className="flex items-start gap-2">
              <input
                type="checkbox"
                className="mt-1"
                checked={additional.includes(identity(tool))}
                onChange={(e) =>
                  set(
                    e.target.checked
                      ? [...additional, identity(tool)]
                      : additional.filter((k) => k !== identity(tool)),
                  )
                }
              />
              <span>
                {tool.service} · {tool.name}
                <small className="text-muted-foreground block">{tool.url}</small>
              </span>
            </label>
          ))}
          <p>{t('scope')}</p>
          {page.kind === 'repository' && !item.comparison && <p>{t('tracking')}</p>}
          <Button
            disabled={
              locked || extra.length !== additional.length || declared.length + extra.length > 30
            }
            type="submit"
          >
            {locked ? c('installing') : item.comparison ? t('switch') : t('confirm')}
          </Button>
        </fieldset>
      )}
    </form>
  )
}

export function Difference({
  current,
  candidate,
}: {
  current: api.Edition
  candidate: Pick<Candidate, 'files' | 'requirements' | 'scripts' | 'version' | 'description'>
}) {
  const t = useTranslations('skillVersions')
  const before = new Map(current.files.map((f) => [f.path, f.sha256]))
  const after = new Map(candidate.files.map((f) => [f.path, f.sha256]))
  const files = [...new Set([...before.keys(), ...after.keys()])].filter(
    (k) => before.get(k) !== after.get(k),
  )
  const added = candidate.requirements.filter(
    (r) => !current.tools.some((a) => identity(r) === identity(a)),
  )
  const removed = current.tools.filter(
    (r) => !candidate.requirements.some((a) => identity(r) === identity(a)),
  )
  return (
    <section className="bg-muted space-y-2 rounded-lg p-3 text-sm [overflow-wrap:anywhere]">
      <h4 className="font-medium">
        {t('compare', { before: current.version, after: candidate.version || t('missing') })}
      </h4>
      <p>
        {current.description} → {candidate.description || t('missing')}
      </p>
      {current.source && (
        <p>
          {current.source.repository}/{current.source.path} · {current.source.commit}
        </p>
      )}
      {added.map((r) => (
        <p key={identity(r)}>
          {t('added')} {r.name} · {r.url}
        </p>
      ))}
      {removed.map((r) => (
        <p key={identity(r)}>
          {t('removed')} {r.name} · {r.url}
        </p>
      ))}
      {candidate.scripts
        .filter((k) => files.includes(k))
        .map((k) => (
          <p key={k}>
            {t('script')} {k}
          </p>
        ))}
      <p>{t('boundary')}</p>
      <details>
        <summary className="cursor-pointer">{t('files', { count: files.length })}</summary>
        {files.map((k) => (
          <p key={k}>
            {!before.has(k) ? '+' : !after.has(k) ? '−' : 'Δ'} {k}
            <small className="block font-mono">
              {before.get(k) ?? '—'} → {after.get(k) ?? '—'}
            </small>
          </p>
        ))}
      </details>
    </section>
  )
}
