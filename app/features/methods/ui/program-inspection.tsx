'use client'

import { useEffect, useState, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { useWorkbench } from '@/lib/workbench/context'
import {
  filename as fileName,
  detail,
  type ProgramFields,
  type Detail,
} from '@/lib/workbench/program-drafts'
import {
  inspectProgram,
  type Inspection,
  fillDetails,
  suggestions,
} from '@/lib/workbench/program-inspection'
import { fieldLabels } from './program-draft-review'

type Apply = (change: (previous: ProgramFields) => ProgramFields) => void
type Result = {
  content: string
  filename: string | null
  row: Inspection | null
}

export function useInspection(
  { content, filename }: ProgramFields,
  apply: Apply,
  paused: boolean,
  oversized: boolean,
) {
  const { csrfToken } = useWorkbench()
  const [result, received] = useState<Result>()
  const [upload, select] = useState<File>()
  const [fileError, fail] = useState<'fileError' | 'invalid' | 'unsupported' | 'limit' | 'failed'>()
  const revision = useRef(0)
  const current =
    result?.content === content && result.filename === filename ? result.row : undefined
  useEffect(() => {
    if (paused || (!upload && (oversized || !content.trim() || current !== undefined))) return
    const controller = new AbortController()
    const { signal } = controller
    const timer = setTimeout(
      async () => {
        let text = content
        let name = filename
        if (upload) {
          try {
            if (upload.size > 262144 || !fileName.safeParse(upload.name).success)
              throw new RangeError()
            text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
              await upload.arrayBuffer(),
            )
            name = upload.name
            if (!text.trim() || text.includes('\u0000')) throw new RangeError()
          } catch {
            if (!signal.aborted) {
              fail('fileError')
              select(undefined)
            }
            return
          }
        }
        if (signal.aborted) return
        const row = await inspectProgram(text, name, ++revision.current, csrfToken, signal).catch(
          () => null,
        )
        if (signal.aborted) return
        if (upload) {
          select(undefined)
          if (row?.status !== 'parsed') {
            fail(row?.status ?? 'failed')
            return
          }
        }
        if (row?.status === 'parsed') {
          apply((prev) =>
            prev.content === content && prev.filename === filename
              ? fillDetails({ ...prev, content: text, filename: name }, row)
              : prev,
          )
        }
        received({ content: text, filename: name, row })
      },
      upload ? 0 : 300,
    )
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [apply, content, filename, current, paused, csrfToken, upload, oversized])
  return {
    row: current,
    retry: () => received(undefined),
    loadingFile: !!upload,
    fileError,
    loadFile: (file?: File) => {
      fail(undefined)
      select(file)
    },
  }
}

function Ports({ ports, title }: { ports: Inspection['inputs']; title: string }) {
  const t = useTranslations('directRegistry.inspect')
  return (
    <div className="min-w-0">
      <h4 className="font-medium">{title}</h4>
      {!ports.length ? (
        <p>{t('noFields')}</p>
      ) : (
        <ul className="space-y-1">
          {ports.map((p) => (
            <li key={p.name}>
              <bdi>{p.name}</bdi> · {t('type.' + p.kind)}
              {p.unit ? ' · ' + p.unit : ''} · {t(p.required ? 'required' : 'optional')}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function InspectionPanel({
  fields,
  row,
  retry,
  apply,
}: {
  fields: ProgramFields
  row: Inspection | null | undefined
  retry: () => void
  apply: Apply
}) {
  const t = useTranslations('directRegistry')
  if (row === undefined)
    return (
      <p role="status" className="text-sm">
        {t('inspect.checking')}
      </p>
    )
  if (!row)
    return (
      <div role="alert">
        <p>{t('inspect.failed')}</p>
        <Button type="button" variant="outline" onClick={retry}>
          {t('inspect.retry')}
        </Button>
      </div>
    )
  if (row.status !== 'parsed')
    return (
      <p role="alert">
        {t('inspect.' + row.status)}
        {row.line ? ' ' + t('inspect.line', { line: row.line }) : ''}
      </p>
    )
  const proposed = suggestions(row)
  const offered = (key: Detail) => {
    if (key === 'input_schema') return !!row.inputs.length
    if (key === 'output_schema') return !!row.outputs.length
    if (key === 'python_version') return row.version_from === 'declaration'
    if (key === 'name') return !!row.description_from && row.name !== fields.filename
    if (key === 'entrypoint_path') return !!fields.filename
    return !!proposed[key]
  }
  const conflicts = detail.options.filter(
    (key) => fields.manual.includes(key) && offered(key) && fields[key] !== proposed[key],
  )
  const adopt = (key: Detail) =>
    apply((prev) => ({
      ...prev,
      manual: prev.manual.filter((k) => k !== key),
      [key]: proposed[key],
    }))
  return (
    <section className="bg-muted/30 min-w-0 space-y-2 rounded-lg border p-3 text-sm [overflow-wrap:anywhere]">
      <h3 className="font-medium">{t('inspect.summary')}</h3>
      <p>
        {t('inspect.source')} · Python {row.python_version}
        {row.version_from ? ' · ' + t('inspect.' + row.version_from) : ''}
        {row.description_from ? ' · ' + t('inspect.' + row.description_from) : ''}
      </p>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <Ports title={t('inspect.takes')} ports={row.inputs} />
        <Ports title={t('inspect.returns')} ports={row.outputs} />
      </div>
      {row.notices.map((code) => (
        <p key={code} className="border-l-2 border-amber-500 pl-2">
          {t('inspect.notice.' + code)}
          {code === 'dependency' && row.missing.length ? ' · ' + row.missing.join(', ') : ''}
        </p>
      ))}
      <p>{t('inspect.boundary')}</p>
      {!!fields.manual.length && (
        <p>
          {t('inspect.kept', { fields: fields.manual.map((k) => t(fieldLabels[k])).join(' · ') })}
        </p>
      )}
      {conflicts.map((key) => (
        <details key={key} className="min-w-0">
          <summary className="min-h-11 cursor-pointer py-2 font-medium">
            {t('inspect.compare', { field: t(fieldLabels[key]) })}
          </summary>
          <p>{t(fieldLabels[key])}</p>
          <pre className="max-h-40 overflow-auto [overflow-wrap:anywhere] whitespace-pre-wrap">
            {fields[key] || '—'}
          </pre>
          <p>{t('inspect.proposed')}</p>
          <pre className="max-h-40 overflow-auto [overflow-wrap:anywhere] whitespace-pre-wrap">
            {proposed[key]}
          </pre>
          <Button
            type="button"
            className="min-h-11 max-w-full whitespace-normal"
            variant="outline"
            onClick={() => adopt(key)}
          >
            {t('inspect.take', { field: t(fieldLabels[key]) })}
          </Button>
        </details>
      ))}
    </section>
  )
}
