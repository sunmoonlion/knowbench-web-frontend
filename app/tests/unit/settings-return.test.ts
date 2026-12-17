import { describe, it, expect } from 'vitest'
import { settingsFrom, taskDestination } from '@/lib/workbench/settings-return'
import { routes } from '@/lib/workbench/routes'
const id = '9273366a-ea00-45fa-ac02-5c2da8a0ccf0'
const locale = 'zh-CN'
const work = routes.projectConversation(locale, id, id)
describe('模型设置的返回位置', () => {
  it('保留项目、原会话与经校验的方法版本', () => {
    const version = { method_id: id, version: 7, digest: 'sha256:' + 'b'.repeat(64) }
    const expert =
      routes.askExpert(locale, id, id) +
      '&formal_method=' +
      encodeURIComponent(JSON.stringify(version))
    for (const url of [
      expert,
      work + '?commission=' + id,
      routes.chat(locale, id),
      routes.home(locale, 'work') + '&project=' + id,
    ]) {
      const link = new URL(settingsFrom(locale, url), 'https://example.test')
      expect(taskDestination(locale, link.searchParams.get('returnTo'))).toBe(url)
    }
  })
  it.each([
    '//other.example.test',
    'https://example.test',
    '/en/workbench',
    '/zh-CN/workbench/../settings',
    work + '#draft',
    work + '?commission=' + id + '&commission=' + id,
    work + '?redirect=/admin',
    routes.askExpert(locale, id) + '?formal_method=%7B%7D',
    routes.home(locale) + '?question=private',
  ])('拒绝不受支持的位置 %s', (url) => {
    expect(settingsFrom(locale, url)).toBe(routes.settings(locale))
  })
})
