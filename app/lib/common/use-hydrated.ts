'use client'

import { useSyncExternalStore } from 'react'

const subscribe = () => () => {}
const client = () => true
const server = () => false

/** Show client-only controls after React can handle their first interaction. */
export function useHydrated() {
  return useSyncExternalStore(subscribe, client, server)
}
