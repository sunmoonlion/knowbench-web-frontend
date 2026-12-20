import { sendJson } from './http'
import { inspection } from '@/lib/program-editor/inspection'
export async function inspectProgram(
  content: string,
  filename: string | null,
  revision: number,
  csrfToken: string,
  signal: AbortSignal,
) {
  const candidate_id = crypto.randomUUID()
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(content))
  const digest =
    'sha256:' + Array.from(new Uint8Array(bytes), (x) => x.toString(16).padStart(2, '0')).join('')
  return sendJson(
    inspection.refine(
      (r) => r.candidate_id === candidate_id && r.revision === revision && r.digest === digest,
    ),
    '/api/workbench/method-skill-center/program-inspections',
    { csrfToken, signal, body: { candidate_id, revision, content, filename } },
  )
}
