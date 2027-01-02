// 工作台契约 v2：聊天、工作、专家三个功能的页面用的。字段以 knowbench-backend 的接口为真源。
// 这些写法由 `tests/unit/workbench-contract-samples.test.ts` 对着预览样例（真后端录下来的返回）逐份检查。
import { z } from 'zod'
import { scriptUsage } from '@/components/issue-evidence/contract'

export const WORKBENCH_CONTRACT_VERSION = 2 as const

const uuid = z.uuid()
const record = z.record(z.string(), z.unknown())

// 三种对话：聊天、工作、专家（0017，所有者 2026-10-11）
export const conversationKindSchema = z.enum(['chat', 'work', 'expert'])
export type ConversationKind = z.infer<typeof conversationKindSchema>

export const conversationSchema = z
  .object({
    id: uuid,
    kind: conversationKindSchema,
    project_id: uuid.nullable(),
    title: z.string().nullable(),
    environment_id: uuid.nullable(),
    project_root: z.string().nullable(),
    thread_id: z.string().nullable(),
    state_version: z.number().int().nonnegative().optional(),
    wheel: z.enum(['user', 'runtime']),
    active_task_id: uuid.nullable(),
    created_at: z.string(),
    last_active_at: z.string().nullable(),
    // 怎么来的：direct_answer 是找专家没找到、用户让自己的模型直接答的（请专家方案设计第 4.9 节）
    origin: z.enum(['direct_answer']).nullable().optional(),
  })
  .loose()
export type Conversation = z.infer<typeof conversationSchema>

export const workReviewSchema = z.strictObject({
  kind: z.literal('work'),
  session_id: uuid,
  project_id: uuid,
  project_title: z.string(),
  environment_id: uuid,
  environment_name: z.string(),
  directory: z.string().min(1),
  sandbox_id: uuid,
  expected_revision: z.number().int().nonnegative(),
  cursor: z.number().int().nonnegative(),
  selection_revision: z.number().int().nonnegative(),
  capabilities: z.array(z.string()),
  scope_digest: z.string().regex(/^[a-f0-9]{64}$/),
})
export type WorkReview = z.infer<typeof workReviewSchema>

export const conversationsSchema = z.object({ sessions: z.array(conversationSchema) }).loose()

// 这段对话里等着用户答复的事。能选什么、每一项怎么说，由后端给
export const waitingSchema = z
  .object({
    id: uuid,
    kind: z.string(),
    target_state_version: z.number().int().nullable().optional(),
    subject_digest: z.string().nullable().optional(),
    prompt: z
      .object({
        options: z
          .array(
            z.union([
              z.object({ id: z.string().min(1), label: z.string() }),
              z
                .object({ value: z.string().min(1), label: z.string() })
                .transform(({ value, label }) => ({ id: value, label })),
            ]),
          )
          .optional(),
      })
      .loose(),
  })
  .loose()
export type Waiting = z.infer<typeof waitingSchema>

export const conversationViewSchema = z
  .object({ session: conversationSchema, pending_interactions: z.array(waitingSchema) })
  .loose()

export const workspaceSchema = z
  .object({
    environment_id: uuid,
    environment_name: z.string(),
    online: z.boolean(),
    root: z.string(),
  })
  .loose()
export type Workspace = z.infer<typeof workspaceSchema>
export const workspacesSchema = z.object({ workspaces: z.array(workspaceSchema) }).loose()

export const projectSchema = z
  .object({
    id: uuid,
    environment_id: uuid.nullable(),
    workspace_root: z.string().nullable(),
    path: z.string().nullable(),
    title: z.string(),
    directory: z.string().nullable(),
    directory_status: z.enum(['unbound', 'unverified', 'verified']).optional(),
    archived: z.boolean(),
    conversations: z.number().int(),
    last_active_at: z.string().nullable(),
    environment_name: z.string().nullable(),
    online: z.boolean(),
  })
  .loose()
export type Project = z.infer<typeof projectSchema>
export const projectsSchema = z.object({ projects: z.array(projectSchema) }).loose()

const namedSchema = z.object({ id: uuid, title: z.string().nullable() }).loose()

const requestOriginSchema = z
  .object({
    step_id: z.string(),
    step_version: z.string().nullable(),
  })
  .nullable()
  .optional()

export const pendingSchema = z
  .object({
    interaction_id: uuid,
    attempt_id: uuid.nullable().optional(),
    target_state_version: z.number().int().nullable().optional(),
    kind: z.string(),
    expires_at: z.string().nullable().optional(),
    status: z.string(),
    where: z
      .object({
        project: namedSchema.nullable(),
        task: z
          .object({ id: uuid, question: z.string(), expert: z.string() })
          .loose()
          .nullable()
          .optional(),
        step: z
          .object({ index: z.number().int(), title: z.string() })
          .loose()
          .nullable()
          .optional(),
        conversation: namedSchema.extend({ kind: conversationKindSchema }).loose().nullable(),
        origin: requestOriginSchema,
        about: z.string().nullable(),
      })
      .loose(),
    why: z.string().nullable(),
    created_at: z.string(),
  })
  .loose()
export type Pending = z.infer<typeof pendingSchema>
// The recorded pre-pagination preview has no counters or cursor.
const pageFields = {
  total: z.number().int().nonnegative().optional(),
  project_counts: z.record(uuid, z.number().int().nonnegative()).optional(),
  next: uuid.nullable().optional(),
}
export const pendingListSchema = z
  .object({ interactions: z.array(pendingSchema), ...pageFields })
  .loose()

export const machineSchema = z
  .object({
    id: uuid,
    name: z.string(),
    status: z.string(),
    roots: z.array(z.string()),
    agent_version: z.string().nullable().optional(),
    command_release: z.strictObject({
      status: z.enum(['aligned', 'missing', 'mismatch']),
      link: z.string().min(1).max(64),
      codex: z.string().min(1).max(64),
    }),
    codex_version: z.string().nullable().optional(),
    last_seen_at: z.string().nullable().optional(),
    created_at: z.string().nullable().optional(),
    // 0.5.2 起（账 143）：设备编号认「这台电脑上的这一份本地 link」；主机名对不上第一次登记的，配置像是拷来的
    device_id: z.string().nullable().optional(),
    host: z.string().nullable().optional(),
    os: z.string().nullable().optional(),
    first_host: z.string().nullable().optional(),
    // 这台机器自己定的上限：只能在那台机器上改，网页只显示
    ceiling: z
      .object({ sandbox: z.string().optional(), network: z.boolean().optional() })
      .loose()
      .optional(),
  })
  .loose()
export type Machine = z.infer<typeof machineSchema>
export const machinesSchema = z.object({ environments: z.array(machineSchema) }).loose()

// 打开工作台时的核对（账 143）：配给当前账号的那份本地 link 在哪台机器上（带编号乙）、配置像不像拷来的、令牌哪天到期
export const localLinkSchema = z
  .object({
    assigned: machineSchema.nullable(),
    copied: z.boolean(),
    token_expires_at: z.string().nullable(),
  })
  .loose()
export type LocalLink = z.infer<typeof localLinkSchema>

export const sandboxesSchema = z
  .object({ sandboxes: z.array(z.object({ id: uuid, status: z.string() }).loose()) })
  .loose()

// ---------------- 事件 ----------------
export const conversationEventSchema = z
  .object({
    id: uuid,
    session_id: uuid,
    cursor: z.number().int(),
    previous_visible_cursor: z.number().int().nonnegative().optional(),
    kind: z.string(),
    type: z.string(),
    payload: record,
    task_id: uuid.nullable(),
    attempt_id: uuid.nullable(),
    created_at: z.string(),
  })
  .loose()
export type ConversationEvent = z.infer<typeof conversationEventSchema>

const modelLabel = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:/-]*$/)
const blobId = z
  .string()
  .regex(/^[a-f0-9]{40}$/)
  .refine((id) => !/^0+$/.test(id))
export const fileVersionsSchema = z.strictObject({
  session_id: uuid,
  source_id: uuid,
  thread_id: z.string().min(1).nullable(),
  turn_id: z.string().min(1).nullable(),
  versions: z.array(
    z
      .strictObject({
        index: z.number().int().nonnegative(),
        before: blobId.nullable(),
        after: blobId.nullable(),
      })
      .refine((row) => row.before !== row.after),
  ),
})

export const billingReceiptSchema = z.strictObject({
  reference: uuid,
  currency: z.enum(['CNY', 'USD']),
  kind: z.enum(['conversation', 'instruction', 'script']),
  occurred: z.iso.datetime({ offset: true }),
})
export type BillingReceipt = z.infer<typeof billingReceiptSchema>

export const executionEvidenceSchema = z.strictObject({
  script_usage: scriptUsage.optional(),
  receipts: z.array(billingReceiptSchema),
  source_id: uuid,
  session_id: uuid,
  path: z.enum(['agent', 'program', 'unknown']),
  operation_status: z
    .enum([
      'awaiting_approval',
      'pending_dispatch',
      'not_dispatched',
      'dispatching',
      'succeeded',
      'failed',
      'declined',
      'cancelled',
      'expired',
      'unknown',
    ])
    .nullish(),
  planned: z.strictObject({ provider: modelLabel, model: modelLabel }).nullable(),
  reported_model: modelLabel.nullable(),
  reported_provider: modelLabel.nullable(),
  reported_family: modelLabel.nullable(),
  member: z.enum(['original', 'separate']).nullish(),
  isolation_check: z.enum(['verified', 'unverified']).nullish(),
  family_check: z.enum(['different', 'same', 'unverified', 'model_changed']).nullish(),
  enabled_tools: z.array(modelLabel).max(256).nullable(),
  model_source: z.enum(['provider', 'executor', 'conflict']).nullable(),
  calls: z
    .partialRecord(
      z.enum(['command', 'file_change', 'permissions', 'web_search', 'question', 'tool']),
      z.number().int().positive(),
    )
    .nullable(),
  reported_tokens: z.number().int().nonnegative().nullable(),
  ledger_amount: z
    .string()
    .regex(/^\d+(?:\.\d+)?$/)
    .nullable(),
  ledger_currency: z.string().min(1).max(12).nullable(),
})
export type ExecutionEvidence = z.infer<typeof executionEvidenceSchema>

export const eventsPageSchema = z
  .object({
    linked_cursors: z.boolean().optional(),
    events: z.array(conversationEventSchema),
    next_cursor: z.number().int().nullable(),
    access_revision: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
  })
  .loose()

// ---------------- 花费 ----------------
const tokensSchema = z.object({
  input: z.number().int(),
  cached_input: z.number().int(),
  cache_write: z.number().int(),
  output: z.number().int(),
  total: z.number().int(),
})
export type Tokens = z.infer<typeof tokensSchema>

// 每一条用量事件里带的金额。没有单价的模型：priced 为 false，金额是空的
export const callCostSchema = z
  .object({
    currency: z.string(),
    model: z.string().nullable(),
    priced: z.boolean(),
    call: z.string().nullable(),
    turn: z.string().nullable(),
    call_tokens: tokensSchema,
    turn_tokens: tokensSchema,
    estimated: z.boolean(),
  })
  .loose()
export type CallCost = z.infer<typeof callCostSchema>

export const usageSchema = z
  .object({
    receipts: z.array(billingReceiptSchema),
    pending_receipts: z.number().int().nonnegative(),
    price: z
      .object({
        model: z.string().nullable(),
        priced: z.boolean(),
        currency: z.string(),
        as_of: z.string(),
        per_million: z
          .object({
            input: z.string(),
            cached_input: z.string(),
            cache_write: z.string(),
            output: z.string(),
          })
          .nullable(),
        source: z.string(),
        estimated: z.boolean(),
      })
      .loose(),
    currency: z.string().nullable().optional(),
    cost: z.string().nullable(),
    tokens: tokensSchema,
    calls: z.number().int(),
    turns: z.array(
      z
        .object({
          turn_id: z.string().nullable(),
          currency: z.string().nullable().optional(),
          calls: z.number().int(),
          cost: z.string().nullable(),
          tokens: tokensSchema,
          at: z.string().nullable().optional(),
        })
        .loose(),
    ),
  })
  .loose()
export type Usage = z.infer<typeof usageSchema>

// ---------------- 改动类请求的答复 ----------------
export const turnReceiptSchema = z
  .object({
    request_id: uuid,
    entry: z.enum(['first', 'followup']),
    kind: conversationKindSchema,
    session_id: uuid,
    session_revision: z.number().int().nonnegative(),
    project_id: uuid.nullable(),
    cursor: z.number().int().positive(),
    command_id: uuid,
    status: z.enum([
      'accepted',
      'started',
      'finished',
      'cancelled',
      'verification_required',
      'version_hold',
      'project_hold',
      'device_hold',
    ]),
    turn_id: z.string().nullable(),
    blocking_session: uuid.optional(),
  })
  .strict()
export const stopReceiptSchema = z
  .object({
    operation_id: z.uuid().nullable(),
    request_id: z.string().min(1),
    turn_id: z.string().nullable(),
    status: z.enum(['cancelled', 'pending', 'finished', 'verification_required']),
  })
  .strict()
export const turnAcceptedSchema = z.object({ request_id: z.string() }).loose()
export const acceptedSchema = z.object({}).loose()

export const problemSchema = z.object({ code: z.string() }).loose()

// ---------------- 专家：委托的步骤与进度 ----------------
const checkSchema = z
  .object({
    label: z.string(),
    pass: z.boolean().nullable().optional(),
    message: z.string().optional(),
  })
  .loose()

const afterRejectionSchema = z
  .object({
    reworks: z.number().int(),
    then: z.string(),
    back_to: z.number().int().nullable(),
    text: z.string(),
  })
  .loose()

const attemptSchema = z
  .object({
    attempt_id: z.string(),
    n: z.number().int(),
    outcome: z.string(),
    spent: z.string().nullable(),
    checks: z.array(checkSchema),
    tools: z.record(z.string(), z.number()),
    // 只有单取一步的时候才带：交回了什么、过程
    // 一次都还没交回的时候是空的
    returned: z
      .object({
        artifact: z.string().nullable(),
        content: z.unknown(),
        raw: z.string().nullable().optional(),
        // 字段各叫什么。没登记的字段不在里面
        labels: z.record(z.string(), z.string()).optional(),
      })
      .loose()
      .nullable()
      .optional(),
    process: z
      .array(
        z
          .object({
            kind: z.string(),
            name: z.string(),
            dataset: z.string().nullable(),
            brief: z.string(),
            ok: z.boolean(),
          })
          .loose(),
      )
      .optional(),
  })
  .loose()
export type Attempt = z.infer<typeof attemptSchema>

export const stepStatusSchema = z.enum([
  'pending',
  'running',
  'accepted',
  'reworking',
  'went_back',
  'redo',
  'waiting',
  'failed',
  'cancelled',
  'not_reached',
])
export type StepStatus = z.infer<typeof stepStatusSchema>

export const runStepSchema = z
  .object({
    index: z.number().int(),
    title: z.string(),
    summary: z.string(),
    why: z.string(),
    uses: z.array(z.object({ step: z.number().int().nullable(), title: z.string() }).loose()),
    tools: z.array(z.string()),
    checks: z.array(checkSchema),
    after_rejection: afterRejectionSchema,
    status: stepStatusSchema,
    attempts: z.array(attemptSchema),
    times: z.number().int(),
    rejected: z.number().int(),
    spent: z.string().nullable(),
    data: z
      .object({
        dataset: z.string().nullable().optional(),
        data_version: z.string().nullable().optional(),
        as_of: z.string().nullable().optional(),
      })
      .loose()
      .nullable(),
    selection_reason: z.string().optional(),
    method_instance: z.string().optional(),
    current_result: z
      .object({ id: uuid, version: z.number().int().positive(), digest: z.string() })
      .nullable()
      .optional(),
  })
  .loose()
export type RunStep = z.infer<typeof runStepSchema>

const budgetSchema = z
  .object({
    limit: z.string().nullish(),
    reserved: z.string(),
    left: z.string().nullable(),
    availability_pending: z.literal(true).optional(),
    currency: z.string(),
    used: z.string(),
    running: z.string(),
    spent: z.string().nullable(),
    estimated: z.boolean(),
  })
  .loose()

export const runSheetSchema = z
  .object({
    task_id: uuid,
    session_id: uuid,
    project_id: uuid.nullable(),
    expert: z.object({ id: z.string(), name: z.string() }).loose(),
    question: z.string(),
    state: z.string(),
    state_word: z.string().nullable(),
    waiting_reason: z.string().nullable(),
    // 用户点了停止、还没收住（正在打断那一轮）
    cancel_requested: z.boolean().optional(),
    reason_text: z.string(),
    budget: budgetSchema,
    data: z
      .object({
        dataset: z.string().nullable().optional(),
        data_version: z.string().nullable().optional(),
        as_of: z.string().nullable().optional(),
      })
      .loose()
      .nullable(),
    // 请专家时选的、钉进这件委托的数据（SDD 0042）
    confirmed_models: z
      .array(
        z.strictObject({
          role: z.enum(['executor', 'reviewer']),
          role_version: z.string().min(1),
          source: z.enum(['personal', 'default', 'task']),
          model: z.string().min(1),
          provider: z.string().min(1),
          connection_name: z.string().min(1),
          account_suffix: z.string().regex(/^[a-f0-9]{6}$/),
          revision: z.int().positive(),
        }),
      )
      .min(1)
      .max(2)
      .optional(),
    chosen_data: z
      .array(
        z
          .object({
            need: z.string().nullable(),
            name: z.string(),
            source: z.literal('knowbase'),
          })
          .loose(),
      )
      .optional(),
    started_at: z.string().nullable(),
    ended_at: z.string().nullable(),
    active_interaction_id: uuid.nullable(),
    plan: z
      .object({
        version: z.number().int().positive().nullable(),
        planning: z.boolean(),
        reason: z.string().nullable(),
        history: z.array(z.object({ version: z.number().int().positive(), reason: z.string() })),
      })
      .nullable()
      .optional(),
  })
  .loose()
export type RunSheet = z.infer<typeof runSheetSchema>

// 现在在干什么、为什么、没有卡住。话是后端写的；页面只按两个时间算「做了多久」「多久没动静」
export const nowSchema = z
  .object({
    step: z
      .object({
        index: z.number().int(),
        of: z.number().int(),
        title: z.string(),
        summary: z.string(),
        why: z.string(),
      })
      .loose(),
    doing: z.object({ code: z.string(), text: z.string() }).loose(),
    redo: z.string().nullable(),
    since: z.string().nullable(),
    last_event_at: z.string().nullable(),
    held: z.boolean(),
  })
  .loose()
export type Now = z.infer<typeof nowSchema>

const fileOrigin = z.strictObject({ change_id: uuid, opening_id: uuid, attempt_id: uuid })
export type TaskFileOrigin = z.infer<typeof fileOrigin>
const runControlSchema = z.object({
  queued_behind: uuid.nullable().optional(),
  paused: z.boolean().optional(),
  invalid_answers: z.array(uuid).optional(),
  native_turn: z.enum(['awaiting', 'check']).nullish(),
  fees_pending: z.boolean().optional(),
  held_interactions: z.array(uuid).optional(),
  active_calls: z
    .array(z.object({ id: uuid, status: z.enum(['dispatching', 'unknown', 'pending_dispatch']) }))
    .optional(),
  revision: z.number().int().nonnegative(),
  snapshot: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  cancellation: z
    .object({
      turn: z.enum(['none', 'queued', 'requested', 'ended', 'check']),
      fees_pending: z.boolean(),
      calls: z.array(
        z.object({
          id: uuid,
          parent_id: uuid.nullable(),
          attempt_id: uuid.nullable(),
          status: z.enum([
            'awaiting_approval',
            'pending_dispatch',
            'not_dispatched',
            'dispatching',
            'succeeded',
            'failed',
            'declined',
            'unknown',
            'expired',
          ]),
        }),
      ),
    })
    .optional(),
})
export type RunControl = z.infer<typeof runControlSchema>
export const runSchema = z
  .object({
    task: runSheetSchema,
    control: runControlSchema,
    file_origins: z.array(fileOrigin).optional(),
    now: nowSchema.nullable(),
    position: z
      .object({ step: z.number().int(), of: z.number().int(), title: z.string() })
      .loose()
      .nullable(),
    steps: z.array(runStepSchema),
  })
  .loose()
export type Run = z.infer<typeof runSchema>

export const runStepDetailSchema = z.object({ step: runStepSchema }).loose()

// ---------------- 审查面：专家停下来问我 ----------------
const budgetMoney = z.string().regex(/^\d{1,12}(?:\.\d{1,6})?$/)
const nextBudget = z
  .object({
    limit: budgetMoney,
    segment_limit: budgetMoney.nullable(),
    amount: budgetMoney,
  })
  .strict()
const workBudget = z
  .object({
    work_id: uuid,
    currency: z.literal('CNY'),
    limit: budgetMoney.nullable(),
    used: budgetMoney,
    reserved: budgetMoney,
    pending: z.number().int().nonnegative(),
    segment_limit: budgetMoney.nullable(),
    segment_used: budgetMoney,
    segment_reserved: budgetMoney,
    left: budgetMoney.nullable(),
    availability_pending: z.boolean(),
    required: budgetMoney.nullable(),
    change: z.string().nullable(),
    can_increase: z.boolean(),
    can_resume: z.boolean(),
  })
  .strict()

export const reviewSchema = z
  .object({
    interaction: z
      .object({
        interaction_id: uuid,
        attempt_id: uuid.nullable().optional(),
        target_state_version: z.number().int().nullable().optional(),
        kind: z.string(),
        status: z.string(),
        where: z
          .object({
            project: namedSchema.nullable(),
            conversation: namedSchema.extend({ kind: conversationKindSchema }).loose(),
            task: z
              .object({
                id: uuid,
                question: z.string(),
                expert: z.string(),
                state: z.string().nullish(),
              })
              .loose()
              .nullable(),
            step: z.object({ index: z.number().int(), title: z.string() }).loose().nullable(),
            origin: requestOriginSchema,
            about: z.string().nullable(),
          })
          .loose(),
        why: z.string().nullable(),
        failed: z.array(z.object({ label: z.string(), message: z.string() }).loose()),
        pending: z
          .object({
            title: z.string(),
            question: z.string(),
            options: z.array(
              z
                .object({
                  id: z.string(),
                  label: z.string(),
                  consequence: z.string(),
                })
                .loose(),
            ),
          })
          .loose(),
        validity: z.object({ expires_at: z.string().nullable(), after_expiry: z.string() }).loose(),
        decision: z
          .object({
            decided: z.boolean(),
            budget_receipt: nextBudget.optional(),
            resource_operation: uuid.optional(),
            receipt: z
              .discriminatedUnion('kind', [
                z
                  .object({
                    kind: z.literal('business'),
                    call_id: uuid,
                    status: z.enum([
                      'awaiting_approval',
                      'declined',
                      'pending_dispatch',
                      'not_dispatched',
                      'dispatching',
                      'succeeded',
                      'failed',
                      'unknown',
                      'expired',
                    ]),
                  })
                  .strict(),
                z
                  .object({
                    kind: z.literal('codex'),
                    delivery: z.enum(['submitted', 'sent', 'resolved']),
                    outcome: z.enum(['completed', 'failed', 'declined']).nullable(),
                  })
                  .strict(),
              ])
              .optional(),
            chosen: z.string().nullable(),
            label: z.string().nullable().optional(),
            at: z.string().nullable().optional(),
          })
          .loose(),
        // 工具级审批与提问卡多带的：哪一步、后面谁依赖、刚拒绝过、问题清单
        subject: z
          .object({
            digest: z.string().nullable().optional(),
            budget: workBudget.nullish(),
            connector_call_id: uuid.optional(),
            command: z.string().nullable().optional(),
            cwd: z.string().nullable().optional(),
            after_decline: z.boolean().optional(),
            dependents: z
              .array(z.object({ step_id: z.string(), title: z.string() }).loose())
              .optional(),
            questions: z
              .array(
                z
                  .object({
                    id: z.string(),
                    header: z.string(),
                    question: z.string(),
                    options: z.array(
                      z.object({ label: z.string(), description: z.string() }).loose(),
                    ),
                    is_other: z.boolean(),
                    is_secret: z.boolean(),
                  })
                  .loose(),
              )
              .optional(),
          })
          .loose()
          .optional(),
      })
      .loose(),
  })
  .loose()
export type Review = z.infer<typeof reviewSchema>['interaction']

// 一段对话里请过的专家（新的在前）。dossier = 这一次在项目目录里写的底稿：按对话、按次各一格，
// 路径相对项目目录；文件在用户电脑上，是真源，经本机回环口读（所有者 2026-10-14）
export const taskDossierSchema = z
  .object({ folder: z.string(), expert: z.string(), files: z.array(z.string()) })
  .loose()
export type TaskDossier = z.infer<typeof taskDossierSchema>

export const tasksSchema = z
  .object({
    tasks: z.array(
      z
        .object({
          id: uuid,
          state: z.string(),
          created_at: z.string().optional(),
          dossier: taskDossierSchema.nullable().optional(),
        })
        .loose(),
    ),
  })
  .loose()

// ---------------- 专家首页与请专家 ----------------
export const commissionSchema = z.object({
  id: uuid,
  project_id: uuid,
  session_id: uuid,
  task_id: uuid,
  match_id: uuid.nullable(),
  question: z.string(),
  expert: z.string(),
  state: z.string(),
  state_word: z.string().nullable(),
  phase: z.enum([
    'matching',
    'planning',
    'review',
    'execution',
    'delivered',
    'ended',
    'closed',
    'unverified',
  ]),
  pending_ids: z.array(uuid),
  delivered_at: z.string().nullable(),
  partial_count: z.number().int().nonnegative(),
  costs: z.array(z.object({ currency: z.string(), spent: z.string() })),
  cost_verified: z.boolean(),
  created_at: z.string(),
  last_active_at: z.string(),
  ended_at: z.string().nullable(),
})
export type Commission = z.infer<typeof commissionSchema>
export const commissionDetailSchema = commissionSchema.extend({
  delivery: z
    .object({ id: uuid, version: z.number().int().positive(), content: z.unknown() })
    .nullable(),
  history: z
    .array(
      z.object({
        task_id: uuid,
        session_id: uuid,
        role: z.enum(['match', 'revision', 'planning', 'execution', 'standalone', 'unknown']),
        question: z.string(),
        state: z.string(),
        at: z.string(),
        currency: z.string(),
        spent: z.string().nullable(),
      }),
    )
    .min(1),
})
export type CommissionDetail = z.infer<typeof commissionDetailSchema>
export const commissionMenuSchema = z.object({
  actor_id: uuid,
  filters: z.object({ project_id: uuid, session_id: uuid }),
  cursor: z.string().nullable(),
  next_cursor: z.string().min(1).nullable(),
  commissions: z.array(commissionSchema),
  selected: commissionDetailSchema.nullable(),
})

const delegationRowSchema = commissionSchema
  .extend({
    position: z
      .object({ step: z.number().int(), of: z.number().int(), title: z.string() })
      .loose()
      .nullable(),

    reason_text: z.string().optional(),
  })
  .loose()
export type DelegationRow = z.infer<typeof delegationRowSchema>

const waitingRowSchema = z
  .object({
    interaction_id: uuid,
    attempt_id: uuid.nullable().optional(),
    target_state_version: z.number().int().nullable().optional(),
    kind: z.string(),
    where: z
      .object({
        project: z.object({ id: uuid, title: z.string().nullable() }).loose().nullable(),
        conversation: z
          .object({ id: uuid, title: z.string().nullable(), kind: conversationKindSchema })
          .loose()
          .nullable(),
        task: z.object({ id: uuid, question: z.string(), expert: z.string() }).loose().nullable(),
        step: z.object({ index: z.number().int(), title: z.string() }).loose().nullable(),
        origin: requestOriginSchema,
        about: z.string().nullable(),
      })
      .loose(),
    why: z.string().nullable(),
    failed: z.array(z.object({ label: z.string(), message: z.string() }).loose()),
    expires_at: z.string().nullable().optional(),
  })
  .loose()
export type WaitingRow = z.infer<typeof waitingRowSchema>

export const expertPendingPageSchema = z
  .object({ interactions: z.array(waitingRowSchema), ...pageFields })
  .loose()

export const overviewSchema = z
  .object({
    waiting: z.array(waitingRowSchema),
    waiting_total: pageFields.total,
    waiting_next: pageFields.next,
    running: z.array(delegationRowSchema),
    returned: z.array(delegationRowSchema),
  })
  .loose()

export const projectDetailSchema = z
  .object({
    project: projectSchema.omit({ conversations: true, last_active_at: true }).loose(),
    actor_id: uuid,
    filters: z.object({ title: z.string(), kind: conversationKindSchema.nullable() }),
    active_commission_id: uuid.nullable(),
    active_task_id: uuid.nullable(),
    conversations: z.array(
      z
        .object({
          id: uuid,
          kind: conversationKindSchema,
          title: z.string().nullable(),
          active_task_id: uuid.nullable(),
          last_active_at: z.string().nullable(),
        })
        .loose(),
    ),
    commissions: z.array(commissionSchema),
  })
  .loose()
export type ProjectDetail = z.infer<typeof projectDetailSchema>

export const createdProjectSchema = z
  .object({ id: uuid, title: z.string(), archived: z.boolean() })
  .loose()

// 一样数据（第 0 步或运行中提的，用户可以改）：主体为空就是不限主体
export const dataRequestSchema = z
  .object({
    key: z.string(),
    name: z.string(),
    subject: z.string().nullable().optional(),
    // 要哪些数（SDD 0051）带 kind: facts、codes、start、end，没有 doc_type 与 period
    kind: z.literal('facts').optional(),
    doc_type: z.string().optional(),
    source_query: z
      .object({
        channel: z.string(),
        service: z.string(),
        tool: z.string(),
        arguments: z.record(z.string(), z.unknown()),
        request_id: z.string().nullable().optional(),
      })
      .nullable()
      .optional(),
    period: z
      .object({
        kind: z.string(),
        start: z.string().nullable().optional(),
        end: z.string().nullable().optional(),
        count: z.number().int().nullable().optional(),
        months: z.number().int().nullable().optional(),
      })
      .loose()
      .optional(),
    required: z.boolean().default(false),
    reading: z.string().optional(),
    description: z.string().default(''),
  })
  .loose()
export type DataRequest = z.infer<typeof dataRequestSchema>
export const listedCandidateSchema = z
  .object({
    finding: z
      .object({
        state: z.enum(['satisfied', 'other', 'unverified']),
        mode: z.enum(['fixed', 'latest', 'as_of', 'subscription']),
        reason: z.string(),
        through: z.string().nullable().optional(),
      })
      .nullable(),
    material_id: z.string(),
    version_no: z.number().int(),
    basis: z.string(),
    name: z.string().default(''),
    disclosed_on: z.string().nullable().optional(),
  })
  .loose()
export type ListedCandidate = z.infer<typeof listedCandidateSchema>
export const listedStatusSchema = z.enum([
  'awaiting_reading',
  'unverified',
  'resolved',
  'not_shown',
  'to_confirm',
  'not_collectable',
  'ambiguous',
  'waiting',
  'unusable',
])
export type ListedStatus = z.infer<typeof listedStatusSchema>
// 预切合（knowfeed-supply-prematch/v1，SDD 0043 第 3.3 节第 1 条）：要去取的那一样能不能取、
// 先试的渠道是哪一档许可、按队列估要多久（秒，算不出是 null）。knowfeed 问不到时没有这一栏
export const licenseSchema = z.enum(['self', 'via_expert', 'sale'])
export const prematchSchema = z
  .object({
    status: z.enum(['available', 'unavailable', 'site_pending', 'conditions_unmet']),
    reason: z.string().nullable().optional(),
    license: licenseSchema.nullable().optional(),
    eta_seconds: z.number().int().nullable().optional(),
    readings_missing: z.array(z.string()).default([]),
  })
  .loose()
export type Prematch = z.infer<typeof prematchSchema>
export const verificationReference = z
  .string()
  .regex(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.[1-9][0-9]{0,8}\.(?:0|[1-9]\d?|1\d{2})$/i)

export const listedItemSchema = z
  .object({
    verification: verificationReference.nullable(),
    ref: z.string(),
    upload_ref: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .nullable(),
    need_key: z.string(),
    key: z
      .object({
        // 要哪些数的条目（kind: facts）只有主体、期末日与科目，没有 doc_type（SDD 0051）
        kind: z.literal('facts').optional(),
        subject: z.string().nullable().optional(),
        doc_type: z.string().optional(),
        period_start: z.string().nullable().optional(),
        period_end: z.string().nullable().optional(),
        edition: z.string().nullable().optional(),
        codes: z.array(z.string()).optional(),
      })
      .loose(),
    status: listedStatusSchema,
    chosen: z.array(listedCandidateSchema),
    candidates: z.array(listedCandidateSchema),
    reason: z.string().nullable(),
    prematch: prematchSchema.optional(),
  })
  .loose()
export type ListedItem = z.infer<typeof listedItemSchema>
// 委托用的数据（清单 v2）：在定数据、钉了哪几份、在等哪几项、专家提出了什么、没取到的
export const deliveryFileSchema = z.object({
  id: z.string().uuid(),
  path: z.string().min(1),
  status: z.enum([
    'closed',
    'workspace',
    'unverified',
    'declined',
    'saving',
    'saved',
    'restricted',
    'conflict',
    'unconfirmed',
    'written',
    'failed',
  ]),
  operation: z.string().uuid().nullable(),
  run: z.string().nullable(),
  revision: z.number().int().positive().nullable(),
  version: z.number().int().positive().nullable(),
  sha256: z.string().nullable(),
  material_id: z.string().nullable(),
  version_no: z.number().int().positive().nullable(),
  reason: z.string().nullable(),
  preview: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
  incomplete: z.boolean().optional(),
})
export type DeliveryFile = z.infer<typeof deliveryFileSchema>

export const taskDataSchema = z
  .object({
    view_digest: z.string().nullable().optional(),
    listed: z.boolean(),
    status: z.enum(['planning', 'ready', 'waiting', 'failed', 'cancelled']).optional(),
    // 测试委托：提出的数据由作者在 knowlab 测试页确认（SDD 0046 第三节）
    confirm_in: z.enum(['here', 'knowlab']).default('here'),
    waiting_for: z.array(z.string()).default([]),
    demand_status: z.string().nullable().optional(),
    supply_progress: z
      .object({
        checked_at: z.string(),
        items: z.array(
          z.object({
            id: z.string(),
            key: z
              .object({
                kind: z.literal('facts').optional(),
                subject: z.string().nullable().optional(),
                doc_type: z.string().optional(),
                period_start: z.string().nullable().optional(),
                period_end: z.string().nullable().optional(),
              })
              .loose()
              .nullable(),
            readings: z.array(z.string()),
            status: z.string(),
            reason: z.string().nullable(),
          }),
        ),
      })
      .nullable()
      .optional(),
    reason: z.string().nullable().optional(),
    incomplete: z.array(z.string()).default([]),
    requests: z
      .array(
        z
          .object({
            id: z.string(),
            review_dropped: z.array(z.string()).optional(),
            review_picks: z
              .record(
                z.string(),
                z.object({ material_id: z.string(), version_no: z.number().int() }),
              )
              .optional(),
            labels: z.array(z.string()),
            status: z.string(),
            needs: z.array(dataRequestSchema).default([]),
            items: z.array(listedItemSchema).default([]),
            // 要去取的几项一共预计多久（秒；保守地按全部要新取算，预切合问到了才有）
            eta_seconds: z.number().int().nullable().optional(),
            missing: z.array(z.string()).default([]),
          })
          .loose(),
      )
      .default([]),
    pinned: z
      .array(z.object({ name: z.string(), need: z.string().nullable() }).loose())
      .default([]),
    delivery_files: z.array(deliveryFileSchema).default([]),
  })
  .loose()
export type TaskData = z.infer<typeof taskDataSchema>
export type DataRequestItem = TaskData['requests'][number]

// 项目的看板（请专家方案设计第 4.8 节）：委托按列，卡片写清等谁、等什么
export const boardColumnKeys = [
  'queued',
  'running',
  'waiting_you',
  'waiting_others',
  'done',
  'ended',
] as const
export const boardCardSchema = commissionSchema.extend({
  waiting: z.object({ who: z.string(), what: z.string() }).nullable(),
})
export type BoardCard = z.infer<typeof boardCardSchema>
export const boardSchema = z
  .object({
    project_id: z.string(),
    columns: z.array(z.object({ key: z.enum(boardColumnKeys), cards: z.array(boardCardSchema) })),
  })
  .loose()
export type Board = z.infer<typeof boardSchema>

// ---------------- 长期记忆：关于这位用户的几条事实（0019 §四）----------------
export const memorySchema = z
  .object({
    id: uuid,
    kind: z.enum(['fact', 'judgement']),
    text: z.string(),
    enabled: z.boolean(),
    created_at: z.string(),
    updated_at: z.string(),
  })
  .loose()
export type Memory = z.infer<typeof memorySchema>
export const memoriesSchema = z.object({ memories: z.array(memorySchema) }).loose()
export const memoryMadeSchema = z.object({ memory: memorySchema }).loose()

// ---------------- 代理回环口（0022 乙案，账 87）：那台电脑上的文件与设置，不经工作台 ----------------
// 工作台只发票：网页拿它去敲 127.0.0.1:47811
export const localTicketSchema = z
  .object({
    ticket: z.string(),
    expires_at: z.number().int(),
    relay_user: z.string(),
    device_id: z.string().min(1).optional(),
  })
  .loose()
export type LocalTicket = z.infer<typeof localTicketSchema>

// 代理回环口的 /local/v1/info
export const localInfoSchema = z
  .object({
    agent: z.string().optional(),
    version: z.string().optional(),
    userId: z.string(),
    roots: z.array(z.string()),
    capabilities: z.array(z.string()).optional(),
    lastSettingsChange: z.string().nullable().optional(),
  })
  .loose()
export type LocalInfo = z.infer<typeof localInfoSchema>

export const directoryEntrySchema = z
  .object({
    name: z.string(),
    type: z.enum(['file', 'dir', 'link', 'other']),
    size: z.number().int().nullable().optional(),
    mtime: z.number().nullable().optional(),
  })
  .loose()
export type DirectoryEntry = z.infer<typeof directoryEntrySchema>
export const directorySchema = z
  .object({
    path: z.string(),
    entries: z.array(directoryEntrySchema),
    truncated: z.boolean().optional(),
  })
  .loose()
export type Directory = z.infer<typeof directorySchema>

export const localSettingsSchema = z
  .object({
    machineName: z.string().optional(),
    roots: z.array(z.string()),
    rootChoices: z.array(z.string()).optional(),
    ceiling: z.object({ sandbox: z.string(), network: z.boolean() }).loose(),
    autostart: z.boolean().optional(),
    version: z.string().optional(),
    lastSettingsChange: z.string().nullable().optional(),
  })
  .loose()
export type LocalSettings = z.infer<typeof localSettingsSchema>
