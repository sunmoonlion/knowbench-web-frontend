'use client'

import { useState } from 'react'
import { hashKey, useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { programEntries } from '@/lib/program-editor/launch'
import { ProgramSamples } from '@/components/program-editor/shared/program-samples'
import { readSamples } from '@/lib/workbench/program-trials'
import { RequestFailure } from '@/components/common/request-failure'
import { Button } from '@/components/ui/button'
import { useWorkbench } from '@/lib/workbench/context'
import type { ProgramListing } from '@/lib/program-editor/sources'
import { loadSource } from '@/lib/workbench/method-skill-center'

type Schema = Record<string, unknown>

function ports(schema: Schema) {
  const { properties = {}, required = [], ...group } = schema
  if (
    !properties ||
    typeof properties !== 'object' ||
    Array.isArray(properties) ||
    !Array.isArray(required) ||
    required.some((key) => typeof key !== 'string' || !Object.hasOwn(properties, key))
  )
    return null
  return { fields: new Map(Object.entries(properties)), required: new Set(required), group }
}

function PortChanges({ from, to }: { from: Schema; to: Schema }) {
  const t = useTranslations('directRegistry.comparison')
  const a = ports(from)
  const b = ports(to)
  if (!a || !b) return <p>{t('manual')}</p>
  const keys = new Set([...a.fields.keys(), ...b.fields.keys()])
  const groupChanged = hashKey([a.group]) !== hashKey([b.group])
  return (
    <>
      {groupChanged && <p>{t('group')}</p>}
      {!keys.size && <p>{t('noFields')}</p>}
      {Array.from(keys, (key) => {
        const before = a.fields.get(key)
        const after = b.fields.get(key)
        const changed = !a.fields.has(key)
          ? 'added'
          : !b.fields.has(key)
            ? 'removed'
            : hashKey([before, a.required.has(key)]) !== hashKey([after, b.required.has(key)])
              ? 'changed'
              : 'retained'
        if (changed === 'retained')
          return (
            <p key={key}>
              {key} · {t(changed)}
            </p>
          )
        return (
          <details key={key}>
            <summary className="cursor-pointer py-2">
              {key} · {t(changed)}
            </summary>
            <div className="grid min-w-0 gap-2 sm:grid-cols-2">
              {([a, b] as const).map((side, i) => (
                <div className="min-w-0" key={i}>
                  <p>
                    {t(i === 0 ? 'before' : 'after')} ·{' '}
                    {side.fields.has(key)
                      ? t(side.required.has(key) ? 'required' : 'optional')
                      : '—'}
                  </p>
                  {side.fields.has(key) && (
                    <pre className="max-h-44 overflow-auto whitespace-pre-wrap">
                      {JSON.stringify(side.fields.get(key), null, 2)}
                    </pre>
                  )}
                </div>
              ))}
            </div>
          </details>
        )
      })}
    </>
  )
}

function SourceChanges({ from, to }: { from: ProgramListing; to: ProgramListing }) {
  const t = useTranslations('directRegistry.comparison')
  const { user } = useWorkbench()
  const source = useQuery({
    queryKey: [
      'program-code-comparison',
      user?.actorId,
      from.source_id,
      from.version,
      from.digest,
      to.version,
      to.digest,
    ],
    queryFn: () => Promise.all([loadSource(from), loadSource(to)]),
    retry: false,
    gcTime: 0,
  })
  if (source.isError)
    return <RequestFailure error={source.error} retry={() => void source.refetch()} />
  if (!source.data) return <p>{t('loading')}</p>
  // Bound the work even when two large files share almost no lines.
  const [left, right] = source.data.map((version) => version.content.split('\n'))
  const limit = Math.min(left.length, right.length)
  let start = 0
  let end = 0
  while (start < limit && left[start] === right[start]) start++
  while (end < limit - start && left.at(-1 - end) === right.at(-1 - end)) end++
  return (
    <div className="grid min-w-0 gap-2 sm:grid-cols-2">
      {source.data.map((version, i) => {
        const lines = i === 0 ? left : right
        return (
          <div className="min-w-0" key={version.version}>
            <p>
              v{version.version} · {t('firstLine', { line: start + 1 })}
            </p>
            <pre className="max-h-60 overflow-auto rounded border p-2 whitespace-pre-wrap">
              {lines.slice(start, lines.length - end).join('\n') || '—'}
            </pre>
          </div>
        )
      })}
    </div>
  )
}

function Comparison({ from, to }: { from: ProgramListing; to: ProgramListing }) {
  const t = useTranslations('directRegistry.comparison')
  const callers = useTranslations('directRegistry.callers')
  const { user } = useWorkbench()
  const [show, setShow] = useState(false)
  const a = from.program_contract
  const b = to.program_contract
  if (!a || !b) return <p>{t('manual')}</p>
  const code = from.digest !== to.digest
  const launch = hashKey(programEntries(a)) !== hashKey(programEntries(b))
  const environment = hashKey([a.environment]) !== hashKey([b.environment])
  return (
    <div className="min-w-0 space-y-2">
      <h5 className="font-semibold">
        v{from.version} → v{to.version}
      </h5>
      <p>
        {t('before')} · {a.purpose}
      </p>
      <p>
        {t('after')} · {b.purpose}
      </p>
      <p>{t(code ? 'codeChanged' : 'sameCode')}</p>
      <p>
        {callers('title')} · {callers(a.caller_limit ?? 'both')}{' '}
        {a.caller_limit !== b.caller_limit && <>→ {callers(b.caller_limit ?? 'both')}</>}
      </p>
      {user?.actorId && from.state === 'active' && to.state === 'active' ? (
        <ProgramSamples scope={user.actorId} from={from} to={to} load={readSamples} />
      ) : (
        <p>{t('verify')}</p>
      )}
      <h6 className="font-medium">{t('inputs')}</h6>
      <PortChanges from={a.input_schema} to={b.input_schema} />
      <h6 className="font-medium">{t('outputs')}</h6>
      <PortChanges from={a.output_schema} to={b.output_schema} />
      <p>
        {t(launch ? 'launchChanged' : 'sameLaunch')} ·{' '}
        {t(environment ? 'environmentChanged' : 'sameEnvironment')}
      </p>
      {(environment || launch) &&
        [from, to].map((row) => (
          <div key={row.version}>
            <p>
              v{row.version} · Python {row.program_contract!.environment.version} ·{' '}
              {row.program_contract!.environment.dependencies.join(', ') || t('noPackages')}
            </p>
            {launch && (
              <pre className="max-h-36 overflow-auto whitespace-pre-wrap">
                {JSON.stringify(programEntries(row.program_contract!), null, 2)}
              </pre>
            )}
          </div>
        ))}
      <p>{t('access')}</p>
      {code && (
        <Button variant="outline" type="button" aria-expanded={show} onClick={() => setShow(!show)}>
          {t(show ? 'hideCode' : 'showCode')}
        </Button>
      )}
      {show && <SourceChanges from={from} to={to} />}
    </div>
  )
}

export function ProgramComparison({
  version,
  versions,
}: {
  version: ProgramListing
  versions: ProgramListing[]
}) {
  const t = useTranslations('directRegistry.comparison')
  const [target, pick] = useState('')
  const choices = versions.filter(
    (v) => v.version !== version.version && v.state !== 'deleted' && v.state !== 'deleting',
  )
  if (!choices.length) return null
  const next = choices.find((v) => String(v.version) === target)
  return (
    <div className="min-w-0 space-y-2 rounded-lg border p-3 text-sm [overflow-wrap:anywhere]">
      <label className="block">
        {t('choose', { version: version.version })}
        <select
          className="bg-background mt-1 block min-h-11 w-full rounded border px-2"
          value={next ? target : ''}
          onChange={(e) => pick(e.target.value)}
        >
          <option value="">{t('none')}</option>
          {choices.map((v) => (
            <option key={v.version} value={v.version}>
              {v.name} · v{v.version}
            </option>
          ))}
        </select>
      </label>
      {next && <Comparison key={target} from={version} to={next} />}
    </div>
  )
}
