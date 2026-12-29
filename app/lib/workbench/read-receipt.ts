import type { QueryClient, QueryKey } from '@tanstack/react-query'

import { WorkbenchError } from './http'

export function temporaryReadFailure(error: unknown) {
  return (
    error instanceof WorkbenchError &&
    (error.status === undefined
      ? error.code === 'backend_unavailable'
      : error.status === 408 || error.status === 429 || error.status >= 500)
  )
}

// A caller may show only the original number, prior status and check time
// on transport failure. Never resurrect an older read after losing authority.
export async function readReceipt<T>(
  client: QueryClient,
  key: QueryKey,
  read: () => Promise<T>,
): Promise<T> {
  try {
    return await read()
  } catch (error) {
    if (!temporaryReadFailure(error) && client.getQueryData(key)) client.setQueryData(key, null)
    throw error
  }
}
