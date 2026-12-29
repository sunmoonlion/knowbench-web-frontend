import { WorkbenchError } from '../error'

// The key includes the actor and immutable target revision. Never persist the payload.
export function pendingSubmission(key: string) {
  function read() {
    try {
      return sessionStorage.getItem(key)
    } catch {
      return undefined
    }
  }

  function clear(operation?: string) {
    try {
      if (!operation || read() === operation) sessionStorage.removeItem(key)
    } catch {
      // A confirmed receipt is still readable if browser storage becomes unavailable.
    }
  }

  async function submit<T>(
    send: (operation: string) => Promise<T>,
    operation: string = crypto.randomUUID(),
  ) {
    if (read() !== null) throw new WorkbenchError('check_original_result')
    sessionStorage.setItem(key, operation)
    try {
      const receipt = await send(operation)
      clear(operation)
      return receipt
    } catch (error) {
      if (
        error instanceof WorkbenchError &&
        ([400, 401, 403, 404, 422].includes(error.status ?? 0) ||
          (error.status === 429 && error.code === 'busy_before_acceptance') ||
          (error.status === 409 && error.code === 'stale_state_version'))
      )
        clear(operation)
      throw error
    }
  }

  return { read, clear, submit }
}
