import { describe, expect, it, vi } from 'vitest'

import { changeModelConnection, fetchPrefs, savePrefs } from '@/features/settings/api/client'

import { connectionPage } from '@/lib/workbench/queries'
import { WorkbenchError } from '@/lib/workbench/http'
import { previewSample } from '../preview-sample'
const prefs = previewSample('empty', /\/prefs$/)

const id = '00000000-0000-5000-8000-000000000001'
const csrf = 'csrf-token-value-that-is-long-enough-1234'

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('设置页的接口', () => {
  it('改动类的请求：同源、带 CSRF、带一次一个的追踪号', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
      json({
        preferences: { ...prefs, revision: 1, approval_policy: 'on-request' },
        receipt: {
          operation: id,
          revision: 1,
          at: new Date().toISOString(),
          approval_policy: 'on-request',
          reviewer: null,
          role_bindings: {},
        },
      }),
    )
    await savePrefs(
      { operation: id, revision: 0, basis: 'b'.repeat(64), approval_policy: 'on-request' },
      csrf,
      fetchImpl,
    )
    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).toBe('/api/workbench/prefs')
    expect(init).toMatchObject({ credentials: 'same-origin', cache: 'no-store' })
    const headers = init?.headers as Record<string, string>
    expect(headers['X-CSRF-Token']).toBe(csrf)
    expect(headers['X-Correlation-Id']).toMatch(/[0-9a-f-]{36}/)
  })

  it('出错时带出后端给的错误码', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(json({ code: 'credential_store_unavailable', status: 503 }, 503))
    await expect(
      changeModelConnection(
        {
          kind: 'create',
          operation: id,
          input: {
            connection_name: 'a',
            model_names: ['kimi-k3'],
            base_url: null,
            sandbox_id: null,
            provider: 'kimi',
            api_key: 'k'.repeat(20),
          },
        },
        csrf,
        fetchImpl,
      ),
    ).rejects.toEqual(
      expect.objectContaining<Partial<WorkbenchError>>({
        code: 'credential_store_unavailable',
        status: 503,
      }),
    )
  })

  it('答复不合契约就当失败，不往下用', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(json({ approval_policy: 'whatever' }))
    await expect(fetchPrefs(fetchImpl)).rejects.toMatchObject({ code: 'contract_invalid' })
  })

  it('key 的清单里多出密钥字段：当契约不符，密钥不进页面', async () => {
    const leaking = {
      id,
      connection_id: id,
      revision: 1,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      revoked_at: null,
      sandbox_id: null,
      base_url: null,
      model_names: ['kimi-k3'],
      connection_name: 'a',
      provider: 'kimi',
      hint: '1234',
      status: 'active',
      api_key: 'sk-leak',
    }
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        json({ contract_version: 2, cursor: null, has_active: true, credentials: [leaking] }),
      )
    await expect(connectionPage('', fetchImpl)).rejects.toMatchObject({ code: 'contract_invalid' })
  })
})
