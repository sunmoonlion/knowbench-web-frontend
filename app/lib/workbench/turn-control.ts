import type { ConversationEvent } from '@/contracts/workbench-v2'
import { turnIdOf, text } from './items'

export type StopTarget = { request_id: string; turn_id: string | null }

// The visible prompt is the target. Old history without a receipt is read-only.
export function turnControl(events: readonly ConversationEvent[]) {
  const prompt = events.findLast((event) => event.type === 'turn/requested')
  const id = text(prompt?.payload.request_id)
  if (!prompt || !id || (prompt.payload.by && prompt.payload.by !== 'user')) return null
  const matches = events.filter(
    (event) => event.type === 'turn/accepted' && event.payload.request_id === id,
  )
  if (matches.length > 1) return null
  const command = text(prompt.payload.command_id)
  if (matches[0]?.payload.command_id && command && command !== matches[0].payload.command_id)
    return null
  const turn = matches.length ? turnIdOf(matches[0].payload) : null
  if (matches.length && !turn) return null
  let stopping = false
  let verify = false
  for (const event of events) {
    if (event.cursor <= prompt.cursor) continue
    const same = event.payload.request_id === id
    if (event.type === 'turn/completed' && turn && turnIdOf(event.payload) === turn) return null
    if (!same) continue
    if (event.type === 'turn/cancelled') return null
    if (event.type === 'command/verification_required') {
      verify = true
      stopping = true
    }
    if (event.type === 'command/failed') {
      if (event.payload.kind === 'turn.start') return null
      if (event.payload.kind === 'turn.interrupt') verify = true
    }
    if (event.type === 'turn/stop_pending' || event.type === 'turn/stop_requested') stopping = true
  }
  return {
    target: { request_id: id, turn_id: turn },
    stopping,
    verify,
    waitingCommand: !turn && !stopping && !verify ? command : '',
  }
}
