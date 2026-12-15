import { act, renderHook } from '@testing-library/react'
import { beforeEach, afterEach, expect, it } from 'vitest'

import { clearOtherDrafts, useHomeDraft } from '@/lib/workbench/drafts'
import type { Mode } from '@/lib/workbench/routes'

beforeEach(() => sessionStorage.clear())
afterEach(() => sessionStorage.clear())
type Origin = {
  actor: string
  mode: Mode
  given: string | null
  reference: string | null
  incoming: string
}
const chat: Origin = { actor: 'first', mode: 'chat', given: null, reference: null, incoming: '' }
const work: Origin = { ...chat, mode: 'work' }
const expert: Origin = { ...chat, mode: 'expert', reference: 'expert A', incoming: 'question A' }
const useEntryDraft = ({ actor, mode, given, reference, incoming }: Origin) =>
  useHomeDraft(actor, mode, given, reference, incoming)
it('separates drafts by caller and recovers the chosen project on a fresh mount', () => {
  const h = renderHook(useEntryDraft, { initialProps: chat })
  act(() => h.result.current.setText('未发送'))
  h.rerender(work)
  expect(h.result.current.text).toBe('')
  act(() => h.result.current.setText('后续工作'))
  act(() => h.result.current.setProjectId('target'))
  h.rerender({ ...chat, given: 'another' })
  expect(h.result.current.text).toBe('')
  expect(h.result.current.projectId).toBe('another')
  h.rerender(expert)
  expect(h.result.current.text).toBe('question A')
  act(() => h.result.current.setText('编辑 A'))
  h.rerender({ ...expert, reference: 'expert B' })
  expect(h.result.current.text).toBe('question A')
  h.rerender(expert)
  expect(h.result.current.text).toBe('编辑 A')
  h.rerender(chat)
  expect(h.result.current.text).toBe('未发送')
  h.unmount()
  const next = renderHook(useEntryDraft, { initialProps: work })
  expect(next.result.current).toMatchObject({ text: '后续工作', projectId: 'target' })
  act(() => next.result.current.clearDraft())
  expect(next.result.current).toMatchObject({ text: '', projectId: null })
})
it('removes stale drafts, preserves unrelated storage and never restores a legacy unowned question', () => {
  const h = renderHook(useEntryDraft, { initialProps: chat })
  act(() => h.result.current.setText('甲的问题'))
  sessionStorage.setItem('workbench.question', '旧问题')
  sessionStorage.setItem('unrelated', 'keep')
  h.rerender({ ...chat, actor: 'second' })
  expect(h.result.current.text).toBe('')
  clearOtherDrafts('second')
  expect(sessionStorage.getItem('workbench.question')).toBeNull()
  h.unmount()
  expect(renderHook(useEntryDraft, { initialProps: chat }).result.current.text).toBe('')
  expect(sessionStorage.getItem('unrelated')).toBe('keep')
})

it('keeps later edits if an earlier question receives a delayed acknowledgement', () => {
  const h = renderHook(useEntryDraft, { initialProps: chat })
  act(() => h.result.current.setText('first'))
  const accepted = h.result.current.clearDraft
  act(() => h.result.current.setText('second'))
  act(() => accepted())
  expect(h.result.current.text).toBe('second')
  h.unmount()
  const recovered = renderHook(useEntryDraft, { initialProps: chat })
  expect(recovered.result.current.text).toBe('second')
})
