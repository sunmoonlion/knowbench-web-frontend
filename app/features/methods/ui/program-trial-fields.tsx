import { useState } from 'react'
import { useTranslations } from 'next-intl'

type Schema = Record<string, unknown>
const input = 'block min-h-11 w-full min-w-0 rounded-md border bg-background p-2 text-base'
function object(value: unknown): value is Schema {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
function fields(schema: Schema) {
  return Object.entries(object(schema.properties) ? schema.properties : {}).map(
    ([name, spec], index) => {
      const type = object(spec) ? spec.type : undefined
      const kind =
        type === 'string' || type === 'integer' || type === 'number' || type === 'boolean'
          ? type
          : 'json'
      return {
        name,
        index,
        kind,
        required: Array.isArray(schema.required) && schema.required.includes(name),
        hint: object(spec) && typeof spec.description === 'string' ? spec.description : null,
      }
    },
  )
}
function json(text: string) {
  return JSON.parse(text, (_, v: unknown) => {
    if (
      typeof v === 'number' &&
      (!Number.isFinite(v) || (Number.isInteger(v) && !Number.isSafeInteger(v)))
    )
      throw new SyntaxError('number')
    return v
  }) as unknown
}

type Group = 'arguments' | 'expected'
export function sampleValues(data: FormData, group: Group, schema: Schema) {
  const raw = data.get(group)
  if (typeof raw === 'string') {
    const value = json(raw)
    if (!object(value)) throw new SyntaxError(group)
    return value
  }
  const entries: [string, unknown][] = []
  for (const { name, index, kind } of fields(schema)) {
    const value = data.get(group + index)
    if (typeof value === 'string') entries.push([name, kind === 'string' ? value : json(value)])
  }
  return Object.fromEntries(entries) as Schema
}
export function TrialFields({ group, schema }: { group: Group; schema: Schema }) {
  const t = useTranslations('programTrial')
  const items = fields(schema)
  const [raw, setRaw] = useState(Boolean(schema.patternProperties || schema.$ref))
  return (
    <fieldset className="min-w-0 space-y-2 rounded-lg border p-3">
      <legend className="px-1 font-medium">{t(group)}</legend>
      <label className="flex min-h-11 items-center gap-2">
        <input
          className="size-5"
          type="checkbox"
          checked={raw}
          onChange={(e) => setRaw(e.target.checked)}
        />
        {t('raw')}
      </label>
      <label hidden={!raw}>
        {t('object')}
        <textarea
          className={input}
          name={group}
          rows={5}
          spellCheck={false}
          disabled={!raw}
          defaultValue="{}"
        />
      </label>
      <fieldset className="min-w-0 space-y-2" hidden={raw} disabled={raw}>
        {items.length === 0 && <p>{t('noFields')}</p>}
        {items.map((item) => (
          <SampleField key={item.name} {...item} field={group + item.index} />
        ))}
      </fieldset>
    </fieldset>
  )
}
function SampleField({
  name,
  field,
  required,
  kind,
  hint,
}: ReturnType<typeof fields>[number] & { field: string }) {
  const t = useTranslations('programTrial')
  const [include, setInclude] = useState(required)
  return (
    <div className="min-w-0">
      {!required && (
        <label className="flex min-h-11 items-center gap-2">
          <input
            className="size-5"
            type="checkbox"
            checked={include}
            onChange={(e) => setInclude(e.target.checked)}
          />
          {t('include', { name })}
        </label>
      )}
      <label className="block">
        {name} · {t('kind.' + kind)} · {t(required ? 'required' : 'optional')}
        {hint && <span className="text-muted-foreground block text-sm">{hint}</span>}
        {kind === 'boolean' ? (
          <select className={input} name={field} disabled={!include} defaultValue="">
            <option value="" disabled>
              {t('choose')}
            </option>
            <option value="true">{t('yes')}</option>
            <option value="false">{t('no')}</option>
          </select>
        ) : kind === 'string' || kind === 'json' ? (
          <textarea
            name={field}
            rows={kind === 'string' ? 1 : 3}
            className={input}
            disabled={!include}
            spellCheck={false}
          />
        ) : (
          <input
            className={input}
            name={field}
            disabled={!include}
            inputMode={kind === 'integer' ? 'numeric' : 'decimal'}
          />
        )}
      </label>
    </div>
  )
}
