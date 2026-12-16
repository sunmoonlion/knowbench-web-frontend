// A disconnected decision must be looked up by its original identifier. Never store its terms.
export function remember(key: string, id: string | null) {
  try {
    if (id) sessionStorage.setItem(key, id)
    else sessionStorage.removeItem(key)
  } catch {
    /* The original record still carries the receipt when browser storage is unavailable. */
  }
}
export function recall(key: string) {
  try {
    const id = sessionStorage.getItem(key)
    return id && /^[a-f0-9-]{36}$/.test(id) ? id : null
  } catch {
    return null
  }
}
