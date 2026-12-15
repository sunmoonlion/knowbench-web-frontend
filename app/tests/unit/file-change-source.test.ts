import { describe, it, expect } from 'vitest'
import { timeline, byFile } from '@/lib/workbench/timeline'
import type { ConversationEvent } from '@/contracts/workbench-v2'
const session = crypto.randomUUID()
const first = crypto.randomUUID()
const next = crypto.randomUUID()
function event(
  cursor: number,
  type: string,
  payload: Record<string, unknown>,
  sid = session,
): ConversationEvent {
  return {
    id: crypto.randomUUID(),
    cursor,
    session_id: sid,
    task_id: null,
    attempt_id: null,
    kind: 'turn',
    type,
    payload,
    created_at: '2026-12-15T16:21:00Z',
  }
}
const question = (index: number, request_id: string) =>
  event(index, 'turn/requested', { request_id, text: 'same' })
const accepted = (index: number, request_id: string, turnId: string) =>
  event(index, 'turn/accepted', { request_id, turnId })
const changed = (index: number, turnId: string, status = 'completed') =>
  event(index, 'item/completed', {
    turnId,
    item: {
      type: 'fileChange',
      id: 'same-item',
      status,
      changes: [{ path: '/d/notes.md', kind: { type: 'add' }, diff: 'line ' + index }],
    },
  })
describe('文件变更以受理回合为准', () => {
  it('同路径同条目号跨轮晚到保留两条，拒绝的第三条不进差异', () => {
    const data = [
      question(1, first),
      accepted(2, first, 'one'),
      question(3, next),
      accepted(4, next, 'two'),
      changed(5, 'two'),
      changed(6, 'one'),
      changed(7, 'three', 'declined'),
    ]
    const result = timeline(data)
    const files = byFile(result.changes)
    expect(files).toHaveLength(1)
    expect(files[0].diffs.map((f) => f.origin?.request)).toEqual([next, first])
    expect(files[0].diffs.map((f) => f.origin?.eventId)).toEqual([data[4].id, data[5].id])
    expect(result.entries.filter((e) => e.kind === 'change')).toHaveLength(3)
  })
  it('不以当前问题、另一会话或重复回执推断来源', () => {
    const receipt = accepted(2, first, 'one')
    for (const data of [
      [],
      [{ ...receipt, session_id: crypto.randomUUID() }],
      [receipt, accepted(3, next, 'one')],
      [receipt, accepted(3, first, 'two')],
      [receipt, question(4, first)],
    ]) {
      const result = timeline([question(1, first), ...data, changed(5, 'one')])
      expect(result.changes[0].origin?.request).toBeUndefined()
      expect(result.changes[0].origin?.turn).toBe('one')
    }
  })
})
