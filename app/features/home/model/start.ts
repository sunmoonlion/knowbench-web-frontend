// 首页的输入框：三个功能各要什么、现在能不能开始。纯函数。
import type { Machine, Project } from '@/contracts/workbench-v2'
import { projectOnline } from '@/lib/workbench/project-connection'
import { isBuilt, type Mode } from '@/lib/workbench/routes'

// 不能开始的原因。页面按这个词去说
export type Blocker =
  | 'empty' // 还没写字
  | 'noSandbox' // 没有沙箱：模型没处跑
  | 'needProject' // 工作、专家必须选项目
  | 'needDirectory'
  | 'missingProject'
  | 'machineOffline' // 项目所在的机器不在线
  | 'notBuilt' // 这一页还在做

export function blockerOf(input: {
  mode: Mode
  text: string
  project: Project | undefined
  sandboxes: number | undefined
  machines: Machine[] | undefined
}): Blocker | null {
  const { mode, text, project, sandboxes } = input
  if (mode !== 'chat') {
    if (!isBuilt(mode === 'work' ? 'projectConversation' : 'askExpert')) return 'notBuilt'
    if (!project) return 'needProject'
    if (project.environment_id === null) return 'needDirectory'
    if (!projectOnline(project, input.machines)) return 'machineOffline'
  }
  if (sandboxes === 0) return 'noSandbox'
  if (!text.trim()) return 'empty'
  return null
}

// 聊天也可以放进项目，但这时候读不了项目里的文件也照样能聊
export function projectIsRequired(mode: Mode) {
  return mode !== 'chat'
}
