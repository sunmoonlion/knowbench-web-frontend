import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// The recorder hashes each body. Resolve the request in the manifest instead of a sequence number.
export function previewSample(
  scenario: 'full' | 'empty',
  path: RegExp,
  matches: (data: Record<string, unknown>) => boolean = () => true,
): Record<string, unknown> {
  const folder = join(process.cwd(), 'preview/fixtures', scenario)
  const manifest = JSON.parse(readFileSync(join(folder, 'manifest.json'), 'utf8')) as {
    responses: Array<{ method: string; path: string; file: string }>
  }
  for (const entry of manifest.responses) {
    if (entry.method !== 'GET' || !path.test(entry.path)) continue
    const body = JSON.parse(readFileSync(join(folder, entry.file), 'utf8'))
    if (matches(body)) return body
  }
  throw new Error('Missing recorded response ' + path.source)
}
