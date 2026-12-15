// 侧栏里有什么、指到哪。纯函数：数据进来，要显示的东西出去。
import type { Conversation } from '@/contracts/workbench-v2'
import { pendingRoute, isBuilt, routes, type Mode, type Page } from '@/lib/workbench/routes'

// ---------------- 当前在哪个功能 ----------------
export function modeOf(pathname: string, search: string, conversation?: Conversation): Mode {
  const rest = pathname.split('/workbench')[1] ?? ''
  if (rest.startsWith('/expert') || /\/expert\/new$/.test(rest) || /\/tasks\//.test(rest)) {
    return 'expert'
  }
  if (rest.startsWith('/chat/')) return 'chat'
  if (conversation) return conversation.kind
  const asked = new URLSearchParams(search).get('mode')
  return asked === 'work' || asked === 'expert' ? asked : 'chat'
}

export function startInProject(locale: string, mode: Mode, project: string) {
  return routes.home(locale, mode) + '&project=' + encodeURIComponent(project)
}

// ---------------- 侧栏底部的条目 ----------------
// 由这份清单生成。以后加「技能」「连接器」「助理」，只在这里加一项（PRD investment.md 11.3）。
// 公共数据的入口（数据目录、申请入库）不在用户侧，放管理后台（所有者 2026-10-07 定）。
export type FootEntry = { key: string; kind: 'page'; page: Page; href: (locale: string) => string }

export const FOOT: readonly FootEntry[] = [
  { key: 'pending', kind: 'page', page: 'home', href: (locale) => routes.home(locale) },
  { key: 'agents', kind: 'page', page: 'agents', href: routes.agents },
  { key: 'methods', kind: 'page', page: 'methods', href: routes.methods },
  { key: 'memory', kind: 'page', page: 'memory', href: routes.memory },
  { key: 'settings', kind: 'page', page: 'settings', href: routes.settings },
]

export function footHref(entry: FootEntry, locale: string): string | null {
  return isBuilt(entry.page) ? entry.href(locale) : null
}

// ---------------- 「待我决定」的指针表（0016 S3）：哪个项目、哪段对话、哪一步、还剩多少分钟 ----------------
// 工具级审批与模型提问挂着时 Codex 那一轮在等，一小时就停，算「急」；验收失败与预算可以放几天
export type PendingPointer = {
  id: string
  about: string
  project: string | null
  conversation: string | null
  step: string | null
  task: string | null
  minutesLeft: number | null
  href: string | null
}

// 首页清单与侧栏弹层拿到的行形状略有不同，只用到这几样
export type PendingLike = {
  interaction_id: string
  kind: string
  expires_at?: string | null
  where: {
    about?: string | null
    task?: { question: string } | null
    project?: { id: string; title: string | null } | null
    conversation?: { id: string; title: string | null; kind: Conversation['kind'] } | null
    origin?: { step_id: string } | null
    step?: { index: number; title: string } | null
  }
}

export function pendingPointers(
  rows: PendingLike[],
  locale: string,
  now: number = Date.now(),
): PendingPointer[] {
  return rows.map((row) => {
    const where = row.where
    const expires = row.expires_at ? Date.parse(row.expires_at) : NaN
    return {
      id: row.interaction_id,
      about: where.about ?? row.kind,
      project: where.project?.title ?? null,
      conversation: where.conversation?.title ?? null,
      step: where.step
        ? `${where.step.index}. ${where.step.title}`
        : (where.origin?.step_id ?? null),
      task: where.task?.question ?? null,
      minutesLeft: Number.isNaN(expires) ? null : Math.max(0, Math.round((expires - now) / 60000)),
      href: pendingRoute(locale, row.interaction_id, where),
    }
  })
}
