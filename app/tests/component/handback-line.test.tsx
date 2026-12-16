import { render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { describe, expect, it, vi } from 'vitest'

import { TimelineEntry } from '@/features/work/ui/entries'
import type { Entry } from '@/lib/workbench/timeline'
import messages from '@/messages/zh-CN.json'

function line(entry: Entry) {
  return render(
    <NextIntlClientProvider locale="zh-CN" messages={messages}>
      <TimelineEntry
        entry={entry}
        directory={null}
        waiting={[]}
        answering={false}
        onAnswer={vi.fn()}
        onOpenDossier={vi.fn()}
      />
    </NextIntlClientProvider>,
  )
}

describe('专家交回那一行', () => {
  it('不写成稿文件的专家：不提工作底稿、不给按钮（qwen-005 走查：分身只回结果，右栏底稿是空的）', () => {
    for (const outcome of ['succeeded', 'stopped', 'failed'] as const) {
      const view = line({
        kind: 'handover',
        key: outcome,
        what: 'returned',
        outcome,
        writesFiles: false,
      })
      expect(screen.getByText(/不写成稿文件/)).toBeInTheDocument()
      expect(screen.queryByText(/右边栏/)).toBeNull()
      expect(screen.queryByRole('button', { name: '打开工作底稿' })).toBeNull()
      view.unmount()
    }
  })

  it('做完了：叫人去看工作底稿', () => {
    line({ kind: 'handover', key: 'a', what: 'returned', outcome: 'succeeded' })
    expect(screen.getByRole('button', { name: '打开工作底稿' })).toBeInTheDocument()
  })

  it('受理时就打回：说出为什么，不提底稿（2026-10-14 现网：版本对不上被打回，页面却说底稿在右边栏）', () => {
    line({
      kind: 'handover',
      key: 'b',
      what: 'returned',
      outcome: 'rejected',
      reason: '这个委托是按专家的旧版建的，旧版已经换下，请重新请一次专家',
    })
    expect(screen.getByText(/一步也没做.*旧版已经换下/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '打开工作底稿' })).toBeNull()
    expect(screen.queryByText(/右边栏/)).toBeNull()
  })
})

it.each([
  ['failed', '专家未完成委托'],
  ['stopped', '专家委托已停止'],
  ['rejected', '专家未接此委托'],
  ['succeeded', '专家已完成委托'],
] as const)('终态 %s 在主标题明确显示，不统一报交回成功', (outcome, title) => {
  line({ kind: 'handover', key: outcome, what: 'returned', outcome })
  expect(screen.getByText(title)).toBeInTheDocument()
  expect(screen.queryByText('专家交回了')).not.toBeInTheDocument()
})

it('在原会话说明受限重写已拦截，不留下可再授权的按钮', () => {
  line({
    kind: 'policy',
    decision: 'decline',
    key: 'p',
    command: 'file_change_in_project',
    source: 'policy',
    fileRetryBlocked: true,
  })
  expect(screen.getByText(/版本冲突/)).toBeVisible()
  expect(screen.getByText(/已阻止放宽限制后重新写入/)).toHaveTextContent('结果未明时不要重复提交')
  expect(screen.queryByRole('button')).toBeNull()
})

it('写入失败后从原行打开文件树，仅核对当前版本', () => {
  const onReviewFiles = vi.fn()
  const entry: Entry = {
    kind: 'change',
    key: 'one',
    step: {
      kind: 'change',
      id: 'edit',
      failed: true,
      running: false,
      files: [{ path: '/project/notes.txt', how: 'update', diff: '-a\n+b', added: 1, removed: 1 }],
    },
  }
  render(
    <NextIntlClientProvider locale="zh-CN" messages={messages}>
      <TimelineEntry
        entry={entry}
        directory="/project"
        waiting={[]}
        answering={false}
        onAnswer={vi.fn()}
        onReviewFiles={onReviewFiles}
      />
    </NextIntlClientProvider>,
  )
  expect(screen.getByText(/写入结果待核/)).toBeVisible()
  screen.getByRole('button', { name: '核对当前文件' }).click()
  expect(onReviewFiles).toHaveBeenCalledOnce()
  expect(screen.queryByRole('button', { name: /覆盖|重新写入/ })).toBeNull()
})
