import { render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { expect, it } from 'vitest'
import { SkillDifference } from '@/features/methods/ui/skill-difference'
import type { DependencyOption, Edition, ToolRequirement } from '@/lib/workbench/capabilities'
import zh from '@/messages/zh-CN.json'

const t = zh.skillVersions
const mail: DependencyOption = {
  url: 'https://mail.example.test/mcp',
  name: 'deliver',
  descriptor_digest: 'c'.repeat(64),
  service: '发信中心',
  effect: 'send',
  argument_fields: ['order', 'report', 'to', 'attachments'],
  resource_fields: [{ role: 'recipient', path: ['envelope', 'to'] }],
  open_arguments: false,
  attachment_field: 'attachments',
}
const need = {
  url: mail.url,
  name: mail.name,
  descriptor_digest: mail.descriptor_digest,
  purpose: '仅将已核对的缺货单通知发货仓',
}
const current: Edition = {
  id: crypto.randomUUID(),
  name: '多仓核对',
  description: '合并签收清单',
  version: '1',
  digest: 'd'.repeat(64),
  source: null,
  imported_from: 'zip',
  files: [],
  tools: [],
}
const path = 'summarize.cjs'
function show(requirement: ToolRequirement, options = [mail], old = current) {
  render(
    <NextIntlClientProvider messages={zh} locale="zh-CN" timeZone="UTC">
      <SkillDifference
        options={options}
        current={old}
        candidate={{
          version: '2',
          description: '按仓汇总并在需要时发信',
          scripts: [path],
          files: [{ path, sha256: 'a'.repeat(64), size: 100, media_type: 'text/plain' }],
          requirements: [requirement],
        }}
      />
    </NextIntlClientProvider>,
  )
}
it('shows reviewed transfers and code changes without opening file details', () => {
  show(need)
  expect(screen.getByText(t.permission.send)).toBeVisible()
  expect(screen.getByText(/order, report, to, attachments/)).toBeVisible()
  expect(screen.getByText(/envelope\.to/)).toBeVisible()
  expect(screen.getByText(t.attachment.replace('{field}', 'attachments'))).toBeVisible()
  expect(screen.getByText(t.confirmRecipient)).toBeVisible()
  expect(screen.getByText(t.destination.replace('{service}', mail.url))).toBeVisible()
  expect(screen.getByText(need.purpose)).toBeVisible()
  expect(screen.getByText(t.programAccess)).toBeVisible()
  expect(screen.getByText(t.script + ' · ' + path)).toBeVisible()
  expect(screen.getByText(/查看文件差异/).parentElement).not.toHaveAttribute('open')
  expect(screen.queryByText(t.termsMissing)).toBeNull()
})
it.each(
  [
    [],
    [{ ...mail, descriptor_digest: 'f'.repeat(64) }],
    [{ ...mail, url: 'https://other.example.test/mcp' }],
  ].map((options) => ({ options })),
)('does not borrow disclosures from another service or definition', ({ options }) => {
  show(need, options)
  expect(screen.getByText(t.termsMissing)).toBeVisible()
  expect(screen.queryByText(t.permission.send)).toBeNull()
  expect(screen.queryByText(/envelope\.to/)).toBeNull()
})
it('rechecks a changed purpose and warns when available inputs are not exhaustive', () => {
  const unpinned = { url: mail.url, name: mail.name, purpose: need.purpose }
  show(
    unpinned,
    [
      {
        ...mail,
        open_arguments: true,
        effect: 'read',
        resource_fields: [],
        attachment_field: null,
      },
    ],
    { ...current, tools: [{ ...unpinned, purpose: '仅核对签收单', origin: 'declared' }] },
  )
  expect(screen.getByText(t.permission.read)).toBeVisible()
  expect(screen.getByText(t.moreFields)).toBeVisible()
  expect(screen.getByText(t.unpinned)).toBeVisible()
  expect(screen.queryByText(t.confirmRecipient)).toBeNull()
})
