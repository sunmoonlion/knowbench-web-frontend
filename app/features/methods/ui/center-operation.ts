'use client'

import { useState } from 'react'
import { z } from 'zod'
import { useWorkbench } from '@/lib/workbench/context'
import { WorkbenchError } from '@/lib/workbench/http'

function read(key: string) {
  try {
    return z.uuid().safeParse(sessionStorage.getItem(key)).data
  } catch {
    return undefined
  }
}

export function rejected(error: unknown) {
  return (
    error instanceof WorkbenchError && [400, 403, 404, 409, 413, 422].includes(error.status ?? 0)
  )
}

export function useCenterOperation(
  kind:
    | 'mcp-connection'
    | 'skill-preview'
    | 'skill-import'
    | 'skill-decision'
    | 'resource-specialty',
  handoff: string | null,
) {
  const { user } = useWorkbench()
  const owner = user?.actorId ?? ''
  const key = kind + ':' + owner + ':' + (handoff ?? 'center')
  const [waiting, setWaiting] = useState(() => read(key))
  const [busy, setBusy] = useState(false)
  function clear(id: string) {
    if (read(key) === id) sessionStorage.removeItem(key)
    setWaiting((value) => (value === id ? undefined : value))
  }
  async function run<T>(submit: (operation: string) => Promise<T>) {
    const prior = read(key) ?? waiting
    if (prior || !owner || busy) {
      setWaiting(prior)
      throw new WorkbenchError('check_original_result')
    }
    const id = crypto.randomUUID()
    sessionStorage.setItem(key, id)
    setBusy(true)
    try {
      const saved = await submit(id)
      clear(id)
      return saved
    } catch (error) {
      if (rejected(error)) {
        clear(id)
      } else setWaiting(id)
      throw error
    } finally {
      setBusy(false)
    }
  }
  return { owner, waiting, busy, clear, run, handoff }
}
export type CenterOperation = ReturnType<typeof useCenterOperation>
