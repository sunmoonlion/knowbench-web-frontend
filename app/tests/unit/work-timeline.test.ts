import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { conversationEventSchema, type ConversationEvent } from '@/contracts/workbench-v2'
import {
  byFile,
  liveDetail,
  phaseTally,
  queuedTaskOf,
  splitArtifact,
  timeline,
} from '@/features/work/model/timeline'
import { changeStep, relativeTo } from '@/lib/workbench/items'

const full = join(process.cwd(), 'preview/fixtures/full')
const manifest = JSON.parse(readFileSync(join(full, 'manifest.json'), 'utf8')) as {
  pages: { title: string; path: string }[]
  responses: { method: string; path: string; file: string }[]
}

// 样例里的那段工作：第一轮是真 Codex 录的（看目录、读文件、写文件），
// 第二轮是照协议拼的（用补丁改文件），第三轮是录的（一条命令停在等批准）
function work(): ConversationEvent[] {
  const page = manifest.pages.find((each) => each.title.startsWith('工作（'))!
  const id = page.path.split('/').pop()!
  const found = manifest.responses.find(
    (each) => each.path === `/api/workbench/sessions/${id}/events`,
  )!
  const body = JSON.parse(readFileSync(join(full, found.file), 'utf8')) as { events: unknown[] }
  return body.events.map((event) => conversationEventSchema.parse(event))
}

describe('工作页的时间线', () => {
  const all = work()
  const line = timeline(all)
  it('keeps the restricted patch retry separate from ordinary decisions', () => {
    const subject = {
      method: 'item/fileChange/requestApproval',
      category: 'file_change_in_project',
      block_code: 'file_retry_requires_review',
    }
    const denied = {
      ...all[0],
      type: 'approval/policy',
      payload: { decision: 'decline', source: 'policy', subject },
    }
    expect(timeline([denied]).entries[0]).toMatchObject({ kind: 'policy', fileRetryBlocked: true })
    const accept = { ...denied, payload: { ...denied.payload, decision: 'accept' } }
    expect(timeline([accept]).entries[0]).not.toHaveProperty('fileRetryBlocked')
  })

  it('keeps the confirmed expert task attached to its source conversation', () => {
    const project = '2569f98f-563c-4953-a573-00f98dfdb87c'
    const match = 'ef8005c8-c14f-4802-9280-cc22556b5888'
    const event = {
      ...all[0],
      type: 'expert/delegation',
      payload: { project_id: project, match_task_id: match, question: 'receipt' },
    }
    expect(timeline([event]).entries).toEqual([
      {
        kind: 'delegation',
        key: `delegation:${match}`,
        session: event.session_id,
        project,
        match,
        question: 'receipt',
      },
    ])
  })

  it('shows the exact turn permission scope in a work approval', () => {
    const opened = {
      ...all[0],
      type: 'interaction/opened',
      payload: {
        kind: 'tool_approval',
        interaction_id: 'pending',
        subject: {
          registry_action: 'permissions',
          permissions: {
            fileSystem: {
              read: ['/project/report.csv'],
              entries: [{ access: 'write', path: { type: 'path', path: '/project/result.txt' } }],
            },
            network: { enabled: true },
          },
        },
      },
    }
    expect(timeline([opened]).entries[0]).toMatchObject({
      kind: 'approval',
      approval: {
        permissionProfile: [
          { label: 'read', value: '/project/report.csv' },
          { label: 'write', value: '/project/result.txt' },
          { label: 'network', value: '' },
        ],
      },
    })
  })

  it.each([true, false])(
    'binds reviewed business requests including those without data transfer %s',
    (transfer) => {
      const callId = '44444444-4444-4444-8444-444444444444'
      const opened = {
        ...all[0],
        type: 'interaction/opened',
        payload: {
          kind: 'tool_approval',
          interaction_id: 'pending',
          subject: {
            approval_kind: 'business',
            capability_call_id: callId,
            ...(transfer ? { data_transfer: { destination: 'https://example.test' } } : {}),
          },
        },
      }
      for (const change of [
        { approval_kind: undefined },
        { approval_kind: 'codex' },
        { request_id: 'other' },
        { native_binding: 'other' },
      ]) {
        const invalid = {
          ...opened,
          payload: { ...opened.payload, subject: { ...opened.payload.subject, ...change } },
        }
        expect(timeline([invalid]).entries[0]).not.toHaveProperty('approval.connectorCall')
      }
      expect(timeline([opened]).entries[0]).toMatchObject({
        kind: 'approval',
        approval: {
          connectorCall: { sessionId: opened.session_id, callId, interactionId: 'pending' },
        },
      })
    },
  )

  it('三句话、三段过程、一次改文件、一件等批准的事', () => {
    expect(line.entries.filter((entry) => entry.kind === 'user')).toHaveLength(3)
    const phases = line.entries.filter((entry) => entry.kind === 'phase')
    // 它先说一句要做什么，再动手：那句话成了这一段的标题，不再单独占一行
    expect(phases[0]).toMatchObject({ said: '我先看一下当前目录结构，然后创建这个说明文件。' })
    expect(phases[0].kind === 'phase' && phases[0].steps).toHaveLength(2)
    expect(phases.map((phase) => phase.kind === 'phase' && phase.steps.length)).toEqual([2, 1, 1])
    expect(phaseTally(phases[0].kind === 'phase' ? phases[0].steps : [])).toEqual({
      commands: 2,
      tools: 0,
      failed: 0,
      running: false,
    })
    // 模型的思考不进时间线
    expect(JSON.stringify(line.entries)).not.toContain('The user wants')
  })

  it('最后的回答是单独的一条，不被当成过程的标题', () => {
    const models = line.entries.filter((entry) => entry.kind === 'model')
    expect(models.some((entry) => entry.kind === 'model' && entry.text.startsWith('已创建'))).toBe(
      true,
    )
    expect(models.some((entry) => entry.kind === 'model' && entry.text.startsWith('改好了'))).toBe(
      true,
    )
  })

  it('用补丁改的文件：摆在外面，也进「改动」栏', () => {
    const change = line.entries.find((entry) => entry.kind === 'change')
    expect(change?.kind === 'change' && change.step.files.map((file) => file.how)).toEqual([
      'update',
      'add',
    ])
    const files = byFile(line.changes)
    expect(files.map((file) => relativeTo('/home/demo/research/恒瑞医药', file.path))).toEqual([
      'README.md',
      'notes/待办.md',
    ])
    expect(files[0]).toMatchObject({ how: 'update', added: 2, removed: 1 })
    expect(files[1]).toMatchObject({ how: 'add', added: 4, removed: 0 })
  })

  it('等批准的命令：一张卡，带着答复用的凭证；这时候它在等你', () => {
    const waiting = line.entries.filter((entry) => entry.kind === 'approval')
    expect(waiting).toHaveLength(1)
    const approval = waiting[0].kind === 'approval' ? waiting[0].approval : null
    expect(approval).toMatchObject({ state: 'pending', cwd: '/home/demo/research/恒瑞医药' })
    expect(approval?.command).toContain('outside.txt')
    expect(approval?.token.length).toBeGreaterThan(16)
    expect(line.live).toBe('approval')
    // 那条命令在最后一段过程里，还在等
    const phases = line.entries.filter((entry) => entry.kind === 'phase')
    const lastPhase = phases[phases.length - 1]
    expect(lastPhase.kind === 'phase' && lastPhase.steps[0].running).toBe(true)
  })

  it('答复之后：卡片记下你答了什么，它接着做', () => {
    const opened = all.find((event) => event.type === 'interaction/opened')!
    const answered = conversationEventSchema.parse({
      ...opened,
      id: '00000000-0000-4000-8000-000000009999',
      cursor: all[all.length - 1].cursor + 1,
      type: 'interaction/consumed',
      payload: {
        interaction_id: opened.payload.interaction_id,
        kind: 'tool_approval',
        response: { decision: 'decline' },
      },
    })
    const after = timeline([...all, answered])
    const card = after.entries.find((entry) => entry.kind === 'approval')
    expect(card?.kind === 'approval' && card.approval).toMatchObject({
      state: 'answered',
      decision: 'decline',
    })
    expect(after.live).toBe('thinking')
  })

  it('专家拿着方向盘的那一段：过程照常摆，每一步交回的 JSON 折成一行（账 148）', () => {
    const page = manifest.pages.find((each) => each.title.startsWith('专家处理中'))!
    const id = page.path.split('/').pop()!
    const found = manifest.responses.find(
      (each) => each.path === `/api/workbench/sessions/${id}/events`,
    )!
    const body = JSON.parse(readFileSync(join(full, found.file), 'utf8')) as { events: unknown[] }
    const during = timeline(body.events.map((event) => conversationEventSchema.parse(event)))
    // 交给专家 → 第一步（只交回了 JSON，没有过程）→ 第二步查了两次数 → 第三步在查；
    // 每步交回的原文折成一行，点开才看
    expect(
      during.entries.filter((entry) => entry.kind !== 'returned').map((entry) => entry.kind),
    ).toEqual(['handover', 'stage', 'stage', 'phase', 'stage', 'phase'])
    const returned = during.entries.filter((entry) => entry.kind === 'returned')
    expect(returned.length).toBeGreaterThan(0)
    expect(returned.every((entry) => entry.kind === 'returned' && entry.raw.length > 0)).toBe(true)
    expect(during.entries.filter((entry) => entry.kind === 'stage')).toMatchObject([
      { title: '改写问题' },
      { title: '生成 SQL' },
      { title: '执行 SQL' },
    ])
    expect(during.entries.some((entry) => entry.kind === 'model')).toBe(false)
    expect(during.live).toBeNull()
  })

  it('同一步重做不再摆一次标题、不数第几次；一轮超时也不报「停下了」；交回时说结果', () => {
    const base = {
      id: '11111111-1111-4111-8111-111111111111',
      session_id: '22222222-2222-4222-8222-222222222222',
      kind: 'task',
      task_id: null,
      attempt_id: null,
      created_at: '2026-10-14T01:00:00Z',
    }
    let cursor = 0
    const at = (type: string, payload: Record<string, unknown>) =>
      conversationEventSchema.parse({ ...base, cursor: ++cursor, type, payload })
    const said = (text: string) =>
      at('item/completed', { item: { type: 'agentMessage', id: `m${cursor}`, text } })
    const line = timeline([
      at('wheel/handover', { from: 'user', to: 'advisor' }),
      at('step/started', { step_id: 'writeup', title: '成稿', rework: 0 }),
      said('先把两份文件写进去。'),
      at('turn/completed', { turn: { status: 'interrupted' } }),
      at('step/started', { step_id: 'writeup', title: '成稿', rework: 1 }),
      said('```json\n{"answer": "x"}\n```'),
      at('turn/completed', { turn: { status: 'completed' } }),
      at('wheel/return', { from: 'runtime', to: 'user', final_state: 'SUCCEEDED' }),
    ])
    expect(line.entries.map((entry) => entry.kind)).toEqual([
      'handover',
      'stage',
      'model',
      'returned',
      'handover',
    ])
    expect(line.entries[3]).toMatchObject({ summary: null, raw: '```json\n{"answer": "x"}\n```' })
    expect(line.entries[4]).toMatchObject({
      what: 'returned',
      outcome: 'succeeded',
      writesFiles: true,
    })
    const bare = timeline([
      at('wheel/handover', {}),
      at('wheel/return', { final_state: 'SUCCEEDED', writes_files: false }),
    ])
    expect(bare.entries[1]).toMatchObject({ outcome: 'succeeded', writesFiles: false })
    const stopped = timeline([
      at('wheel/handover', {}),
      at('wheel/return', { final_state: 'CANCELLED' }),
    ])
    expect(stopped.entries[1]).toMatchObject({ outcome: 'stopped' })
    const failed = timeline([
      at('wheel/handover', {}),
      at('wheel/return', { final_state: 'FAILED' }),
    ])
    expect(failed.entries[1]).toMatchObject({ outcome: 'failed' })
    // 受理时就打回（2026-10-14 现网：版本对不上）：不是「没做完」，带上为什么
    const rejected = timeline([
      at('wheel/handover', {}),
      at('wheel/return', { final_state: 'REJECTED', reason_text: '旧版已经换下' }),
    ])
    expect(rejected.entries[1]).toMatchObject({ outcome: 'rejected', reason: '旧版已经换下' })
  })

  it('同一个文件改了两次：在「改动」栏里合成一行', () => {
    const files = byFile([
      { path: '/p/a.md', how: 'add', added: 3, removed: 0, diff: 'x' },
      { path: '/p/a.md', how: 'update', added: 1, removed: 2, diff: 'y' },
      { path: '/p/b.md', how: 'update', added: 1, removed: 1, diff: 'z' },
    ])
    expect(files).toEqual([
      { path: '/p/a.md', how: 'add', added: 4, removed: 2, diffs: [{ diff: 'x' }, { diff: 'y' }] },
      { path: '/p/b.md', how: 'update', added: 1, removed: 1, diffs: [{ diff: 'z' }] },
    ])
    expect(relativeTo('/p', '/p/a.md')).toBe('a.md')
    expect(relativeTo('/p', '/q/a.md')).toBe('/q/a.md')
    expect(relativeTo(null, '/q/a.md')).toBe('/q/a.md')
  })
})

// 本机上限（approval.md 第三条路）：代理经会合点报上来的那次决定，摆成一行
describe('电脑上的那次允许', () => {
  const base = {
    id: '11111111-1111-4111-8111-111111111111',
    session_id: '22222222-2222-4222-8222-222222222222',
    kind: 'record',
    task_id: null,
    attempt_id: null,
    created_at: '2026-10-12T08:00:00Z',
  }
  const report = (cursor: number, decision: string, sandbox: string, network: boolean) =>
    conversationEventSchema.parse({
      ...base,
      cursor,
      type: 'agent/localPermission',
      payload: {
        id: '33333333-3333-4333-8333-333333333333',
        conn: 'abcd1234',
        threadId: '44444444-4444-4444-8444-444444444444',
        requestDigest: 'f0e1d2c3b4a5968778695a4b3c2d1e0f' + 'f0e1d2c3b4a5968778695a4b3c2d1e0f',
        permissionDigest: '0'.repeat(64),
        decision,
        scope: { sandbox, network },
        expiresAt: 1760256000,
      },
    })

  it('允许了：范围、摘要前 12 位，一条一行', () => {
    const line = timeline([report(1, 'approved', 'workspace-write', true)])
    expect(line.entries).toEqual([
      {
        kind: 'local',
        key: 'local:33333333-3333-4333-8333-333333333333',
        decision: 'approved',
        sandbox: 'workspace-write',
        network: true,
        digest: 'f0e1d2c3b4a5',
      },
    ])
    // 它不是一轮对话，不改「在干什么」和「上一轮怎么结束的」
    expect(line.live).toBeNull()
    expect(line.last).toBe('none')
  })

  it('没允许：照样摆出来；不认识的沙箱档位当只读', () => {
    const line = timeline([report(2, 'denied', 'something-new', false)])
    expect(line.entries[0]).toMatchObject({
      kind: 'local',
      decision: 'denied',
      sandbox: 'read-only',
    })
  })

  it('专家拿着方向盘时也不藏：那是你在电脑上做的决定', () => {
    const handover = conversationEventSchema.parse({
      ...base,
      cursor: 1,
      type: 'wheel/handover',
      payload: {},
    })
    const line = timeline([handover, report(2, 'approved', 'read-only', true)])
    expect(line.entries.map((entry) => entry.kind)).toEqual(['handover', 'local'])
  })
})

// 活动行的那句细节（0002 第九节）：正在跑的命令、正在查的数据；别的没有
describe('活动行的细节', () => {
  const base = {
    id: '11111111-1111-4111-8111-111111111111',
    session_id: '22222222-2222-4222-8222-222222222222',
    kind: 'item',
    task_id: null,
    attempt_id: null,
    created_at: '2026-10-12T08:00:00Z',
  }
  const ev = (cursor: number, type: string, payload: Record<string, unknown>) =>
    conversationEventSchema.parse({ ...base, cursor, type, payload })

  it('样例里停在等批准：没有细节', () => {
    expect(liveDetail(timeline(work()))).toBeNull()
  })

  it('仅在本轮最终消息为空且已完成时提示', () => {
    const start = [
      ev(1, 'turn/requested', { text: '查订单', request_id: 'r1' }),
      ev(2, 'turn/accepted', { request_id: 'r1', thread_id: 'th', turn: { id: 't1' } }),
      ev(3, 'turn/started', { threadId: 'th', turn: { id: 't1' } }),
    ]
    const reply = (text: string) =>
      ev(4, 'item/completed', {
        threadId: 'th',
        turnId: 't1',
        item: { type: 'agentMessage', text },
      })
    const done = ev(6, 'turn/completed', {
      threadId: 'th',
      turn: { id: 't1', status: 'completed' },
    })
    const notice = (stream: ConversationEvent[]) =>
      timeline(stream).entries.filter((e) => e.kind === 'notice' && e.what === 'emptyReply')
    expect(notice([...start, reply('')])).toHaveLength(0)
    expect(notice([...start, reply(''), done])).toHaveLength(1)
    expect(notice([...start, reply(''), { ...reply('核对中'), cursor: 5 }, done])).toHaveLength(0)
  })

  it('正在跑命令：细节是命令本身', () => {
    const running = timeline([
      ev(1, 'turn/requested', { text: '列一下目录' }),
      ev(2, 'turn/started', { turn: { id: 't1' } }),
      ev(3, 'item/started', {
        item: {
          id: 'c1',
          type: 'commandExecution',
          command: 'ls -la',
          cwd: '/p',
          status: 'inProgress',
        },
        turn_id: 't1',
      }),
    ])
    expect(running.live).toBe('command')
    expect(liveDetail(running)).toBe('ls -la')
  })

  it('在想：没有细节', () => {
    const thinking = timeline([
      ev(1, 'turn/requested', { text: '你好' }),
      ev(2, 'turn/started', { turn: { id: 't1' } }),
    ])
    expect(thinking.live).toBe('thinking')
    expect(liveDetail(thinking)).toBeNull()
  })
})

describe('新建、删除的文件（账 147）', () => {
  const item = (how: string, diff: string) => ({
    id: 'patch-9',
    type: 'fileChange',
    status: 'completed',
    changes: [{ path: '/p/成稿.md', kind: { type: how }, diff }],
  })

  it('Codex 给的是整份内容：按行数算新增，列表行不算删掉', () => {
    const content = '# 成稿\n\n- 毛利率 0.52\n- 净利率 0.31\n'
    const [file] = changeStep(item('add', content), false).files
    expect(file).toMatchObject({ how: 'add', added: 4, removed: 0 })
    expect(file!.diff.split('\n')).toEqual(['+# 成稿', '+', '+- 毛利率 0.52', '+- 净利率 0.31'])
    const [gone] = changeStep(item('delete', content), false).files
    expect(gone).toMatchObject({ how: 'delete', added: 0, removed: 4 })
  })

  it('已经一行一个 + 的（照补丁写的）原样用', () => {
    const [file] = changeStep(item('add', '+# 待办\n+\n+- 核对\n'), false).files
    expect(file).toMatchObject({ added: 3, removed: 0, diff: '+# 待办\n+\n+- 核对\n' })
  })
})

describe('专家每步交回的原文（账 148）', () => {
  it('先说一句再贴 JSON：说明留一行，原文折起来；只是说话的不动', () => {
    expect(splitArtifact('第 4 步取数完成，交回如下：\n```json\n{"rows": 5}\n```')).toEqual({
      summary: '第 4 步取数完成，交回如下：',
      raw: '```json\n{"rows": 5}\n```',
    })
    expect(splitArtifact('算好了五年的毛利率。\n{\n  "gross_margin": [0.52]\n}')).toEqual({
      summary: '算好了五年的毛利率。',
      raw: '{\n  "gross_margin": [0.52]\n}',
    })
    expect(splitArtifact('{"a": 1}')).toEqual({ summary: null, raw: '{"a": 1}' })
    expect(splitArtifact('先把两份文件写进去。')).toBeNull()
    expect(splitArtifact('')).toBeNull()
  })
})

describe('同项目专家排队', () => {
  const task = '00000000-0000-4000-8000-000000000101'
  const behind = '00000000-0000-4000-8000-000000000102'
  const event = (type: string, payload: Record<string, unknown>, id = task): ConversationEvent => ({
    ...work()[0],
    type,
    task_id: id,
    payload,
  })
  const queued = event('task/queued', { task_id: task, behind })

  it('还没有模型轮次的排队任务也有明确状态', () => {
    expect(timeline([queued]).entries).toHaveLength(0)
    expect(queuedTaskOf([queued])).toEqual({ task, behind })
    expect(queuedTaskOf([queued, event('task/dequeued', {})])).toBeNull()
  })

  it('前面任务的取消不等于本任务已经启动', () => {
    expect(queuedTaskOf([queued, event('task/state', { to: 'CANCELLED' }, behind)])).toEqual({
      task,
      behind,
    })
  })

  it.each(['VALIDATING', 'CANCELLED', 'REJECTED'])('本任务进入 %s 后去掉排队提示', (to) => {
    expect(queuedTaskOf([queued, event('task/state', { to })])).toBeNull()
  })
})

describe('一步久无进展的提醒（账 183）', () => {
  const event = (cursor: number, type: string, payload: Record<string, unknown>) =>
    conversationEventSchema.parse({
      id: `00000000-0000-4000-8000-${String(cursor).padStart(12, '0')}`,
      session_id: '00000000-0000-4000-8000-000000000999',
      cursor,
      kind: 'task',
      type,
      payload,
      task_id: null,
      attempt_id: null,
      created_at: '2026-11-06T00:00:00Z',
    })

  it('只摆一条提醒，不算停下、不算失败', () => {
    const line = timeline([event(1, 'step/stalled', { step_id: 's1', minutes: 30 })])
    expect(line.entries).toEqual([
      { kind: 'notice', key: 'notice:1', what: 'stalled', minutes: 30 },
    ])
    expect(line.last).not.toBe('failed')
  })
})

it('切换前按原事件认回聊天，后续工作回合不会继承聊天标识', () => {
  const base = work().find((event) => event.type === 'turn/requested')!
  const line = timeline([
    { ...base, cursor: 1, payload: { text: '聊天中提到文件' } },
    { ...base, cursor: 2, type: 'session/project_attached', payload: {} },
    { ...base, cursor: 3, type: 'session/kind_changed', payload: { from: 'chat', to: 'work' } },
    { ...base, cursor: 4, payload: { text: '确认后开始工作' } },
  ])
  const requests = line.entries.filter((row) => row.kind === 'user')
  expect(requests.map((row) => [row.text, row.wasChat])).toEqual([
    ['聊天中提到文件', true],
    ['确认后开始工作', undefined],
  ])
})
