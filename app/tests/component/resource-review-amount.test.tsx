import { fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { expect, it, vi } from 'vitest'
import { reviewSchema } from '@/contracts/workbench-v2'
import { ReviewPanel } from '@/features/expert/ui/review-panel'
import messages from '@/messages/zh-CN.json'
import { previewSample } from '../preview-sample'
const example = reviewSchema.parse(
  previewSample('full', /\/interactions\/[^/]+$/, (data) => {
    const value = data.interaction as { kind: string; status: string }
    return value.kind === 'input' && value.status === 'pending'
  }),
)

it('点击追加，检查实际交给运行页的答复', () => {
  const original = example.interaction
  const review = reviewSchema.parse({
    ...example,
    interaction: {
      ...original,
      kind: 'resource',
      status: 'pending',
      pending: {
        ...original.pending,
        options: [{ id: 'topup', label: '追加', consequence: '增加本次预算', needs_amount: true }],
      },
    },
  }).interaction
  const send = vi.fn()
  render(
    <NextIntlClientProvider locale="zh-CN" messages={messages} timeZone="Asia/Shanghai">
      <ReviewPanel review={review} token="test" answering={false} failed={false} onAnswer={send} />
    </NextIntlClientProvider>,
  )
  const button = screen.getByRole('button', { name: '追加' })
  expect(button).toBeDisabled()
  const input = screen.getByLabelText('追加金额（元）')
  fireEvent.change(input, { target: { value: '0' } })
  expect(button).toBeDisabled()
  fireEvent.change(input, { target: { value: '2.25' } })
  fireEvent.click(button)
  expect(send).toHaveBeenCalledWith({ decision: 'topup', amount: '2.25' })
})

it('核对原文件后才提交专用答复和重做要求', () => {
  const review = reviewSchema.parse({
    ...example,
    interaction: {
      ...example.interaction,
      pending: {
        ...example.interaction.pending,
        title: '请核对文件后再决定是否重做',
        options: [
          { id: 'stop', label: '停止', consequence: '停止办理', needs_amount: false },
          {
            id: 'reviewed_rework',
            label: '已核对，重做这一步',
            consequence: '可能产生新费用',
            needs_amount: false,
          },
        ],
      },
    },
  }).interaction
  const send = vi.fn()
  render(
    <NextIntlClientProvider locale="zh-CN" messages={messages} timeZone="Asia/Shanghai">
      <ReviewPanel review={review} token="test" answering={false} failed={false} onAnswer={send} />
    </NextIntlClientProvider>,
  )
  expect(screen.getByText('可能产生新费用')).toBeInTheDocument()
  expect(send).not.toHaveBeenCalled()
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '请保留新的首行' } })
  fireEvent.click(screen.getByRole('button', { name: '已核对，重做这一步' }))
  expect(send).toHaveBeenCalledWith({
    decision: 'reviewed_rework',
    answer: { text: '请保留新的首行' },
  })
})
