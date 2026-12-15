'use client'

// 一段对话的事件：先按游标把已有的取完，再开实时流接着收；按游标去重。断了退避重连，重连前再补取一次。
// 一段对话只开一条流：页面放一个 Provider，各功能（对话、花费）都从这里读。
import { QueryClientContext } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'

import {
  conversationEventSchema,
  eventsPageSchema,
  type ConversationEvent,
} from '@/contracts/workbench-v2'

import { sessionRecovery } from '@/lib/auth/session-recovery'
import { turnThread } from './turn-identity'
import { turnIdOf, text } from './items'
import { getJson, seg, WorkbenchError } from './http'

export type StreamState = 'connecting' | 'live' | 'offline'

type Value = { events: ConversationEvent[]; state: StreamState }

const Context = createContext<Value | null>(null)

const PAGE = 1000

class HistoryGap extends Error {}

function Reconnecting() {
  const t = useTranslations('conversation')
  return <p role="status">{t('stream.offline')}</p>
}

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
  return (
    <ScopedEvents key={conversation} conversation={conversation}>
      {children}
    </ScopedEvents>
  )
}

function ScopedEvents({
  conversation,
  children,
}: {
  conversation: string
  children: React.ReactNode
}) {
  const client = useContext(QueryClientContext)
  const [accessChange, setAccessChange] = useState(0)
  const [rechecking, setRechecking] = useState(false)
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
    let refresh: ReturnType<typeof setTimeout> | null = null
    let attempt = 0
    const stale = () => stopped || generation !== sessionRecovery.version()
    cursor.current = 0
    setEvents([])

    let scope: string | undefined
    let linked = false
    const seen = new Map<string, string>()
    const related = new Set([conversation])
    const clearRelated = () => {
      cursor.current = 0
      setEvents([])
      void client?.resetQueries({
        predicate: ({ queryKey }) =>
          queryKey[0] === 'workbench' &&
          (queryKey[1] === 'projects' ||
            queryKey[1] === 'conversations' ||
            queryKey[1] === 'pending' ||
            (queryKey[1] === 'expert' && queryKey[2] === 'overview') ||
            queryKey.some((key) => typeof key === 'string' && related.has(key))),
      })
    }

    const accessChanged = () => {
      if (stale()) return
      stopped = true
      source?.close()
      source = null
      setRechecking(true)
      clearRelated()
      setAccessChange((value) => value + 1)
    }

    const revoke = () => {
      clearRelated()
      setDenied(conversation)
    }

    const append = (incoming: ConversationEvent[], expected?: number | null) => {
      const continuing = cursor.current > 0 || source !== null
      const fresh: ConversationEvent[] = []
      let next = cursor.current
      const batch = new Map<string, string>()
      for (const event of [...incoming].sort((a, b) => a.cursor - b.cursor)) {
        if (event.session_id !== conversation) throw new HistoryGap()
        const identity = JSON.stringify([
          event.cursor,
          event.type,
          turnThread(event.payload),
          turnIdOf(event.payload) ?? text(event.payload.turn_id),
          text(event.payload.request_id),
          event.task_id,
          event.attempt_id,
          event.previous_visible_cursor,
        ])
        const known = seen.get(event.id) ?? batch.get(event.id)
        if (known) {
          if (known !== identity) throw new HistoryGap()
          continue
        }
        if (event.cursor <= next) throw new HistoryGap()
        if (
          (linked || event.previous_visible_cursor !== undefined) &&
          event.previous_visible_cursor !== next
        )
          throw new HistoryGap()
        batch.set(event.id, identity)
        next = event.cursor
        fresh.push(event)
      }
      if (expected !== undefined && expected !== next) throw new HistoryGap()
      // Commit the cursor only when the entire page belongs to this visible history.
      for (const [id, key] of batch) seen.set(id, key)
      for (const event of fresh) {
        if (event.task_id) related.add(event.task_id)
        if (typeof event.payload.interaction_id === 'string')
          related.add(event.payload.interaction_id)
      }
      cursor.current = next
      if (!fresh.length) return
      setEvents((previous) => [...previous, ...fresh])
      if (
        continuing &&
        !refresh &&
        fresh.some(
          (e) =>
            e.type === 'turn/completed' ||
            e.type === 'task/state' ||
            e.type === 'step/deliverable' ||
            e.type.startsWith('interaction/') ||
            e.type === 'session/kind_changed',
        )
      ) {
        refresh = setTimeout(() => {
          refresh = null
          if (stale()) return
          void client?.invalidateQueries({
            predicate: ({ queryKey }) =>
              queryKey[0] === 'workbench' &&
              (queryKey[1] === 'projects' ||
                queryKey[1] === 'conversations' ||
                (queryKey[1] === 'commissions' && queryKey.includes(conversation)) ||
                queryKey[1] === 'project'),
          })
        }, 250)
      }
      const changes = new Set(
        fresh.filter((e) => e.type.startsWith('interaction/')).map((e) => e.payload.interaction_id),
      )
      if (changes.size) {
        void client?.invalidateQueries({
          predicate: ({ queryKey }) =>
            queryKey[0] === 'workbench' &&
            ((queryKey[1] === 'conversation' && queryKey[2] === conversation) ||
              queryKey[1] === 'pending' ||
              (queryKey[1] === 'expert' && queryKey[2] === 'overview') ||
              (queryKey[1] === 'review' && changes.has(queryKey[2]))),
        })
      }
    }

    const catchUp = async () => {
      for (;;) {
        const previous = cursor.current
        const page = await getJson(
          eventsPageSchema,
          `/api/workbench/sessions/${seg(conversation)}/events?limit=${PAGE}${
            cursor.current > 0 ? `&after=${cursor.current}` : ''
          }`,
        )
        if (stale()) return
        if (scope && scope !== page.access_revision) return accessChanged()
        scope = page.access_revision
        if (linked && !page.linked_cursors) throw new HistoryGap()
        linked = page.linked_cursors === true
        append(page.events, linked ? page.next_cursor : undefined)
        if (page.events.length >= PAGE && cursor.current === previous) throw new HistoryGap()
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
        if (error instanceof HistoryGap) {
          clearRelated()
          setRechecking(true)
          seen.clear()
          scope = undefined
          linked = false
        }
        if (error instanceof WorkbenchError && error.status === 409) return accessChanged()
        if (error instanceof WorkbenchError && (error.status === 403 || error.status === 404)) {
          revoke()
          return
        }
        setState('offline')
        return retry()
      }
      if (stale()) return
      setRechecking(false)
      const stream = new EventSource(
        `/api/workbench/sessions/${seg(conversation)}/stream?after=${cursor.current}` +
          (scope ? '&access_revision=' + scope : ''),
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
      stream.addEventListener('access-changed', () => {
        if (source === stream) accessChanged()
      })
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
        } catch (error) {
          if (error instanceof HistoryGap) return accessChanged()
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
      if (refresh) clearTimeout(refresh)
    }
  }, [conversation, expired, accessChange, client])

  if (denied === conversation) return <Unavailable />
  if (rechecking) return state === 'offline' ? <Reconnecting /> : null
  return <Context.Provider value={{ events, state }}>{children}</Context.Provider>
}

export function useConversationEvents() {
  const value = useContext(Context)
  if (value === null) {
    throw new Error('useConversationEvents must be used inside ConversationEventsProvider')
  }
  return value
}
