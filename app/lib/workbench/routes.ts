// 工作台各页的地址（PRD/apps/investment.md 第四节）。页面与功能都从这里取，不自己拼。
import { z } from 'zod'
import type { ConversationKind } from '@/contracts/workbench-v2'

export type Mode = 'chat' | 'work' | 'expert'
export const MODES: readonly Mode[] = ['chat', 'work', 'expert']
// 设置分三类（0021）：个人偏好 / 云端与模型 / 我的电脑
export const SETTINGS_SECTIONS = ['preferences', 'cloud', 'computer'] as const
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]

function at(locale: string, ...parts: string[]) {
  return `/${[locale, 'workbench', ...parts].map(encodeURIComponent).join('/')}`
}

export function usageReturn(path: string | null, locale: string) {
  const prefix = at(locale, 'usage') + '/'
  if (!path?.startsWith(prefix)) return null
  const id = z.uuid().safeParse(path.slice(prefix.length))
  return id.success ? prefix + id.data.toLowerCase() : null
}

export function taskIdOf(ref: string | null): string | null {
  return z.uuid().safeParse(ref).data?.toLowerCase() ?? null
}

const target = z.tuple([
  z.uuid(),
  z.uuid(),
  z
    .string()
    .regex(/^[1-9]\d{0,9}$/)
    .transform(Number)
    .pipe(z.int().max(2147483647)),
  z.uuid().nullable(),
])
type Target = z.infer<typeof target>

export function materialTarget(value: string): Target | null {
  const pieces = value.split('.')
  if (pieces.length !== 3 && pieces.length !== 4) return null
  return target.safeParse([...pieces.slice(0, 3), pieces[3] ?? null]).data ?? null
}

export const routes = {
  home: (locale: string, mode?: Mode) => (mode ? `${at(locale)}?mode=${mode}` : at(locale)),
  chat: (locale: string, conversation: string) => at(locale, 'chat', conversation),
  projects: (locale: string) => at(locale, 'projects'),
  project: (locale: string, project: string) => at(locale, 'projects', project),
  projectConversation: (locale: string, project: string, conversation: string) =>
    at(locale, 'projects', project, 'c', conversation),
  askExpert: (locale: string, project: string, from?: string) =>
    `${at(locale, 'projects', project, 'expert', 'new')}${from ? `?from=${encodeURIComponent(from)}` : ''}`,
  expert: (locale: string) => at(locale, 'expert'),
  machines: (locale: string) => at(locale, 'machines'),
  settings: (locale: string, section: SettingsSection = 'cloud') => at(locale, 'settings', section),
  // 接入电脑是第三类；旧的 settings#computer 由 SettingsRedirect 转过来
  computer: (locale: string) => at(locale, 'settings', 'computer'),
  // 长期记忆（0019 §四）
  agents: (locale: string) => at(locale, 'agents'),
  methods: (locale: string) => at(locale, 'methods'),
  memory: (locale: string) => at(locale, 'memory'),
}

// 一段对话在哪一页
export function commissionRoute(
  locale: string,
  item: { project_id: string; session_id: string; id: string },
) {
  return (
    routes.projectConversation(locale, item.project_id, item.session_id) +
    '?commission=' +
    encodeURIComponent(item.id)
  )
}

export function conversationRoute(
  locale: string,
  conversation: { id: string; project_id: string | null; kind: ConversationKind },
) {
  return conversation.project_id === null
    ? routes.chat(locale, conversation.id)
    : routes.projectConversation(locale, conversation.project_id, conversation.id)
}

// Resolve the task and step from the request after checking current access.
export function pendingRoute(
  locale: string,
  interactionId: string,
  where: {
    conversation?: { id: string; kind: ConversationKind } | null
    project?: { id: string } | null
  },
) {
  if (!where.conversation) return null
  const href = conversationRoute(locale, {
    ...where.conversation,
    project_id: where.project?.id ?? null,
  })
  return href + '?interaction=' + encodeURIComponent(interactionId)
}

// 第 7 步是一页一页做的。还没做的页不给链接：不放点了没反应的东西。做好一页，在这里加一项。
export type Page =
  | 'home'
  | 'chat'
  | 'projects'
  | 'project'
  | 'projectConversation'
  | 'askExpert'
  | 'expert'
  | 'machines'
  | 'settings'
  | 'agents'
  | 'methods'
  | 'memory'

const BUILT: ReadonlySet<Page> = new Set([
  'home',
  'chat',
  'projects',
  'project',
  'projectConversation',
  'expert',
  'askExpert',
  'machines',
  'settings',
  'agents',
  'methods',
  'memory',
])

export function isBuilt(page: Page) {
  return BUILT.has(page)
}
