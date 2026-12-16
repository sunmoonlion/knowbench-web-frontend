// 「请专家」这一页的规则。纯函数。
import { projectOnline } from '@/lib/workbench/project-connection'
import type { Machine, ProjectDetail } from '@/contracts/workbench-v2'

// 交不出去的原因。页面按这个词去说
export type AskBlocker = 'noQuestion' | 'noSandbox' | 'needDirectory' | 'noMachine' | 'offline' // 项目所在的机器不在线：专家要在上面干活

export function findBlocker(input: {
  question: string
  project: ProjectDetail | undefined
  sandboxes: number | undefined
  machines?: Machine[]
}): AskBlocker | null {
  const { question, project, sandboxes } = input
  if (project && !project.project.environment_id) return 'needDirectory'
  if (input.machines?.length === 0) return 'noMachine'
  if (project && !projectOnline(project.project, input.machines)) return 'offline'
  if (sandboxes === 0) return 'noSandbox'
  if (!question.trim()) return 'noQuestion'
  return null
}
