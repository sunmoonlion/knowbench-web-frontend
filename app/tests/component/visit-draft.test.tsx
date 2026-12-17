import { webcrypto } from 'node:crypto'
import { act, render, renderHook, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { ResumePosition } from '@/components/platform/resume-position'
import { clearOtherDrafts, useHomeDraft } from '@/lib/workbench/drafts'
import { draftIsCurrent, DraftUnavailable, prepareVisitDraft } from '@/lib/workbench/visit-draft'

const useEditor = () => useHomeDraft('actor-a', 'work', null, null, '')
beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto)
  sessionStorage.clear()
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  sessionStorage.clear()
})
it('checks an exact tab revision without duplicating draft text or replacing newer edits', async () => {
  const hook = renderHook(useEditor)
  expect(prepareVisitDraft()).toBeNull()
  act(() => hook.result.current.setProjectId('chosen'))
  act(() => hook.result.current.setText('private note'))
  const visit = prepareVisitDraft()!
  await visit.save()
  expect(prepareVisitDraft()?.id).toBe(visit.id)
  expect(JSON.stringify(visit)).not.toContain('private note')
  expect(Object.values(sessionStorage).filter((s) => s.includes('private note'))).toHaveLength(1)
  expect(await draftIsCurrent(visit.id)).toBe(true)
  act(() => hook.result.current.setText('a later edit'))
  expect(() => visit.check()).toThrow(DraftUnavailable)
  expect(await draftIsCurrent(visit.id)).toBe(false)
  hook.unmount()
  const fresh = renderHook(useEditor)
  expect(fresh.result.current).toMatchObject({ text: 'a later edit', projectId: 'chosen' })
  clearOtherDrafts('actor-b')
  expect(sessionStorage.length).toBe(0)
})
it('stops when storage fails and retries with the latest in-memory text', async () => {
  const h = renderHook(useEditor)
  act(() => h.result.current.setText('earlier'))
  const block = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('quota')
  })
  act(() => h.result.current.setText('new'))
  expect(prepareVisitDraft).toThrow(DraftUnavailable)
  block.mockRestore()
  const visit = prepareVisitDraft()!
  await visit.save()
  expect(await draftIsCurrent(visit.id)).toBe(true)
  h.unmount()
  expect(renderHook(useEditor).result.current.text).toBe('new')
  clearOtherDrafts()
  expect(await draftIsCurrent(visit.id)).toBe(false)
})
it('does not drop incoming pinned context when a return cannot restore it', () => {
  renderHook(() => useHomeDraft('actor-a', 'expert', null, 'pinned', 'question'))
  expect(prepareVisitDraft).toThrow(DraftUnavailable)
})

it.each([true, false])(
  'shows only the affected changes on a late return (business changed %s)',
  async (changed) => {
    const id = 'c86eca36-5fae-4c0d-a260-1514540ecbdb'
    vi.stubGlobal('fetch', async () =>
      Response.json({
        locale: 'en',
        page: 'workbench',
        selectors: { mode: 'chat' },
        tab_draft: id,
        changed,
      }),
    )
    render(<ResumePosition reference={id} locale="en" />)
    await screen.findByText(/draft changed/)
    expect(!!screen.queryByText(/original item has changed/)).toBe(changed)
    expect(screen.getByRole('link', { name: 'View latest' })).toHaveAttribute(
      'href',
      '/en/workbench?mode=chat',
    )
  },
)
