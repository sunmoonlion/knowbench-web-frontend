// 设置页接口：模型 key 与新对话默认值；机器接入由 machines 管理。
import {
  connectionReceiptSchema,
  impactSchema,
  prefsSchema,
  savedPreferencesSchema,
  preferenceReceiptSchema,
  type ModelPin,
  type Impact,
  type Prefs,
} from '@/contracts/workbench-settings'
import { getJson, sendJson } from '@/lib/workbench/http'

type Fetch = typeof fetch

export function fetchPrefs(fetchImpl: Fetch = fetch): Promise<Prefs> {
  return getJson(prefsSchema, '/api/workbench/prefs', fetchImpl)
}
export function savePrefs(
  prefs: Pick<Prefs, 'revision' | 'basis'> & {
    operation: string
    approval_policy?: Prefs['approval_policy']
    role_bindings?: Record<string, ModelPin | null>
  },
  csrfToken: string,
  fetchImpl: Fetch = fetch,
) {
  return sendJson(
    savedPreferencesSchema,
    '/api/workbench/prefs',
    { csrfToken, method: 'PUT', body: prefs },
    fetchImpl,
  )
}
export function readPreferenceReceipt(operation: string) {
  return getJson(
    preferenceReceiptSchema,
    '/api/workbench/prefs/receipts/' + encodeURIComponent(operation),
  )
}

const root = '/api/workbench/credentials'
export type Recipient = {
  connection_name: string
  provider: string
  model_names: string[]
  base_url: string | null
  api_key?: string
  sandbox_id: string | null
}
type Change = { operation: string } & (
  | { kind: 'create'; input: Recipient & { api_key: string } }
  | { kind: 'update'; impact: Impact; input: Recipient }
  | { kind: 'revoke'; impact: Impact }
)
export function changeModelConnection(change: Change, csrfToken: string, fetchImpl: Fetch = fetch) {
  const { operation } = change
  if (change.kind === 'create') {
    return sendJson(
      connectionReceiptSchema,
      root,
      { csrfToken, body: { operation, ...change.input } },
      fetchImpl,
    )
  }
  const { id, revision, basis } = change.impact
  const url = root + '/' + encodeURIComponent(id)
  const proof = { operation, revision, basis }
  return change.kind === 'update'
    ? sendJson(
        connectionReceiptSchema,
        url,
        { csrfToken, method: 'PUT', body: { ...change.input, ...proof } },
        fetchImpl,
      )
    : sendJson(connectionReceiptSchema, url + '/disable', { csrfToken, body: proof }, fetchImpl)
}
export function checkConnection(id: string) {
  return getJson(impactSchema, root + '/' + encodeURIComponent(id) + '/impact')
}
export function readConnectionReceipt(operation: string) {
  return getJson(connectionReceiptSchema, root + '/receipts/' + encodeURIComponent(operation))
}
