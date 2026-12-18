'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { RequestFailure } from '@/components/common/request-failure'
import { useWorkbench } from '@/lib/workbench/context'
import { methodSkillCenterKey } from '@/lib/workbench/method-skill-center'
import {
  readDefaults,
  saveDefaults,
  type Defaults,
  type Picks,
} from '@/lib/workbench/operation-defaults'

const modes = ['chat', 'work'] as const
type Draft = { original: Defaults; picks: Picks; operation: string }
export function ConnectionDefaults({
  id,
  revision,
  active,
}: {
  id: string
  revision: number
  active: boolean
}) {
  const t = useTranslations('operationDefaults')
  const { csrfToken, user } = useWorkbench()
  const client = useQueryClient()
  const [open, show] = useState(false)
  const [draft, set] = useState<Draft | null>(null)
  const key = [...methodSkillCenterKey, user?.actorId, 'operation-defaults', id]
  const query = useQuery({
    queryKey: key,
    queryFn: () => readDefaults(id),
    enabled: open,
    retry: false,
    refetchOnWindowFocus: 'always',
    gcTime: 0,
  })
  const check = () => client.invalidateQueries({ queryKey: key })
  const save = useMutation({
    mutationFn: ({ original, picks, operation }: Draft) =>
      saveDefaults(original, picks, operation, csrfToken),
    retry: false,
    onSuccess: () => set(null),
    onSettled: check,
  })
  const current = query.data
  const data = draft?.original ?? current
  const changed =
    data?.basis !== current?.basis ||
    data?.revision !== current?.revision ||
    current?.asset_revision !== revision
  const picks = draft?.picks ?? {
    chat: current?.chat.selected ?? [],
    work: current?.work.selected ?? [],
  }
  const excess = (m: keyof Picks) => picks[m].slice(current?.[m].remaining ?? 0)
  const names = (keys: string[]) =>
    keys.map((k) => data?.options.find((o) => o.key === k)?.name ?? k).join(' / ') || t('empty')
  const edit = (picks: Picks) => {
    if (!data || changed || save.isPending) return
    save.reset()
    set({ original: data, picks, operation: crypto.randomUUID() })
  }
  return (
    <section className="min-w-0 space-y-3 text-sm [overflow-wrap:anywhere]">
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-expanded={open}
        onClick={() => show(!open)}
      >
        {t('title')}
      </Button>
      {open &&
        (query.isError ? (
          <RequestFailure error={query.error} retry={() => void check()} />
        ) : data && current ? (
          <>
            <p>{t('hint')}</p>
            {current.reason === 'legacy' && <p role="status">{t('legacy')}</p>}
            {['inactive', 'renewed'].includes(current.reason) && <p>{t('cleared')}</p>}
            {current.reason === 'unset' ? (
              <p>{t('unset')}</p>
            ) : (
              modes.map((mode) => (
                <div key={mode}>
                  <p>{t('saved', { mode: t(mode), names: names(current[mode].selected) })}</p>
                  {!!current[mode].unavailable.length && (
                    <p>{t('missing', { names: current[mode].unavailable.join(' / ') })}</p>
                  )}
                </div>
              ))
            )}
            {changed && <p role="alert">{t('changed')}</p>}
            <fieldset disabled={changed || save.isPending} className="min-w-0">
              <div className="grid grid-cols-[minmax(0,1fr)_4rem_4rem] items-center border-b text-center">
                <span className="text-left">{t('operation')}</span>
                {modes.map((k) => (
                  <span key={k}>{t(k)}</span>
                ))}
              </div>
              {data.options.map((o) => (
                <div
                  key={o.key}
                  className="grid grid-cols-[minmax(0,1fr)_4rem_4rem] items-center border-b"
                >
                  <span>
                    {o.name}
                    {!o.available && (
                      <span className="text-muted-foreground block">
                        {active ? t('unverified') : t('inactive')}
                      </span>
                    )}
                  </span>
                  {modes.map((mode) => (
                    <label className="flex min-h-11 items-center justify-center" key={mode}>
                      <input
                        type="checkbox"
                        aria-label={o.name + ' · ' + t(mode)}
                        disabled={!o.available}
                        checked={picks[mode].includes(o.key)}
                        onChange={(e) =>
                          edit({
                            ...picks,
                            [mode]: e.target.checked
                              ? [...picks[mode], o.key]
                              : picks[mode].filter((k) => k !== o.key),
                          })
                        }
                      />
                    </label>
                  ))}
                </div>
              ))}
            </fieldset>
            {modes.map((k) =>
              excess(k).length ? (
                <p role="alert" key={k}>
                  {t('limit', { mode: t(k), limit: current[k].remaining, names: names(excess(k)) })}
                </p>
              ) : null,
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                disabled={
                  !draft ||
                  changed ||
                  modes.some((k) => excess(k).length > 0) ||
                  save.isPending ||
                  query.isFetching
                }
                onClick={() => draft && save.mutate(draft)}
              >
                {t('save')}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={save.isPending || changed}
                onClick={() => edit({ chat: [], work: [] })}
              >
                {t('clear')}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={save.isPending}
                onClick={() => {
                  set(null)
                  save.reset()
                  void check()
                }}
              >
                {t('cancel')}
              </Button>
            </div>
            {save.isSuccess && <p role="status">{t('done')}</p>}
            {save.isError && <RequestFailure error={save.error} retry={() => void check()} />}
          </>
        ) : (
          <p>{t('loading')}</p>
        ))}
    </section>
  )
}
