'use client'

import { useLocale, useTranslations } from 'next-intl'
import { LocalTrace } from './local-trace'
import { ProgramOriginal } from './program-original'
import { fileListing } from '@/lib/program-editor/originals'
import type {
  BrowserScope,
  CapabilityCall,
  LocalScope,
  PairedTarget,
} from '@/lib/workbench/capabilities'

type LookupScope = BrowserScope | LocalScope
export function LookupTerms({
  scope,
  paired,
}: {
  scope?: LookupScope | null
  paired?: PairedTarget | null
}) {
  const l = useTranslations('localOperation')
  const where = useTranslations('skillImport')
  const t = useTranslations('browserOperation')
  if (!scope) return null
  if (scope.location !== 'cloud_browser')
    return (
      <span className="block min-w-0 space-y-1 text-sm [overflow-wrap:anywhere]">
        <strong className="block">
          {where(scope.location)} · {scope.source} {scope.application_version}
        </strong>
        {paired && <span className="block">{l('device', { id: paired.device_id.slice(-8) })}</span>}
        <span className="block">
          {l('steps', {
            heading: scope.heading,
            field: scope.input_label,
            button: scope.submit_label,
            result: scope.result_label,
            format: typeof scope.format === 'string' ? t(scope.format) : t('manifest'),
          })}
        </span>
        {typeof scope.format === 'object' && (
          <span className="block">
            {l('localManifest', {
              version: scope.format.version_label,
              size: scope.format.bytes_label,
              digest: scope.format.sha256_label,
            })}
          </span>
        )}
        <span className="text-muted-foreground block">
          {l('driver', { version: scope.version })}
        </span>
      </span>
    )
  return (
    <span className="block min-w-0 space-y-1 text-sm [overflow-wrap:anywhere]">
      <strong className="block">{t('where')}</strong>
      <span className="block">{t('source', { site: scope.site, path: scope.result_path })}</span>
      <span className="block">
        {t('scope', {
          input: scope.input_label,
          output: scope.result_label,
          format: typeof scope.format === 'string' ? t(scope.format) : t('manifest'),
        })}
      </span>
      {typeof scope.format === 'object' && (
        <span className="block">{t('listingScope', { path: scope.format.path })}</span>
      )}
      <span className="text-muted-foreground block">
        {t('version', { driver: scope.driver, version: scope.version, browser: scope.browser })}
      </span>
    </span>
  )
}

function resultFor(call: CapabilityCall, scope: LookupScope) {
  const result = call.detail.result
  if (!result || typeof result !== 'object' || !('structuredContent' in result)) return
  if (!('isError' in result) || result.isError !== false) return
  const fields = result.structuredContent
  if (!fields || typeof fields !== 'object') return
  const data = fields as Record<string, unknown>
  const value = data[scope.returns]
  const key = data[scope.sends]
  if (
    typeof key !== 'string' ||
    !('arguments' in call.detail) ||
    key !== call.detail.arguments[scope.sends]
  )
    return
  if (typeof scope.format === 'string')
    return typeof value === 'string' ? { key, value } : undefined
  const listing = fileListing.safeParse(value)
  if (listing.success) return { key, value: listing.data }
}

export function LookupEvidence({
  call,
  scope,
  allowOriginal,
}: {
  allowOriginal: boolean
  call: CapabilityCall
  scope?: LookupScope | null
}) {
  const l = useTranslations('localOperation')
  const t = useTranslations('browserOperation')
  const locale = useLocale()
  const steps = call.browser_steps ?? []
  const last = steps.at(-1)
  if (!scope) return null
  const local = call.local_progress
  const view = 'view_origin' in call.detail ? call.detail.view_origin : undefined
  const approval = 'approval' in call.detail ? call.detail.approval : undefined
  const origin =
    scope.location === 'cloud_browser'
      ? typeof scope.format === 'object' && { site: scope.site, path: scope.format.path }
      : approval?.paired?.location === scope.location &&
        'account_label' in call.detail && {
          location: scope.location,
          source: scope.source,
          application_version: scope.application_version,
          device_id: approval.paired.device_id,
          account: call.detail.account_label,
        }
  const result =
    scope.location !== 'cloud_browser'
      ? call.status === 'succeeded' &&
        local?.status === 'completed' &&
        local.events.at(-1)?.stage === 'verified'
        ? resultFor(call, scope)
        : undefined
      : call.status === 'succeeded' &&
          last?.event === 'verified' &&
          last.proof &&
          steps.some(
            (step) =>
              step.generation === last.generation &&
              step.event === 'verify' &&
              step.proof === last.proof,
          ) &&
          steps.some(
            (step) =>
              step.generation === last.generation &&
              step.event === 'response' &&
              step.step === 3 &&
              step.proof,
          )
        ? resultFor(call, scope)
        : undefined
  return (
    <>
      {view && (
        <div className="min-w-0 space-y-1 text-sm [overflow-wrap:anywhere]">
          <p>
            {t('viewBasis', {
              label: view.result_label,
              time: new Date(view.verified_at).toLocaleString(locale),
            })}
          </p>
          <p>
            {t('viewAction')} <bdi>{view.call_id}</bdi>
          </p>
          {call.status === 'failed' && scope.location === 'cloud_browser' && view.entry_changed && (
            <p role="status">{t('entryChanged')}</p>
          )}
          {call.status === 'awaiting_approval' && (
            <p>{t('viewLimit', { time: new Date(view.valid_until).toLocaleString(locale) })}</p>
          )}
        </div>
      )}
      {result && (
        <div className="bg-muted/50 space-y-1 rounded-md p-3">
          <p className="font-medium">
            {scope.location === 'cloud_browser' ? t('verified') : l('verified')}
          </p>
          <p>
            {scope.input_label} · <bdi>{result.key}</bdi>
          </p>
          {typeof result.value === 'string' ? (
            <p>
              {scope.result_label} · <strong>{result.value}</strong>
            </p>
          ) : (
            <div className="space-y-1 [overflow-wrap:anywhere]">
              <p>
                {scope.result_label} ·{' '}
                <strong>
                  <bdi>{result.value.name}</bdi>
                </strong>
              </p>
              <p>
                {t('listedVersion', { version: result.value.version, size: result.value.bytes })}
              </p>
              <p className="font-mono text-xs">SHA-256 {result.value.sha256}</p>
              <p>{t('listedOnly')}</p>
              {allowOriginal &&
                call.connection_id &&
                !call.detail.execution_kind &&
                !('method' in call.detail && call.detail.method) &&
                origin && (
                  <ProgramOriginal
                    owner={call.owner_actor_id}
                    source={{
                      session_id: call.session_id,
                      call_id: call.id,
                      ...origin,
                      key: result.key,
                      file: result.value,
                    }}
                  />
                )}
            </div>
          )}
        </div>
      )}
      {call.status === 'unknown' && <p role="status">{t('unknown')}</p>}
      {call.status === 'succeeded' && !result && <p role="status">{t('check')}</p>}
      {local && scope.location !== 'cloud_browser' && <LocalTrace call={call} progress={local} />}
      {last && scope.location === 'cloud_browser' && (
        <details className="min-w-0 text-sm [overflow-wrap:anywhere]">
          <summary className="min-h-11 cursor-pointer py-3">
            {t('trace', { n: steps.length })}
          </summary>
          <p>{t('action', { id: call.id, generation: last.generation })}</p>
          <ol className="divide-y">
            {steps.map((step) => (
              <li
                className="space-y-1 py-2"
                key={step.generation + '-' + step.step + '-' + step.event}
              >
                <p className="font-medium">
                  {t('events.' + step.event)} ·{' '}
                  {step.step === 3 || step.step === 4 ? scope.result_path : scope.site}
                </p>
                <time dateTime={step.recorded_at}>
                  {new Date(step.recorded_at).toLocaleString(locale)}
                </time>
                {step.proof && (
                  <p className="text-muted-foreground font-mono text-xs">SHA-256 {step.proof}</p>
                )}
              </li>
            ))}
          </ol>
        </details>
      )}
    </>
  )
}
