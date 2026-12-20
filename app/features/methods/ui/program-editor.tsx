'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { useWorkbench } from '@/lib/workbench/context'
import { programEnvironment, type DirectSource } from '@/lib/workbench/method-skill-center'
import { type ProgramDraft } from '@/lib/workbench/program-drafts'
import { DraftDiff, DraftShelf, VersionReview } from './program-draft-review'
import { useProgramDraft, type ProgramRevision } from './use-program-draft'

const maxSourceBytes = 256 * 1024
function closedObjectSchema(text: string) {
  try {
    const schema = JSON.parse(text)
    return schema?.type === 'object' && schema.additionalProperties === false
  } catch {
    return false
  }
}
function pythonEntry(path: string) {
  const parts = path.split('/')
  return (
    path.length <= 200 &&
    !/[:\\]/.test(path) &&
    !Array.from(path).some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127) &&
    parts.every((part) => !!part && part !== '.' && part !== '..') &&
    /^.+\.py$/.test(parts.at(-1) ?? '')
  )
}
function pins(text: string) {
  return text
    .split('\n')
    .map((item) => item.trim())
    .filter(Boolean)
}

type Props = {
  source?: ProgramRevision
  saved: (row: DirectSource) => void
  cancel: () => void
}
export function ProgramEditor(props: Props) {
  const { user } = useWorkbench()
  const [draft, open] = useState<ProgramDraft>()
  return (
    <Editor
      key={[user?.actorId, draft?.draft_id].join('/')}
      {...props}
      initial={draft}
      open={open}
    />
  )
}

function Editor({
  source,
  saved,
  cancel,
  initial,
  open,
}: Props & { initial?: ProgramDraft; open: (draft: ProgramDraft) => void }) {
  const t = useTranslations('directRegistry')
  const [fileError, setFileError] = useState(false)
  const [loadingFile, setLoadingFile] = useState(false)
  const [confirm, discard] = useState(false)
  const draft = useProgramDraft(source, initial, saved, cancel)
  const {
    fields: edit,
    update: setEdit,
    base,
    dirty,
    busy,
    error,
    moved,
    origin,
    remote,
    oversized: contentTooLarge,
  } = draft
  const version = (origin?.version ?? 0) + 1
  const validEntry = pythonEntry(edit.entrypoint_path)
  const validVersion = programEnvironment.shape.version.safeParse(edit.python_version).success
  const validDependencies = programEnvironment.shape.dependencies.safeParse(
    pins(edit.dependencies),
  ).success
  const validSchemas =
    closedObjectSchema(edit.input_schema) && closedObjectSchema(edit.output_schema)

  const complete =
    !!edit.name.trim() &&
    !!edit.content.trim() &&
    !!edit.purpose.trim() &&
    validEntry &&
    validVersion &&
    validDependencies &&
    validSchemas &&
    !contentTooLarge
  const canSave =
    complete && !fileError && !loadingFile && !busy && !error && !remote && !moved && !confirm
  const status = busy
    ? 'saving'
    : error === 'unsaved'
      ? 'unsaved'
      : dirty
        ? 'editing'
        : base
          ? !validEntry
            ? 'entry'
            : complete
              ? 'saved'
              : 'incomplete'
          : 'empty'
  return (
    <>
      {!source && !initial && !base && !dirty && !loadingFile && !busy && (
        <DraftShelf open={open} saved={saved} />
      )}
      <form
        className="min-w-0 space-y-3 rounded-lg border p-4 [overflow-wrap:anywhere]"
        onSubmit={(e) => {
          e.preventDefault()
          if (canSave) void draft.flush('register')
        }}
      >
        <div className="space-y-1 text-sm">
          <p role="status">
            {t('draft.' + status)}
            {base ? ' · ' + t('draft.revision', { revision: base.revision }) : ''}
          </p>
          {origin && <p>{t('draft.from', { version: origin.version })}</p>}
          <p>{t('draft.private')}</p>
        </div>
        {remote && (
          <div role="alert" className="space-y-2 rounded border p-3">
            <p>{t(remote.fields ? 'draft.conflict' : 'draft.closed')}</p>
            {remote.fields ? (
              <>
                <DraftDiff mine={edit} theirs={remote.fields} />
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" onClick={() => draft.reconcile('remote')}>
                    {t('draft.loadOther')}
                  </Button>
                  <Button type="button" variant="outline" onClick={() => draft.reconcile('mine')}>
                    {t('draft.keepMine')}
                  </Button>
                </div>
              </>
            ) : (
              <Button type="button" onClick={() => (remote.saved ? saved(remote.saved) : cancel())}>
                {t('draft.return')}
              </Button>
            )}
          </div>
        )}
        {origin && !remote && (
          <VersionReview
            target={moved && base?.latest ? base.latest : origin}
            mine={edit}
            accept={moved ? draft.rebase : undefined}
          />
        )}
        {error && (
          <div role="alert" className="space-y-1">
            <p>{t(error === 'rejected' ? 'invalidContract' : 'draft.' + error)}</p>
            {error === 'unknown' && (
              <Button type="button" variant="outline" onClick={() => void draft.resolve()}>
                {t('draft.check')}
              </Button>
            )}
            {error === 'unsaved' && (
              <Button type="button" variant="outline" onClick={() => void draft.flush('save')}>
                {t('draft.save')}
              </Button>
            )}
          </div>
        )}
        <fieldset
          disabled={draft.locked || loadingFile || !!remote || confirm}
          className="grid min-w-0 grid-cols-1 gap-3"
        >
          <label>
            {t('name')}{' '}
            <input
              required
              maxLength={200}
              className="min-h-11 w-full min-w-0 rounded border p-2"
              value={edit.name}
              onChange={(e) => setEdit({ ...edit, name: e.target.value })}
            />
          </label>
          <label>
            {t('file')}{' '}
            <input
              type="file"
              className="min-h-11 max-w-full"
              onChange={async (e) => {
                const file = e.target.files?.[0]
                if (!file) return
                e.target.value = ''
                setLoadingFile(true)
                try {
                  if (file.size > maxSourceBytes) throw new RangeError()
                  const content = new TextDecoder('utf-8', {
                    fatal: true,
                    ignoreBOM: true,
                  }).decode(await file.arrayBuffer())
                  setEdit({
                    ...edit,
                    content,
                    name: edit.name || file.name,
                    entrypoint_path:
                      edit.entrypoint_path || (pythonEntry(file.name) ? file.name : ''),
                  })
                  setFileError(false)
                } catch {
                  setFileError(true)
                } finally {
                  setLoadingFile(false)
                }
              }}
            />
          </label>
          <label>
            {t('content')}{' '}
            <textarea
              required
              rows={9}
              className="block w-full rounded border p-2 font-mono"
              value={edit.content}
              onChange={(e) => {
                setFileError(false)
                setEdit({ ...edit, content: e.target.value })
              }}
            />
          </label>
          <label>
            {t('purpose')}{' '}
            <textarea
              required
              maxLength={1000}
              className="block w-full rounded border p-2"
              value={edit.purpose}
              onChange={(e) => setEdit({ ...edit, purpose: e.target.value })}
            />
          </label>
          <label>
            {t('inputSchema')}{' '}
            <textarea
              required
              maxLength={65536}
              rows={7}
              className="block w-full rounded border p-2 font-mono text-sm"
              value={edit.input_schema}
              onChange={(e) => setEdit({ ...edit, input_schema: e.target.value })}
            />
          </label>
          <label>
            {t('outputSchema')}{' '}
            <textarea
              required
              maxLength={65536}
              rows={6}
              className="block w-full rounded border p-2 font-mono text-sm"
              value={edit.output_schema}
              onChange={(e) => setEdit({ ...edit, output_schema: e.target.value })}
            />
          </label>
          <label>
            {t('entrypoint')}{' '}
            <input
              required
              maxLength={200}
              className="min-h-11 w-full min-w-0 rounded border p-2"
              value={edit.entrypoint_path}
              onChange={(e) => setEdit({ ...edit, entrypoint_path: e.target.value })}
            />
          </label>
          <label>
            {t('pythonVersion')}{' '}
            <input
              required
              className="min-h-11 w-full min-w-0 rounded border p-2"
              maxLength={64}
              value={edit.python_version}
              aria-invalid={!validVersion}
              onChange={(e) => setEdit({ ...edit, python_version: e.target.value })}
            />
          </label>
          <label>
            {t('dependencies')}{' '}
            <textarea
              aria-invalid={!validDependencies}
              maxLength={16384}
              rows={3}
              className="block w-full rounded border p-2 font-mono text-sm"
              value={edit.dependencies}
              onChange={(e) => setEdit({ ...edit, dependencies: e.target.value })}
            />
          </label>
          {edit.entrypoint_path && !validEntry && <p role="alert">{t('invalidEntry')}</p>}
          {!validVersion && <p role="alert">{t('invalidVersion')}</p>}
          {!validDependencies && <p role="alert">{t('invalidDependencies')}</p>}
          {!validSchemas && <p role="alert">{t('invalidSchema')}</p>}
          {(fileError || contentTooLarge) && <p role="alert">{t('fileError')}</p>}

          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={!canSave}>
              {t('save', { version })}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={!!busy || !dirty || contentTooLarge}
              onClick={() => void draft.flush('save')}
            >
              {t('draft.save')}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={!!busy || (dirty && contentTooLarge)}
              onClick={() => (dirty ? void draft.flush('leave') : cancel())}
            >
              {t(base || dirty ? 'draft.leave' : 'cancel')}
            </Button>
            {base && (
              <Button
                type="button"
                variant="outline"
                disabled={!!busy || dirty}
                onClick={() => discard(true)}
              >
                {t('draft.discard')}
              </Button>
            )}
          </div>
        </fieldset>
        {confirm && (
          <div className="space-y-2">
            <p>{t('draft.discardScope')}</p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="destructive"
                disabled={!!busy || draft.locked || !!remote}
                onClick={() => {
                  discard(false)
                  void draft.flush('discard')
                }}
              >
                {t('draft.confirm')}
              </Button>
              <Button type="button" variant="outline" onClick={() => discard(false)}>
                {t('cancel')}
              </Button>
            </div>
          </div>
        )}
      </form>
    </>
  )
}
