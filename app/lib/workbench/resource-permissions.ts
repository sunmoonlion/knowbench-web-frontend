import { z } from 'zod'
import { getJson, sendJson } from './http'
import {
  accessRequirementSchema,
  skillDependencySchema,
  resourceAuthorityRefSchema,
  delegationOptionSchema,
} from './capabilities'

const key = z.string().regex(/^[a-f0-9]{64}$/)
const date = z.iso.datetime({ offset: true })
const action = z.enum(['grant', 'refuse', 'reconsider', 'withdraw'])
const choice = z
  .object({
    tools: z.array(z.string()).max(30),
    skills: z.array(z.string()).max(10),
    delegations: z.record(z.string(), resourceAuthorityRefSchema),
  })
  .strict()
  .refine(
    (c) =>
      new Set(c.tools).size === c.tools.length &&
      new Set(c.skills).size === c.skills.length &&
      Object.keys(c.delegations).every((k) => c.tools.includes(k)),
  )
const option = z
  .object({
    key: z.string(),
    kind: z.enum(['tool', 'skill']),
    name: z.string(),
    account: z.string(),
    revision: z.int(),
    available: z.boolean(),
    requirement_id: z.string().nullable(),
    dependencies: z.array(skillDependencySchema).optional(),
  })
  .strict()
const path = z
  .object({
    context: key,
    step_id: z.string(),
    title: z.string(),
    index: z.int().nonnegative(),
    delivery: z.array(z.string()),
    depends_on: z.array(z.string()),
    current: z.boolean(),
    completed: z.boolean(),
    status: z.enum([
      'required',
      'active',
      'expired',
      'withdrawn',
      'refused',
      'unavailable',
      'unverified',
    ]),
    last_decision: z.uuid().nullable(),
    expires_at: date.nullable(),
    selected: choice.nullable(),
    actions: z.array(action),
    delegation_options: z.array(delegationOptionSchema),
    calls: z.record(z.string(), z.int().nonnegative()),
  })
  .strict()
const request = z
  .object({
    request_id: key,
    revision: key,
    requirements: z.array(accessRequirementSchema),
    skills: z.record(z.string(), z.string()),
    options: z.array(option),
    suggested: choice.nullable(),
    paths: z.array(path).min(1),
    deadline: date,
    waiting: z.boolean(),
    fixed: z.boolean(),
  })
  .strict()
export const resourceDecisionSchema = z
  .object({
    operation_id: z.uuid(),
    request_id: key,
    revision: key,
    action,
    contexts: z.array(key).min(1).max(100),
    choice: choice.nullable(),
    expires_at: date.nullable(),
    previous: z.uuid().nullable(),
  })
  .strict()
  .refine(
    (v) =>
      new Set(v.contexts).size === v.contexts.length &&
      (v.action === 'reconsider') === (v.previous !== null) &&
      (['grant', 'reconsider'].includes(v.action) || (!v.choice && !v.expires_at)),
  )
export const resourceReceiptSchema = z
  .object({
    operation_id: z.uuid(),
    task_id: z.uuid(),
    request_id: key,
    revision: z.int().positive(),
    action,
    previous: z.uuid().nullable(),
    decided_at: date,
    expires_at: date.nullable(),
    steps: z.record(key, z.string()),
    deadlines: z.record(key, date),
    authorized: z.record(key, z.array(z.string())),
    outstanding: z.array(key),
    resumed: z.boolean(),
    paused: z.boolean(),
  })
  .strict()
export const resourcesSchema = z
  .object({
    task_id: z.uuid(),
    requests: z.array(request),
    history: z.array(resourceReceiptSchema),
    completed: z.array(z.string()),
    paused: z.boolean(),
    closed: z.boolean(),
    spent: z.string(),
    currency: z.string(),
    checked_at: date,
  })
  .strict()
export type ResourcePage = z.infer<typeof resourcesSchema>
export type ResourceDecision = z.infer<typeof resourceDecisionSchema>
export type ResourceReceipt = z.infer<typeof resourceReceiptSchema>
export type ResourceGroup = z.infer<typeof request>
export type ResourceChoice = z.infer<typeof choice>
export type ResourceAction = z.infer<typeof action>
const base = (task: string) =>
  '/api/workbench/tasks/' + encodeURIComponent(task) + '/resource-permissions'
export const resources = (task: string) =>
  getJson(
    resourcesSchema.refine((p) => p.task_id === task && p.history.every((r) => r.task_id === task)),
    base(task),
  )
const exact = (task: string, id: string) =>
  resourceReceiptSchema.refine((r) => r.task_id === task && r.operation_id === id)
export const decideResource = (task: string, body: ResourceDecision, csrfToken: string) =>
  sendJson(
    exact(task, body.operation_id).refine(
      (r) =>
        r.request_id === body.request_id &&
        r.previous === body.previous &&
        r.action === body.action &&
        body.contexts.length === Object.keys(r.steps).length &&
        body.contexts.every((k) => Object.hasOwn(r.steps, k)),
    ),
    base(task) + '/decisions',
    { csrfToken, body: resourceDecisionSchema.parse(body) },
  )
export const resourceReceipt = (task: string, id: string) =>
  getJson(exact(task, id), base(task) + '/decisions/' + encodeURIComponent(id))
