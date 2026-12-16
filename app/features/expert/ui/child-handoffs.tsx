'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { useWorkbench } from '@/lib/workbench/context'
import { readHandoffs } from '../api/handoffs'

export function ChildHandoffs({ task }: { task: string }) {
  const t = useTranslations('formalIntake')
  const { user } = useWorkbench()
  const [open, setOpen] = useState(false)
  const query = useQuery({
    queryKey: ['expert-child-handoffs', user?.actorId, task],
    queryFn: () => readHandoffs(task),
    enabled: open && !!user?.actorId,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: 'always',
  })
  const state = (value: string) => {
    const key = `handoffState.${value.toUpperCase()}`
    return t.has(key) ? t(key) : value
  }
  const visible = open && user?.actorId && !query.isFetching && !query.isError ? query.data : null
  return (
    <details className="min-w-0 break-words" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer py-3">{t('handoffTitle')}</summary>
      {open && (
        <>
          {query.isFetching && <p role="status">{t('handoffLoading')}</p>}
          {(!user?.actorId || query.isError) && <p role="alert">{t('handoffError')}</p>}
          {visible?.parents.length === 0 && <p>{t('handoffEmpty')}</p>}
          {visible?.parents.map((parent) => (
            <section
              key={parent.parent_call_id}
              className="mb-3 min-w-0 space-y-2 border-l-2 pl-3 text-sm [overflow-wrap:anywhere]"
            >
              {parent.children.map((child) => (
                <div key={child.child_call_id}>
                  <p className="font-medium">
                    {child.rounds[0]?.request.role.join(' / ')} · {state(child.state)}
                  </p>
                  {child.rounds.map((r, index) => (
                    <details key={r.request.attempt_id ?? child.child_call_id}>
                      <summary className="cursor-pointer py-3">
                        {t('handoffRound', { round: index + 1, version: r.request.version })}
                      </summary>
                      {r.receipts.map((s, i) => (
                        <div key={i} className="space-y-1 py-1">
                          <p>
                            {[
                              state(s.state),
                              s.executor.reported_model ?? s.executor.model,
                              s.cost_pending
                                ? t('handoffCostPending')
                                : s.cost !== null
                                  ? t('handoffCost', { cost: s.cost })
                                  : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                          {s.artifacts.map((a) => (
                            <p className="break-all" key={a.id}>
                              {t('handoffVersion', { version: a.version })} <code>{a.digest}</code>
                            </p>
                          ))}
                        </div>
                      ))}
                      {r.late.map((l) => (
                        <p key={l.operation_call_id}>
                          {t('handoffLate')} {state(l.status)} · {l.operation_call_id}
                        </p>
                      ))}
                    </details>
                  ))}
                </div>
              ))}
              {parent.missing.length > 0 && (
                <p>
                  {t('handoffMissing', {
                    roles: parent.missing.map((role) => role.join(' / ')).join(', '),
                  })}
                </p>
              )}
            </section>
          ))}
          {user?.actorId && (
            <Button
              disabled={query.isFetching}
              type="button"
              variant="outline"
              onClick={() => void query.refetch()}
            >
              {t('handoffRefresh')}
            </Button>
          )}
        </>
      )}
    </details>
  )
}
