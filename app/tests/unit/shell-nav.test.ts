import { describe, expect, it } from 'vitest'

import type { Conversation, Machine } from '@/contracts/workbench-v2'
import { FOOT, footHref, modeOf, startInProject } from '@/features/shell/model/nav'
import { blockerOf } from '@/features/home/model/start'
import { conversationRoute, isBuilt, routes } from '@/lib/workbench/routes'

const P1 = '33333333-3333-4333-8333-333333333333'
const C1 = '55555555-5555-4555-8555-555555555555'
const C2 = '66666666-6666-4666-8666-666666666666'

function conversation(id: string, more: Partial<Conversation>): Conversation {
  return {
    id,
    kind: 'chat',
    project_id: null,
    title: null,
    environment_id: null,
    project_root: null,
    thread_id: null,
    wheel: 'user',
    active_task_id: null,
    created_at: '2026-10-01T00:00:00Z',
    last_active_at: null,
    ...more,
  }
}

describe('地址', () => {
  it('一段对话在哪一页', () => {
    expect(conversationRoute('zh-CN', { id: C1, project_id: null, kind: 'chat' })).toBe(
      `/zh-CN/workbench/chat/${C1}`,
    )
    expect(conversationRoute('zh-CN', { id: C1, project_id: P1, kind: 'work' })).toBe(
      `/zh-CN/workbench/projects/${P1}/c/${C1}`,
    )
    expect(routes.home('zh-CN')).toBe('/zh-CN/workbench')
    expect(routes.home('zh-CN', 'chat')).toBe('/zh-CN/workbench?mode=chat')
    expect(routes.home('zh-CN', 'expert')).toBe('/zh-CN/workbench?mode=expert')
    expect(routes.askExpert('en', P1, C1)).toBe(
      `/en/workbench/projects/${P1}/expert/new?from=${C1}`,
    )
  })
})

describe('侧栏', () => {
  it('当前在哪个功能', () => {
    expect(modeOf('/zh-CN/workbench', '')).toBe('chat')
    expect(modeOf('/zh-CN/workbench', 'mode=work')).toBe('work')
    expect(modeOf(`/zh-CN/workbench/chat/${C1}`, 'mode=work')).toBe('chat')
    for (const kind of ['work', 'expert'] as const) {
      const running = conversation(C1, { kind, wheel: 'runtime', active_task_id: C2 })
      expect(modeOf(`/zh-CN/workbench/projects/${P1}/c/${C1}`, '', running)).toBe(kind)
    }
    expect(modeOf('/zh-CN/workbench/expert', '')).toBe('expert')
    expect(modeOf(`/zh-CN/workbench/projects/${P1}/tasks/${C1}`, '')).toBe('expert')
    expect(
      modeOf(`/zh-CN/workbench/projects/${P1}/c/${C1}`, '', conversation(C1, { kind: 'work' })),
    ).toBe('work')
  })

  it.each(['chat', 'work', 'expert'] as const)('在项目中按当前入口发起 %s', (mode) => {
    expect(startInProject('zh-CN', mode, P1)).toBe(`/zh-CN/workbench?mode=${mode}&project=${P1}`)
    expect(routes.project('zh-CN', P1)).toBe(`/zh-CN/workbench/projects/${P1}`)
  })

  it('底部的条目由一份清单生成', () => {
    // 公共数据的入口不在用户侧（所有者 2026-10-07 定）：没有数据目录、申请入库
    // 云端知识库页撤了（decisions ⑰），本地知识库也删了（数据拓扑第四版①）：资料都在 knowbase
    expect(FOOT.map((entry) => entry.key)).toEqual([
      'pending',
      'agents',
      'methods',
      'memory',
      'settings',
    ])
    const settings = FOOT.find((entry) => entry.key === 'settings')!
    expect(footHref(settings, 'zh-CN')).toBe('/zh-CN/workbench/settings/cloud')
  })
})

describe('首页：现在能不能开始', () => {
  const ready = { text: '问', sandboxes: 1, machines: [] as Machine[], project: undefined }
  it('聊天：有字、有沙箱就行，不用项目、不用机器', () => {
    expect(blockerOf({ ...ready, mode: 'chat' })).toBeNull()
    expect(blockerOf({ ...ready, mode: 'chat', text: '  ' })).toBe('empty')
    expect(blockerOf({ ...ready, mode: 'chat', sandboxes: 0 })).toBe('noSandbox')
    // 沙箱的清单还没取回来：不拦
    expect(blockerOf({ ...ready, mode: 'chat', sandboxes: undefined })).toBeNull()
  })
  it('工作、专家：页面还没做的时候说「还在做」', () => {
    for (const mode of ['work', 'expert'] as const) {
      const page = mode === 'work' ? 'projectConversation' : 'askExpert'
      if (!isBuilt(page)) expect(blockerOf({ ...ready, mode })).toBe('notBuilt')
    }
  })
  it('工作和专家先选项目，聊天只需可用的云端沙箱', () => {
    expect(blockerOf({ ...ready, sandboxes: 0, mode: 'work' })).toBe('needProject')
    expect(blockerOf({ ...ready, sandboxes: 0, mode: 'expert' })).toBe('needProject')
    expect(blockerOf({ ...ready, sandboxes: 0, mode: 'chat' })).toBe('noSandbox')
  })
})
