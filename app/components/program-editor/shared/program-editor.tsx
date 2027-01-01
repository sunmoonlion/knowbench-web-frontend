'use client'

import { useState, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { programEnvironment } from '@/lib/program-editor/sources'
import { type ProgramDraft, sameFields } from '@/lib/program-editor/drafts'
import { useInspection, InspectionPanel } from './program-inspection'
import { ProgramAssistance } from './program-assistance'
import { DraftTrials } from './program-trials'
import { ProgramLaunches } from './program-launch'
import { callerLimit } from '@/lib/program-editor/sources'
import { useSpecialties, ProgramSpecialties, needsReview } from './entry-specialties'
import { draftLaunches, validLaunches, replaceLaunches } from '@/lib/program-editor/launch'
import { DraftDiff } from './draft-diff'
import type { ProgramFields } from '@/lib/program-editor/drafts'
import type { ProgramTarget } from '@/lib/program-editor/sources'
import {
  useProgramDraft,
  type ProgramRevision,
  type ProgramSaved,
  programFields,
} from './use-program-draft'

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

export function Editor({
  source,
  saved,
  cancel,
  initial,
  preset,
  shelf,
  VersionReview,
  privateNotice,
}: {
  source?: ProgramRevision
  saved?: ProgramSaved
  cancel: () => void
  initial?: ProgramDraft
  preset?: { id: string; fields: ProgramFields; requirements?: string }
  shelf?: React.ReactNode
  VersionReview?: React.ComponentType<{
    target: ProgramTarget
    mine: ProgramFields
    removed?: boolean
    disabled?: boolean
    accept?: () => void
  }>
  privateNotice?: string
}) {
  const t = useTranslations('directRegistry')
  const [confirm, discard] = useState(false)
  const [assisting, setAssisting] = useState(false)
  const opening = useRef(initial?.stamp)
  const draft = useProgramDraft(source, initial, saved, cancel, preset)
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
  const version = (base?.latest?.version ?? 0) + 1
  const validEntry = pythonEntry(edit.entrypoint_path)
  const mappingReady = validLaunches(edit)
  const vocabulary = useSpecialties()
  const checkChoice = draftLaunches(edit).some((entry) =>
    needsReview(entry.classification, vocabulary),
  )
  const validVersion = programEnvironment.shape.version.safeParse(edit.python_version).success
  const validDependencies = programEnvironment.shape.dependencies.safeParse(
    pins(edit.dependencies),
  ).success
  const validSchemas =
    closedObjectSchema(edit.input_schema) && closedObjectSchema(edit.output_schema)

  const inspection = useInspection(
    edit,
    draft.applyInspection,
    !!remote || draft.locked || confirm,
    contentTooLarge,
  )
  const { loadingFile, fileError } = inspection
  const report = inspection.row
  const complete =
    report?.status === 'parsed' &&
    !!edit.name.trim() &&
    !!edit.content.trim() &&
    !!edit.purpose.trim() &&
    validEntry &&
    mappingReady &&
    !checkChoice &&
    validVersion &&
    validDependencies &&
    validSchemas &&
    !contentTooLarge
  const entries = draftLaunches(edit)
  const onlyChoices =
    source &&
    !base?.compared &&
    entries.some((row) => row.classification) &&
    sameFields(
      programFields(source),
      replaceLaunches(
        edit,
        entries.map((row) => ({ ...row, classification: undefined })),
      ),
    )
  const canSave =
    !onlyChoices &&
    complete &&
    !fileError &&
    !loadingFile &&
    !busy &&
    !error &&
    !remote &&
    (!origin || !!base) &&
    !moved &&
    !confirm &&
    !assisting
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
      {!source && !initial && !base && !dirty && !loadingFile && !busy && shelf}
      {!confirm && !remote && (
        <ProgramAssistance
          requirements={preset?.requirements}
          opening={opening}
          draft={draft}
          disabled={loadingFile || !!fileError || contentTooLarge || moved}
          onBusy={setAssisting}
          canExplain={
            report?.status === 'parsed' &&
            !report.purpose &&
            !edit.purpose.trim() &&
            !edit.manual.includes('purpose')
          }
        />
      )}
      <form
        className="min-w-0 space-y-3 rounded-lg border p-4 [overflow-wrap:anywhere]"
        onSubmit={(e) => {
          e.preventDefault()
          if (saved && canSave) void draft.flush('register')
        }}
      >
        <div className="space-y-1 text-sm">
          <p role="status">
            {t('draft.' + status)}
            {base ? ' · ' + t('draft.revision', { revision: base.revision }) : ''}
          </p>
          {origin && <p>{t('draft.from', { version: origin.version })}</p>}
          {base?.compared && !moved && (
            <p>{t('draft.compared', { version: base.compared.version })}</p>
          )}
          <p>{privateNotice ?? t('draft.private')}</p>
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
              <Button
                type="button"
                onClick={() => (remote.saved && saved ? saved(remote.saved, remote) : cancel())}
              >
                {t('draft.return')}
              </Button>
            )}
          </div>
        )}
        {VersionReview && origin && !remote && <VersionReview target={origin} mine={edit} />}
        {VersionReview && moved && base?.latest && !remote && (
          <VersionReview
            key={base.latest.version}
            target={base.latest}
            removed={base.latest.removed}
            disabled={!!busy || draft.locked || confirm || assisting}
            mine={edit}
            accept={draft.confirmComparison}
          />
        )}
        {error && (
          <div role="alert" className="space-y-1">
            <p>
              {t(error === 'rejected' ? 'invalidContract' : 'draft.' + error)} {draft.operation}
            </p>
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
          disabled={draft.locked || !!remote || confirm || assisting}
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
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) inspection.loadFile(file)
              }}
            />
          </label>
          {loadingFile && <p role="status">{t('inspect.checking')}</p>}
          {fileError && (
            <div role="alert" className="space-y-1">
              <p>{t(fileError === 'fileError' ? 'fileError' : 'inspect.' + fileError)}</p>
              <Button type="button" variant="outline" onClick={() => inspection.loadFile()}>
                {t('inspect.keep')}
              </Button>
            </div>
          )}
          <label>
            {t('content')}{' '}
            <textarea
              required
              rows={9}
              className="block w-full rounded border p-2 font-mono"
              value={edit.content}
              onChange={(e) => {
                inspection.loadFile()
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
          <ProgramSpecialties fields={edit} set={setEdit} vocabulary={vocabulary} />
          {onlyChoices && <p role="status">{t('launch.existing')}</p>}
          {edit.content.trim() &&
            !contentTooLarge &&
            !remote &&
            !loadingFile &&
            !confirm &&
            !draft.locked && (
              <InspectionPanel fields={edit} apply={draft.applyInspection} {...inspection} />
            )}
          <label className="block">
            {t('callers.title')}
            <select
              className="block min-h-11 w-full rounded border p-2"
              value={edit.caller_limit ?? 'both'}
              onChange={(e) =>
                setEdit({
                  ...edit,
                  caller_limit:
                    e.target.value === 'both' ? undefined : callerLimit.parse(e.target.value),
                })
              }
            >
              <option value="both">{t('callers.both')}</option>
              {callerLimit.options.map((k) => (
                <option key={k} value={k}>
                  {t('callers.' + k)}
                </option>
              ))}
            </select>
          </label>
          <p className="text-muted-foreground text-sm">{t('callers.hint')}</p>
          <details className="min-w-0 rounded border px-3">
            <summary className="min-h-11 cursor-pointer py-2">{t('inspect.advanced')}</summary>
            <div className="grid min-w-0 grid-cols-1 gap-3 pb-3">
              {report?.function && <p>{t('inspect.function', { name: report.function })}</p>}
              {!!report?.cli.length && <p>{t('inspect.cli', { flags: report.cli.join(' · ') })}</p>}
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
              <ProgramLaunches fields={edit} suggested={report?.function} set={setEdit} />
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
            </div>
          </details>
          {edit.entrypoint_path && !validEntry && <p role="alert">{t('invalidEntry')}</p>}
          {!mappingReady && <p role="alert">{t('launch.invalid')}</p>}
          {!validVersion &&
            (edit.python_version ||
              edit.manual.includes('python_version') ||
              report?.status === 'parsed') && <p role="alert">{t('invalidVersion')}</p>}
          {!validDependencies && <p role="alert">{t('invalidDependencies')}</p>}
          {!validSchemas && <p role="alert">{t('invalidSchema')}</p>}
          {contentTooLarge && <p role="alert">{t('fileError')}</p>}

          <div className="flex flex-wrap gap-2">
            {saved && (
              <Button type="submit" disabled={!canSave}>
                {origin && !base ? t('draft.checking') : t('save', { version })}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              disabled={loadingFile || !!busy || !dirty || contentTooLarge}
              onClick={() => void draft.flush('save')}
            >
              {t('draft.save')}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={loadingFile || !!busy || (dirty && contentTooLarge)}
              onClick={() => (dirty ? void draft.flush('leave') : cancel())}
            >
              {t(base || dirty ? 'draft.leave' : 'cancel')}
            </Button>
            {base && (
              <Button
                type="button"
                variant="outline"
                disabled={loadingFile || !!busy || dirty}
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
                disabled={loadingFile || !!busy || draft.locked || !!remote}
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
      {base && !dirty && canSave && <DraftTrials key={base.stamp} draft={base} />}
    </>
  )
}
