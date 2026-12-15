// 「请专家」这一页的规则。纯函数。
import { projectOnline } from '@/lib/workbench/project-connection'
import type { Machine, Pack, ProjectDetail } from '@/contracts/workbench-v2'

// 交不出去的原因。页面按这个词去说
export type AskBlocker =
  | 'noExpert' // 还没选哪位专家
  | 'noQuestion'
  | 'noSandbox'
  | 'needDirectory'
  | 'noMachine'
  | 'offline' // 项目所在的机器不在线：专家要在上面干活

export function askBlocker(input: {
  pack: Pack | undefined
  question: string
  project: ProjectDetail | undefined
  sandboxes: number | undefined
  machines?: Machine[]
}): AskBlocker | null {
  const { pack, question, project, sandboxes } = input
  if (project && !project.project.environment_id) return 'needDirectory'
  if (input.machines?.length === 0) return 'noMachine'
  if (project && !projectOnline(project.project, input.machines)) return 'offline'
  if (sandboxes === 0) return 'noSandbox'
  if (!pack) return 'noExpert'
  if (!question.trim()) return 'noQuestion'
  return null
}

// 查找不用先选专家，项目里有分析委托也不阻塞查找。
export function findBlocker(input: {
  question: string
  project: ProjectDetail | undefined
  sandboxes: number | undefined
  machines?: Machine[]
}): AskBlocker | null {
  const blocker = askBlocker({ ...input, pack: undefined })
  if (blocker !== 'noExpert') return blocker
  return input.question.trim() ? null : 'noQuestion'
}

// 专家正在做的那件事在哪段对话里
export function busyConversation(project: ProjectDetail | undefined): string | null {
  return (
    project?.conversations.find(
      (each) => each.active_task_id === project.active_task_id && each.active_task_id !== null,
    )?.id ?? null
  )
}

// 专家看得到什么。只数数量，不列内容
export function sees(project: ProjectDetail | undefined, from: string | null) {
  const others = (project?.conversations ?? []).filter((each) => each.id !== from).length
  return {
    conversations: others,
    dossiers: project?.commissions.filter((c) => c.delivered_at).length ?? 0,
  }
}
