// 设置页用的契约：模型 key、新对话的默认、我的沙箱。字段以 knowbench-backend 的接口为真源。
// 带密钥的字段一律不认：多出来就当契约不符（宁可页面报错，也不让密钥进页面）。
import { z } from 'zod'

const uuid = z.uuid()
const revision = z.string().regex(/^[a-f0-9]{64}$/)
const expiry = z.iso.datetime({ offset: true }).nullable().optional()
const relayUrl = z.string().refine((value) => {
  try {
    const u = new URL(value)
    return (
      ['ws:', 'wss:'].includes(u.protocol) &&
      !u.username &&
      !u.password &&
      !u.search &&
      !u.hash &&
      !/\s/.test(value)
    )
  } catch {
    return false
  }
})
export const agentDownloadSchema = z
  .object({
    contract_version: z.literal(2),
    download: z
      .object({
        url: z.string().refine((value) => {
          try {
            const u = new URL(value)
            return (
              u.protocol === 'https:' &&
              !u.username &&
              !u.password &&
              !u.search &&
              !u.hash &&
              !/[\s\\]/.test(value)
            )
          } catch {
            return false
          }
        }),
        version: z.string().regex(/^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][A-Za-z0-9.-]+)?$/),
        zip_sha256: revision,
        manifest_sha256: revision,
        codex_version: z.string().regex(/^[0-9]+\.[0-9]+\.[0-9]+$/),
        size_bytes: z.number().int().positive(),
      })
      .strict()
      .nullable(),
  })
  .strict()
export type AgentDownload = NonNullable<z.infer<typeof agentDownloadSchema>['download']>

export const installCommandSchema = z
  .object({
    command: z.string().min(1),
    expires_at: z.iso.datetime({ offset: true }),
  })
  .strict()

const pendingPairingSchema = z
  .object({
    status: z.literal('pending'),
    id: z.string().min(1),
    machine_name: z.string(),
    os: z.string(),
    agent_version: z.string(),
    codex_version: z.string(),
    source_ip: z.string().nullable(),
    requested_seconds_ago: z.number().int().nonnegative(),
    replaces_machine: z.string().nullable(),
  })
  .strict()

export const pairingLookupSchema = z.discriminatedUnion('status', [
  pendingPairingSchema,
  z
    .object({
      status: z.enum(['issuing', 'unconfirmed', 'approved', 'denied', 'delivered', 'expired']),
      id: z.string().min(1),
      machine_name: z.string(),
    })
    .strict(),
])

export const pairingApprovalSchema = z
  .object({
    status: z.literal('approved'),
    machine_name: z.string(),
  })
  .strict()

export const pairingDenialSchema = z.object({ status: z.literal('denied') }).strict()

export type InstallCommand = z.infer<typeof installCommandSchema>
export type PairingLookup = z.infer<typeof pairingLookupSchema>

export const aiRoleSchema = z.enum([
  'interactor',
  'planner',
  'executor',
  'reviewer',
  'synthesizer',
  'coordinator',
])

const roleBinding = z
  .object({
    ai_role: aiRoleSchema,
    credential_id: uuid.optional(),
    connection_name: z.string().optional(),
    role_version: z.string().min(1),
    provider: z.string().min(1),
    model: z.string().min(1),
  })
  .strict()

export const prefsSchema = z.strictObject({
  contract_version: z.literal(2),
  revision: z.number().int().nonnegative(),
  basis: revision,
  model: z.string().min(1),
  model_options: z.array(
    z
      .object({
        credential_id: uuid,
        provider: z.string(),
        model: z.string(),
        connection_name: z.string(),
        sandbox: z.boolean(),
        review: z.boolean(),
      })
      .strict(),
  ),
  role_models: z
    .array(roleBinding)
    .length(aiRoleSchema.options.length)
    .refine((rows) => new Set(rows.map((row) => row.ai_role)).size === rows.length),
  approval_policy: z.enum(['untrusted', 'on-request', 'never']),
})

const pin = z.strictObject({ provider: z.string(), model: z.string(), credential_id: uuid })
export type ModelPin = z.infer<typeof pin>
export const preferenceReceiptSchema = z.strictObject({
  revision: z.number().int().positive(),
  operation: uuid,
  at: z.iso.datetime({ offset: true }),
  approval_policy: z.enum(['untrusted', 'on-request', 'never']),
  role_bindings: z.partialRecord(aiRoleSchema, pin),
  reviewer: pin.nullable(),
})
export const savedPreferencesSchema = z
  .strictObject({ preferences: prefsSchema, receipt: preferenceReceiptSchema })
  .refine((s) => s.receipt.revision === s.preferences.revision)

const changeTime = z.iso.datetime({ offset: true })
const changeNumber = z.number().int().positive()
export const credentialSchema = z.strictObject({
  id: uuid,
  connection_id: uuid,
  revision: changeNumber,
  provider: z.string(),
  hint: z.string().max(4),
  model_names: z.array(z.string()),
  connection_name: z.string().nullable(),
  status: z.enum(['active', 'unverified', 'revoked']),
  sandbox_id: uuid.nullable(),
  base_url: z.string().nullable(),
  created_at: changeTime,
  updated_at: changeTime,
  revoked_at: changeTime.nullable(),
})
export const connectionsSchema = z.strictObject({
  contract_version: z.literal(2),
  credentials: z.array(credentialSchema),
  has_active: z.boolean(),
  cursor: z
    .string()
    .regex(/^[0-9]{20}\.[a-f0-9]{32}$/)
    .nullable(),
})
export const impactSchema = z
  .strictObject({
    id: uuid,
    revision: changeNumber,
    basis: revision,
    connection: credentialSchema,
    roles: z.array(aiRoleSchema),
    sandboxes: z.array(uuid),
    tasks: z.array(uuid),
    trials: z.array(uuid),
  })
  .refine((i) => i.connection.id === i.id && i.connection.revision === i.revision)
export const connectionReceiptSchema = z.strictObject({
  operation: uuid,
  id: uuid,
  connection_id: uuid,
  revision: changeNumber,
  at: changeTime,
  action: z.enum(['create', 'update', 'revoke']),
})
export type Impact = z.infer<typeof impactSchema>
export type ConnectionReceipt = z.infer<typeof connectionReceiptSchema>

export const provisionedSandboxSchema = z
  .object({
    provision_revision: uuid.nullable().optional(),
    sandbox_id: uuid.nullable().optional(),
    app_server_url: z.string().optional(),
    status: z.string().nullable().optional(),
    ready: z.boolean().optional(),
    relay: z
      .object({
        url: relayUrl,
        user: z.string().regex(/^[a-zA-Z0-9_-]+$/),
        agent_token: z.string().nullable(),
        agent_token_expires_at: expiry,
        identity_revision: revision.optional(),
      })
      .optional(),
    relay_user: z.string().optional(),
    agent_token_expires_at: expiry,
    identity_revision: revision.optional(),
    credential_hint: z.string().optional(),
    sandbox_rolled: z.boolean().optional(),
  })
  .loose()
  .refine((s) => !('app_server_token' in s) && !('model_key' in s), {
    message: 'sandbox must not carry secrets',
  })

export const problemSchema = z
  .object({
    code: z.string(),
    status: z.number().int().optional(),
    detail: z.string().optional(),
  })
  .loose()

export type Prefs = z.infer<typeof prefsSchema>
export type Credential = z.infer<typeof credentialSchema>
export type ProvisionedSandbox = z.infer<typeof provisionedSandboxSchema>
