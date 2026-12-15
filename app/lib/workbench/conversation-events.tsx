'use client'

// 一段对话的事件：先按游标把已有的取完，再开实时流接着收；按游标去重。断了退避重连，重连前再补取一次。
// 一段对话只开一条流：页面放一个 Provider，各功能（对话、花费）都从这里读。
import { useTranslations } from 'next-intl'
import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'

import {
  conversationEventSchema,
  eventsPageSchema,
  type ConversationEvent,
} from '@/contracts/workbench-v2'

import { sessionRecovery } from '@/lib/auth/session-recovery'
import { getJson, seg, WorkbenchError } from './http'

export type StreamState = 'connecting' | 'live' | 'offline'

type Value = { events: ConversationEvent[]; state: StreamState }

const Context = createContext<Value | null>(null)

const PAGE = 1000

function Unavailable() {
  const t = useTranslations('chat')
  return <p role="alert">{t('unavailable')}</p>
}

export function ConversationEventsProvider({
  conversation,
  children,
}: {
  conversation: string
  children: React.ReactNode
}) {
  const [events, setEvents] = useState<ConversationEvent[]>([])
  const [state, setState] = useState<StreamState>('connecting')
  const [denied, setDenied] = useState<string | null>(null)
  const cursor = useRef(0)
  const expired = useSyncExternalStore(
    sessionRecovery.subscribe,
    sessionRecovery.snapshot,
    () => false,
  )

  useEffect(() => {
    if (expired) {
      cursor.current = 0
      setEvents([])
      return
    }
    const generation = sessionRecovery.version()
    setDenied(null)
    let stopped = false
    let source: EventSource | null = null
    let timer: ReturnType<typeof setTimeout> | null = null
    let attempt = 0
    const stale = () => stopped || generation !== sessionRecovery.version()
    cursor.current = 0
    setEvents([])

    const revoke = () => {
      cursor.current = 0
      setEvents([])
      setDenied(conversation)
    }

    const append = (incoming: ConversationEvent[]) => {
      const fresh = incoming.filter((event) => event.cursor > cursor.current)
      if (!fresh.length) return
      cursor.current = fresh[fresh.length - 1].cursor
      setEvents((previous) => [...previous, ...fresh])
    }

    const catchUp = async () => {
      for (;;) {
        const page = await getJson(
          eventsPageSchema,
          `/api/workbench/sessions/${seg(conversation)}/events?limit=${PAGE}${
            cursor.current > 0 ? `&after=${cursor.current}` : ''
          }`,
        )
        if (stale()) return
        append(page.events)
        if (page.events.length < PAGE) return
      }
    }

    const connect = async () => {
      if (stale()) return
      setState('connecting')
      try {
        await catchUp()
      } catch (error) {
        if (stale()) return
        if (error instanceof WorkbenchError && (error.status === 403 || error.status === 404)) {
          revoke()
          return
        }
        setState('offline')
        return retry()
      }
      if (stale()) return
      const stream = new EventSource(
        `/api/workbench/sessions/${seg(conversation)}/stream?after=${cursor.current}`,
        { withCredentials: true },
      )
      source = stream
      const end = (loginExpired: boolean) => {
        if (stale() || source !== stream) return
        source = null
        stream.close()
        if (loginExpired) sessionRecovery.expire(generation)
        else revoke()
      }
      stream.addEventListener('session-expired', () => end(true))
      stream.addEventListener('conversation-unavailable', () => end(false))
      const reconnect = () => {
        if (stale() || source !== stream) return
        source = null
        stream.close()
        setState('offline')
        retry()
      }
      stream.onopen = () => {
        if (stale() || source !== stream) return
        attempt = 0
        setState('live')
      }
      stream.onmessage = (message) => {
        if (stale() || source !== stream) return
        try {
          append([conversationEventSchema.parse(JSON.parse(message.data))])
        } catch {
          reconnect()
        }
      }
      stream.onerror = reconnect
    }

    const retry = () => {
      if (stale()) return
      const delay = Math.min(30_000, 1000 * 2 ** Math.min(attempt, 5))
      attempt += 1
      timer = setTimeout(() => void connect(), delay)
    }

    void connect()
    return () => {
      stopped = true
      source?.close()
      if (timer) clearTimeout(timer)
    }
  }, [conversation, expired])

  if (denied === conversation) return <Unavailable />
  return <Context.Provider value={{ events, state }}>{children}</Context.Provider>
}

export function useConversationEvents() {
  const value = useContext(Context)
  if (value === null) {
    throw new Error('useConversationEvents must be used inside ConversationEventsProvider')
  }
  return value
}
