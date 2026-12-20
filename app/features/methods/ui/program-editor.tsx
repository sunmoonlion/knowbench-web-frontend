'use client'

import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { RequestFailure } from '@/components/common/request-failure'
import { useWorkbench } from '@/lib/workbench/context'
import { WorkbenchError } from '@/lib/workbench/http'
import {
  programEnvironment,
  saveSource,
  type SourceInput,
  type DirectSource,
} from '@/lib/workbench/method-skill-center'

export type ProgramRevision = DirectSource & { content: string }

const maxSourceBytes = 256 * 1024
type Edit = {
  id: string
  version: number
  kind: 'script'
  name: string
  content: string
  purpose: string
  input_schema: string
  output_schema: string
  entrypoint_path: string
  python_version: string
  dependencies: string
}
const emptySchema = {
  type: 'object',
  properties: {},
  additionalProperties: false,
}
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
function toSourceInput(edit: Omit<Edit, 'id' | 'version'>): SourceInput {
  return {
    kind: edit.kind,
    name: edit.name,
    content: edit.content,
    program_contract: {
      purpose: edit.purpose,
      input_schema: JSON.parse(edit.input_schema),
      output_schema: JSON.parse(edit.output_schema),
      entrypoint: { kind: 'script_file', path: edit.entrypoint_path },
      environment: {
        runtime: 'python',
        version: edit.python_version,
        dependencies: pins(edit.dependencies),
      },
    },
  }
}

function draft(source?: ProgramRevision): Edit {
  const contract = source?.program_contract
  return {
    id: source?.source_id ?? crypto.randomUUID(),
    version: (source?.version ?? 0) + 1,
    kind: 'script',
    name: source?.name ?? '',
    content: source?.content ?? '',
    purpose: contract?.purpose ?? '',
    input_schema: JSON.stringify(contract?.input_schema ?? emptySchema, null, 2),
    output_schema: JSON.stringify(contract?.output_schema ?? emptySchema, null, 2),
    entrypoint_path: contract?.entrypoint.path ?? '',
    python_version: contract?.environment.version ?? '3.13',
    dependencies: contract?.environment.dependencies.join('\n') ?? '',
  }
}

export function ProgramEditor({
  source,
  saved,
  cancel,
}: {
  source?: ProgramRevision
  saved: (row: DirectSource) => void
  cancel: () => void
}) {
  const t = useTranslations('directRegistry')
  const { csrfToken } = useWorkbench()
  const [edit, setEdit] = useState(() => draft(source))
  const [fileError, setFileError] = useState(false)
  const [loadingFile, setLoadingFile] = useState(false)
  const action = useMutation({
    retry: false,
    mutationFn: ({ id, version, ...draft }: Edit) =>
      saveSource(id, version, toSourceInput(draft), csrfToken),
    onSuccess: saved,
  })
  const contentTooLarge = new TextEncoder().encode(edit.content).byteLength > maxSourceBytes
  const validEntry = pythonEntry(edit.entrypoint_path)
  const validVersion = programEnvironment.shape.version.safeParse(edit.python_version).success
  const validDependencies = programEnvironment.shape.dependencies.safeParse(
    pins(edit.dependencies),
  ).success
  const validSchemas =
    closedObjectSchema(edit.input_schema) && closedObjectSchema(edit.output_schema)
  const status = action.error instanceof WorkbenchError ? action.error.status : undefined
  const conflict = status === 409
  const rejected = status === 422 && action.variables === edit
  const canSave =
    !conflict &&
    !rejected &&
    !!edit.name.trim() &&
    !!edit.content.trim() &&
    !!edit.purpose.trim() &&
    validEntry &&
    validVersion &&
    validDependencies &&
    !contentTooLarge &&
    validSchemas &&
    !fileError &&
    !loadingFile &&
    !action.isPending
  return (
    <form
      className="space-y-3 rounded-lg border p-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (canSave) action.mutate(edit)
      }}
    >
      <fieldset disabled={action.isPending || loadingFile} className="grid gap-3">
        <label>
          {t('name')}{' '}
          <input
            required
            maxLength={200}
            className="rounded border p-1"
            value={edit.name}
            onChange={(e) => setEdit({ ...edit, name: e.target.value })}
          />
        </label>
        <label>
          {t('file')}{' '}
          <input
            type="file"
            onChange={async (e) => {
              const file = e.target.files?.[0]
              if (!file) return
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
            className="rounded border p-1"
            value={edit.entrypoint_path}
            onChange={(e) => setEdit({ ...edit, entrypoint_path: e.target.value })}
          />
        </label>
        <label>
          {t('pythonVersion')}{' '}
          <input
            required
            className="rounded border p-1"
            value={edit.python_version}
            aria-invalid={!validVersion}
            onChange={(e) => setEdit({ ...edit, python_version: e.target.value })}
          />
        </label>
        <label>
          {t('dependencies')}{' '}
          <textarea
            aria-invalid={!validDependencies}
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
        <div className="flex gap-2">
          <Button type="submit" disabled={!canSave}>
            {t('save', { version: edit.version })}
          </Button>
          <Button type="button" variant="outline" onClick={cancel}>
            {t('cancel')}
          </Button>
        </div>
      </fieldset>
      {conflict && <p role="alert">{t('revisionConflict')}</p>}
      {rejected && <p role="alert">{t('invalidContract')}</p>}
      {!conflict && !rejected && action.isError && action.variables === edit && (
        <RequestFailure
          error={action.error}
          retry={canSave ? () => action.mutate(edit) : undefined}
        />
      )}
    </form>
  )
}
