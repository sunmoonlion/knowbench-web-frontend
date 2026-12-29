'use client'

import { useTranslations } from 'next-intl'
import type { Selection } from '@/lib/workbench/capabilities'

export function operationIndex(value: Selection) {
  return new Map(
    value.operation_accounts.flatMap((account) =>
      account.tools.map((tool) => [tool.key, { account, tool }] as const),
    ),
  )
}

function replaced(value: Selection, key: string) {
  return value.issues.some(
    (item) =>
      item.ref === key && (item.code === 'revision_changed' || item.code === 'operation_changed'),
  )
}

export function savedOperations(value: Selection): Record<string, string> {
  const index = operationIndex(value)
  return Object.fromEntries(
    value.tools.map((key) => [
      key,
      replaced(value, key) ? '' : (index.get(key)?.tool.selection_proof ?? ''),
    ]),
  )
}

export function TurnOperations({
  value,
  index,
}: {
  value: Selection
  index: ReturnType<typeof operationIndex>
}) {
  const t = useTranslations('capabilities')
  const { turn, prepared_revision: prepared, preparation } = value
  function name(key: string) {
    const pair = index.get(key)
    if (!pair || replaced(value, key)) return t('priorTool', { key: key.slice(-8) })
    const { account, tool } = pair
    return [account.connection_name, account.account_label, tool.label?.wording?.title, tool.name]
      .filter(Boolean)
      .join(' · ')
  }
  const pending =
    !!value.tools.length && (prepared !== value.revision || preparation === 'not_prepared')
  return (
    <section
      className="space-y-2 rounded-lg border p-3 [overflow-wrap:anywhere]"
      aria-label={t('scope')}
    >
      <h3 className="font-medium">{t('revision', { revision: value.revision })}</h3>
      {value.tools.length > 0 && (
        <ul className="space-y-1">
          {value.tools.map((key) => (
            <li key={key}>{name(key)}</li>
          ))}
        </ul>
      )}
      {pending && <p role="status">{t('savedForNext')}</p>}
      {value.issues.length > 0 && (
        <div role="alert" className="space-y-1 text-amber-700">
          <p>{t('conversationCapabilitiesExcluded')}</p>
          <ul>
            {value.issues.map((issue, i) => (
              <li key={i}>
                {value.tools.includes(issue.ref) && <span>{name(issue.ref)} · </span>}
                {t.has(`issue.${issue.code}`) ? t(`issue.${issue.code}`) : issue.code}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="border-t pt-2">
        {t('preparation')} ·{' '}
        {t.has(`state.${preparation}`) ? t(`state.${preparation}`) : t('mount.unverified')}
        {prepared !== null && ' · ' + t('preparedRevision', { revision: prepared })}
      </p>
      {turn && (
        <>
          <p>{t('turnRef', { turn: turn.turn_id })}</p>
          {turn.load && (
            <p>
              {t('preparedTools', {
                candidates: turn.load.candidates,
                count: turn.load.declarations,
                bytes: turn.load.declaration_bytes,
              })}
            </p>
          )}
          {turn.load?.search_only ? (
            <p role="status">{t('searchOnly', { count: turn.load.searches })}</p>
          ) : turn.operations.length ? (
            <>
              <ul className="divide-y">
                {turn.operations.map((op) => {
                  const account = value.operation_accounts.find(
                    (a) => a.connection_id === op.connection_id && a.revision === op.revision,
                  )
                  return (
                    <li key={op.connection_id + '/' + op.name} className="space-y-1 py-2">
                      <p>
                        {account
                          ? account.connection_name + ' · ' + account.account_label
                          : t('priorConnection', {
                              id: op.connection_id.slice(-8),
                              revision: op.revision,
                            })}{' '}
                        · {op.name}
                      </p>
                      <p className="font-medium">{t(`mount.${op.state}`)}</p>
                      <p>
                        {op.records === null
                          ? t('callsUnverified')
                          : op.records === 0
                            ? t('noCalls')
                            : t('callRecords', { count: op.records })}
                      </p>
                      {op.latest && (
                        <p className="select-all">{t('lastRecord', { id: op.latest })}</p>
                      )}
                    </li>
                  )
                })}
              </ul>
            </>
          ) : (
            <p>{t('noTurnOperations')}</p>
          )}
        </>
      )}
    </section>
  )
}
