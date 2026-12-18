'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useSearchParams } from 'next/navigation'
import { useRef, useState, useSyncExternalStore, type Ref } from 'react'
import { z } from 'zod'

import { Button } from '@/components/ui/button'
import { useWorkbench } from '@/lib/workbench/context'
import { readMethod } from '@/lib/workbench/formal-method-reference'
import { getJson, WorkbenchError } from '@/lib/workbench/http'
import { MatchCap, useMatchCap } from './match-cap'
import { startRound, findRound, type ExpertSource } from '@/lib/workbench/start-formal-match'

const noSubscribe = () => () => {}
class ReceiptStorageError extends Error {}

const receiptQuery = (actor: string | undefined, project: string, key: string | null) => ({
  queryKey: ['workbench', 'expert-receipt', actor, project, key],
  queryFn: () => findRound(project, key!),
  retry: false,
  refetchOnWindowFocus: false,
})

export function FormalExpertStart({
  project,
  question,
  from = null,
  task = null,
  ended = false,
  initialOffset = 0,
  blocked,
  actionLabel,
  startButtonRef,
  onStarted,
}: {
  project: string
  question: string
  from?: ExpertSource | null
  task?: string | null
  ended?: boolean
  initialOffset?: number
  blocked: boolean
  actionLabel?: string
  startButtonRef?: Ref<HTMLButtonElement>
  onStarted: (id: string, question: string) => void
}) {
  const t = useTranslations('formalIntake')
  const problem = useTranslations('home.problem')
  const { csrfToken, user } = useWorkbench()
  const availability = useQuery({
    queryKey: ['formal-expert-entry'],
    queryFn: () => getJson(z.object({ unified: z.boolean() }), '/api/workbench/expert/entry'),
  })
  const params = useSearchParams()
  const [submitted, setSubmitted] = useState<string | null>(null)
  const pins = params.getAll('formal_method')
  const named = pins.length > 1 ? '' : (pins[0] ?? null)
  const reference = readMethod(named)
  const [empty, setEmpty] = useState<{ search: string; next: number | null } | null>(null)
  const pending = useRef<{ identity: string; key: string } | null>(null)
  const locked = useRef(false)
  const current = question.trim()
  const storageKey = `workbench:draft:${user?.actorId ?? ''}:expert:${project}:${from?.source_session ?? ''}:${task ?? ''}`
  const cap = useMatchCap('expert', storageKey, availability.data?.unified === true)
  const search = JSON.stringify([project, from, task, current, named, cap.amount])
  const [sendingKey, setSendingKey] = useState<string | null>(null)
  const client = useQueryClient()
  const stored = useSyncExternalStore(
    noSubscribe,
    () => {
      if (!user?.actorId) return null
      try {
        const value = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null')
        return z.uuid().safeParse(value?.key).data ?? null
      } catch {
        return null
      }
    },
    () => null,
  )
  const previous = sendingKey ?? stored
  const receipt = useQuery({
    ...receiptQuery(user?.actorId, project, previous),
    enabled: !!previous && !sendingKey,
  })
  const unknown =
    receipt.isError && !(receipt.error instanceof WorkbenchError && receipt.error.status === 404)
  const emptyPage = empty?.search === search ? empty : null
  const offset = emptyPage?.next ?? initialOffset
  const start = useMutation({
    mutationFn: async () => {
      const identity = offset ? JSON.stringify([search, offset]) : search
      if (!pending.current || pending.current.identity !== identity) {
        let key = crypto.randomUUID()
        try {
          const old = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null')
          if (old?.identity === identity && z.uuid().safeParse(old.key).success) key = old.key
        } catch {
          /* retry still works within this page */
        }
        pending.current = { identity, key }
      }
      // A return to this tab must always be able to look up a lost response.
      const record = JSON.stringify(pending.current)
      try {
        if (!user?.actorId) throw new ReceiptStorageError()
        sessionStorage.setItem(storageKey, record)
        if (sessionStorage.getItem(storageKey) !== record) throw new ReceiptStorageError()
      } catch {
        throw new ReceiptStorageError()
      }
      const key = pending.current.key
      setSendingKey(key)
      const result = await startRound(project, csrfToken, {
        idempotency_key: key,
        match_budget: cap.terms,
        question: current,
        ...(offset ? { directory_offset: offset } : {}),
        ...(reference ? { reference } : {}),
        ...(task && !ended ? { revises: task } : {}),
        ...from,
      }).catch(async (error: unknown) => {
        if (
          error instanceof WorkbenchError &&
          error.status &&
          error.status >= 400 &&
          error.status < 500
        )
          throw error
        // Keep a failed lookup visible. Only a confirmed missing receipt permits a retry.
        return client.fetchQuery(receiptQuery(user?.actorId, project, key))
      })
      if ('task_id' in result) {
        setSubmitted(search)
        onStarted(result.task_id, current)
      }
      setEmpty('empty' in result ? { search, next: result.next } : null)
      setSendingKey(null)
      pending.current = null
      try {
        sessionStorage.removeItem(storageKey)
      } catch {
        /* optional */
      }
    },
    retry: false,
  })
  return (
    <div className="space-y-2">
      {previous && unknown && (
        <div role="alert">
          <p>{t('receiptUnknown')}</p>
          <Button
            variant="outline"
            type="button"
            disabled={receipt.isFetching}
            onClick={() => void receipt.refetch()}
          >
            {t('checkReceipt')}
          </Button>
        </div>
      )}
      {previous && receipt.data && !unknown && (
        <Button
          variant="outline"
          onClick={() => {
            const saved = receipt.data
            if (!saved) return
            try {
              sessionStorage.removeItem(storageKey)
            } catch {
              /* no tab storage */
            }
            pending.current = null
            setSendingKey(null)
            start.reset()
            onStarted(saved.task_id, saved.question)
          }}
        >
          {t('recover')}
        </Button>
      )}
      {availability.data?.unified === false && <p>{t('unavailableAccount')}</p>}
      {availability.isError && <p role="alert">{t('availabilityError')}</p>}
      {named !== null && (
        <p>
          {reference
            ? t('named', { id: reference.method_id, version: reference.version })
            : t('invalidPin')}
        </p>
      )}
      {availability.data?.unified === true && (
        <MatchCap cap={cap} disabled={start.isPending || unknown} />
      )}
      <Button
        type="button"
        ref={startButtonRef}
        disabled={
          availability.data?.unified !== true ||
          !cap.valid ||
          blocked ||
          (emptyPage !== null && emptyPage.next === null && initialOffset > 0) ||
          (named !== null && !reference) ||
          !current ||
          current.length > 2000 ||
          start.isPending ||
          unknown ||
          (!!previous && !sendingKey && receipt.isPending) ||
          receipt.isFetching ||
          !!receipt.data ||
          submitted === search
        }
        onClick={async () => {
          if (locked.current) return
          locked.current = true
          try {
            await start.mutateAsync()
          } catch {
            /* shown below */
          } finally {
            locked.current = false
          }
        }}
      >
        {emptyPage?.next ? t('continueSearch') : (actionLabel ?? t('unifiedTitle'))}
      </Button>
      <p className="text-muted-foreground text-sm">{t('cost')}</p>
      {emptyPage && <p role="status">{emptyPage.next ? t('emptyWindow') : t('empty')}</p>}
      {start.isError && !unknown && !receipt.data && (
        <p role="alert">
          {start.error instanceof ReceiptStorageError
            ? t('saveFailed')
            : start.error instanceof WorkbenchError && problem.has(start.error.code)
              ? problem(start.error.code)
              : t('failed')}
        </p>
      )}
    </div>
  )
}
