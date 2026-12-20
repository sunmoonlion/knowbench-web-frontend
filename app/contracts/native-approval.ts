import { z } from 'zod'

const nativeDecision = z.enum(['accept', 'decline', 'cancel'])

export function isNativeDecision(value: unknown): value is z.infer<typeof nativeDecision> {
  return nativeDecision.safeParse(value).success
}

const file = z.object({
  path: z.string().min(1),
  type: z.enum(['add', 'update', 'delete']),
})

const scope = z.object({
  task_id: z.string().uuid(),
  session_id: z.string().uuid(),
  step_title: z.string(),
  step_number: z.number().int().positive(),
  task_title: z.string(),
  actor: z.string(),
  environment_name: z.string(),
  root: z.string(),
  operation: z.union([
    z.object({ command: z.string(), cwd: z.string() }),
    z.object({ files: z.array(file).min(1) }),
  ]),
})
export type PermissionScope = z.infer<typeof scope>

export const nativeSubject = z
  .object({
    approval_kind: z.literal('codex'),
    registry_action: z.enum(['command', 'file_change', 'permissions', 'mcp_tool_call']),
    threadId: z.string().nullish(),
    turnId: z.string().nullish(),
    itemId: z.string().nullish(),
    request_id: z.string(),
    command: z.string().nullish(),
    cwd: z.string().nullish(),
    reason: z.string().nullish(),
    environment_name: z.string().nullish(),
    environmentId: z.string().nullish(),
    grantRoot: z.string().nullish(),
    permissions: z.unknown().optional(),
    mcp: z
      .object({
        service: z.string().min(1),
        operation: z.string().min(1),
        account: z.string().nullish(),
        revision: z.number().int().positive(),
        arguments_digest: z.string().regex(/^[a-f0-9]{64}$/),
      })
      .optional(),
    changes: z
      .array(file.extend({ move_path: z.string().nullish(), diff: z.string().min(1) }))
      .nullish(),
    task_permission: scope.extend({ digest: z.string().regex(/^[a-f0-9]{64}$/) }).optional(),
  })
  .refine((s) =>
    s.registry_action === 'mcp_tool_call'
      ? Boolean(
          s.mcp &&
          s.itemId &&
          s.threadId &&
          s.turnId &&
          !s.task_permission &&
          !s.command &&
          !s.changes &&
          !s.permissions,
        )
      : !s.mcp,
  )

export type NativeSubject = z.infer<typeof nativeSubject>

const permission = z.object({
  id: z.string().uuid(),
  scope,
  created_at: z.string(),
  activated_at: z.string().nullable(),
  revoked_at: z.string().nullable(),
  expired_at: z.string().nullable(),
  request_id: z.string(),
  turn_id: z.string(),
  item_id: z.string(),
})
export const permissionList = z
  .object({
    task_id: z.string().uuid(),
    count: z.number().int().nonnegative(),
    active: z.array(permission),
    history: z.array(permission),
  })
  .refine(
    (r) =>
      r.count === r.active.length &&
      new Set([...r.active, ...r.history].map((row) => row.id)).size ===
        r.active.length + r.history.length &&
      [...r.active, ...r.history].every((g) => g.scope.task_id === r.task_id) &&
      r.active.every((g) => g.activated_at && !g.revoked_at && !g.expired_at),
  )
