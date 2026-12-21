'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import type { ProgramFields } from '@/lib/program-editor/drafts'
import {
  draftLaunches,
  fieldsOf,
  mappedFields,
  versionLaunch,
  type Entrypoint,
  type Launch,
} from '@/lib/program-editor/launch'

const control = 'block min-h-11 min-w-0 w-full rounded border bg-background p-2'

type LaunchProps = {
  fields: ProgramFields
  suggested?: string | null
}
export function ProgramLaunches({
  fields,
  suggested,
  set,
}: LaunchProps & { set: (fields: ProgramFields) => void }) {
  const t = useTranslations('directRegistry.launch')
  const rows = draftLaunches(fields)
  function update(next: Launch[]) {
    set({ ...fields, launch: next[0], alternatives: next.length > 1 ? next.slice(1) : undefined })
  }
  function append() {
    const name = suggested?.slice(0, 100) ?? ''
    const taken = rows.some((row) => row.kind === 'function' && row.name === name)
    update([
      ...rows,
      {
        kind: 'function',
        name: taken ? '' : name,
        bindings: mappedFields(fields.input_schema, 'function'),
        result_field: null,
      },
    ])
  }
  return (
    <div className="min-w-0 space-y-3">
      {rows.map((value, index) => (
        <ProgramLaunch
          key={index}
          value={value}
          fields={fields}
          suggested={suggested}
          index={index}
          remove={rows.length > 1 ? () => update(rows.filter((_, i) => i !== index)) : undefined}
          set={(changed) => update(rows.map((item, i) => (i === index ? changed : item)))}
        />
      ))}
      {rows.length < 16 && (
        <Button
          type="button"
          className="min-h-11 max-w-full whitespace-normal"
          variant="outline"
          onClick={append}
        >
          {t('add')}
        </Button>
      )}
      {rows.length > 1 && <p>{t('shared')}</p>}
    </div>
  )
}

function ProgramLaunch({
  fields,
  suggested,
  value,
  index,
  remove,
  set,
}: LaunchProps & {
  index: number
  value: Launch
  remove?: () => void
  set: (value: Launch) => void
}) {
  const t = useTranslations('directRegistry.launch')
  const input = fields.input_schema
  const results = fieldsOf(fields.output_schema)
  const changeKind = (kind: string) => {
    if (kind === 'function')
      set({
        kind,
        name: suggested?.slice(0, 100) ?? '',
        bindings: mappedFields(input, kind),
        result_field: null,
      })
    else if (kind === 'cli')
      set({
        kind,
        input_mode: 'options',
        file_option: null,
        bindings: mappedFields(input, kind),
        result: 'json_stdout',
      })
    else set({ kind: 'script_file' })
  }
  return (
    <fieldset className="min-w-0 space-y-3 rounded-lg border p-3">
      {remove && <legend>{t('number', { number: index + 1 })}</legend>}
      <label className="block">
        {t('title')}
        <select className={control} value={value.kind} onChange={(e) => changeKind(e.target.value)}>
          {(['script_file', 'cli', 'function'] as const).map((kind) => (
            <option value={kind} key={kind}>
              {t(kind)}
            </option>
          ))}
        </select>
      </label>
      {value.kind === 'script_file' && <p>{t('fileRules')}</p>}
      {value.kind === 'function' && (
        <>
          <label className="block">
            {t('name')}
            <input
              maxLength={100}
              className={control}
              value={value.name}
              onChange={(e) => set({ ...value, name: e.target.value })}
            />
          </label>
          <label className="block">
            {t('returnValue')}
            <select
              className={control}
              value={value.result_field ?? ''}
              onChange={(e) => set({ ...value, result_field: e.target.value || null })}
            >
              <option value="">{t('object')}</option>
              {results.length === 1 && results[0].length <= 128 && (
                <option value={results[0]}>{t('scalar', { field: results[0] })}</option>
              )}
              {value.result_field &&
                (results.length !== 1 || results[0] !== value.result_field) && (
                  <option disabled value={value.result_field}>
                    {value.result_field}
                  </option>
                )}
            </select>
          </label>
        </>
      )}
      {value.kind === 'cli' && (
        <>
          <label className="block">
            {t('input')}
            <select
              className={control}
              value={value.input_mode}
              onChange={(e) => {
                const mode = e.target.value
                if (mode === 'options' || mode === 'file' || mode === 'stdin')
                  set({
                    ...value,
                    input_mode: mode,
                    file_option: mode === 'file' ? '--input' : null,
                    bindings: mode === 'options' ? mappedFields(input, 'cli') : [],
                  })
              }}
            >
              {(['options', 'file', 'stdin'] as const).map((mode) => (
                <option value={mode} key={mode}>
                  {t(mode)}
                </option>
              ))}
            </select>
          </label>
          {value.input_mode === 'file' && (
            <label className="block">
              {t('fileFlag')}
              <input
                className={control}
                value={value.file_option ?? ''}
                maxLength={80}
                onChange={(e) => set({ ...value, file_option: e.target.value })}
              />
            </label>
          )}
          <label className="block">
            {t('result')}
            <select
              className={control}
              value={value.result}
              onChange={(e) =>
                set({
                  ...value,
                  result: e.target.value === 'json_stdout' ? 'json_stdout' : 'result_file',
                })
              }
            >
              <option value="json_stdout">{t('json_stdout')}</option>
              <option value="result_file">{t('result_file')}</option>
            </select>
          </label>
          <p>{t('cliRules')}</p>
        </>
      )}
      {(value.kind === 'function' || (value.kind === 'cli' && value.input_mode === 'options')) && (
        <>
          <p>{t(value.kind === 'cli' ? 'optionRules' : 'functionRules')}</p>
          {value.bindings.map(({ field, target }, i) => (
            <label className="block" key={field}>
              {t('map', { field })}
              <input
                className={control}
                maxLength={value.kind === 'cli' ? 80 : 100}
                value={target}
                onChange={(e) =>
                  set({
                    ...value,
                    bindings: value.bindings.map((row, n) =>
                      i === n ? { field, target: e.target.value } : row,
                    ),
                  })
                }
              />
            </label>
          ))}
          <Button
            type="button"
            className="min-h-11 max-w-full whitespace-normal"
            variant="outline"
            onClick={() => {
              const bindings = mappedFields(input, value.kind).map(
                (row) => value.bindings.find((existing) => existing.field === row.field) ?? row,
              )
              set({ ...value, bindings })
            }}
          >
            {t('sync')}
          </Button>
        </>
      )}
      {remove && (
        <Button type="button" variant="outline" className="min-h-11" onClick={remove}>
          {t('remove', { number: index + 1 })}
        </Button>
      )}
    </fieldset>
  )
}

export function LaunchSummary({ entry }: { entry: Entrypoint }) {
  const t = useTranslations('directRegistry.launch')
  const value = versionLaunch(entry)
  return (
    <div className="space-y-1 [overflow-wrap:anywhere]">
      <p>
        {t('title')} · {t(value.kind)} · {entry.path}
      </p>
      {value.kind === 'script_file' ? (
        <p>{t('fileRules')}</p>
      ) : (
        <>
          {value.kind === 'cli' ? (
            <p>
              {t(value.input_mode)} {value.file_option} · {t(value.result)}
            </p>
          ) : (
            <p>
              {value.name} ·{' '}
              {value.result_field ? t('scalar', { field: value.result_field }) : t('object')}
            </p>
          )}
          {value.bindings.map(({ field, target }) => (
            <p key={field}>
              {field} → <code>{target}</code>
            </p>
          ))}
        </>
      )}
    </div>
  )
}
