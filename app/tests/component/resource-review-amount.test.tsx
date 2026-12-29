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

const budget = {
  work_id: '83d72993-4214-4ca7-8ded-d23164ec4d15',
  currency: 'CNY',
  limit: '100.00',
  used: '70.00',
  reserved: '20.00',
  pending: 1,
  segment_limit: '30.000001',
  segment_used: '10.00',
  segment_reserved: '20.00',
  left: '0.000001',
  required: '1.00',
  change: null,
  availability_pending: false,
  can_increase: true,
  can_resume: false,
}
function panel(send: ReturnType<typeof vi.fn>, fields = {}, digest = 'original') {
  const original = example.interaction
  const review = reviewSchema.parse({
    ...example,
    interaction: {
      ...original,
      kind: 'resource',
      status: 'pending',
      subject: { digest, budget: { ...budget, ...fields } },
      pending: {
        ...original.pending,
        options: [
          { id: 'topup', label: '增加预算', consequence: '增加本单预算' },
          { id: 'adjust', label: '调整做法', consequence: '保留原预算' },
          { id: 'resume_budget', label: '按原预算继续', consequence: '重新核准' },
          { id: 'stop', label: '结束本单', consequence: '结束委托' },
        ],
      },
    },
  }).interaction
  return (
    <NextIntlClientProvider locale="zh-CN" messages={messages} timeZone="Asia/Shanghai">
      <ReviewPanel review={review} token="test" answering={false} failed={false} onAnswer={send} />
    </NextIntlClientProvider>
  )
}

it('先核对两层上限和追加金额，明确确认才发送', () => {
  const send = vi.fn()
  render(panel(send))
  fireEvent.click(screen.getByRole('button', { name: '增加预算' }))
  const input = screen.getByLabelText('追加金额（元）')
  const button = screen.getByRole('button', { name: '确认增加预算' })
  for (const value of ['0', '-1', '1.0000001', '1e1', '999999999999.99']) {
    fireEvent.change(input, { target: { value } })
    expect(button).toBeDisabled()
  }
  fireEvent.change(input, { target: { value: '2.259999' } })
  expect(screen.getByText(/102.259999.*32.26/)).toBeInTheDocument()
  expect(send).not.toHaveBeenCalled()
  fireEvent.click(button)
  expect(send).toHaveBeenCalledWith({
    decision: 'topup',
    amount: '2.259999',
    answer: { limit: '102.259999', segment_limit: '32.26' },
  })
})
it('查回新费用会清除旧确认，未核清时不能提交', () => {
  const send = vi.fn()
  const { rerender } = render(panel(send))
  fireEvent.click(screen.getByRole('button', { name: '增加预算' }))
  fireEvent.change(screen.getByLabelText('追加金额（元）'), { target: { value: '3.50' } })
  rerender(panel(send, { used: '71.00', reserved: '19.00' }, 'updated'))
  expect(screen.queryByRole('button', { name: '确认增加预算' })).toBeNull()
  rerender(panel(send, { left: null, availability_pending: true, can_increase: false }, 'pending'))
  expect(screen.queryByRole('button', { name: '增加预算' })).toBeNull()
  expect(screen.queryByRole('button', { name: '按原预算继续' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '结束本单' }))
  fireEvent.click(screen.getByRole('button', { name: '返回选择' }))
  expect(send).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: '调整做法' }))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: ' 使用现有材料 ' } })
  fireEvent.click(screen.getByRole('button', { name: '保存，暂不继续' }))
  expect(send).toHaveBeenCalledWith({ decision: 'adjust', answer: { text: '使用现有材料' } })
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
          { id: 'stop', label: '停止', consequence: '停止办理' },
          {
            id: 'reviewed_rework',
            label: '已核对，重做这一步',
            consequence: '可能产生新费用',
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
