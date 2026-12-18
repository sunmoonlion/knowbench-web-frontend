'use client'
import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { RequestFailure } from '@/components/common/request-failure'
import { useWorkbench } from '@/lib/workbench/context'
import {
  getDiscovery,
  saveDiscovery,
  type DiscoverySettings,
  methodSkillCenterKey,
} from '@/lib/workbench/method-skill-center'

export function SkillDiscovery() {
  const { user, csrfToken } = useWorkbench()
  const t = useTranslations('skillDiscovery')
  const owner = user?.actorId
  const key = [...methodSkillCenterKey, owner, 'discovery']
  const client = useQueryClient()
  const [open, show] = useState(false)
  const [draft, set] = useState<DiscoverySettings | null>(null)
  const current = useQuery({
    queryKey: key,
    queryFn: getDiscovery,
    enabled: open && !!owner,
    retry: false,
    refetchOnWindowFocus: 'always',
  })
  const save = useMutation({
    mutationFn: (body: DiscoverySettings) =>
      saveDiscovery({ ...body, operation_id: crypto.randomUUID() }, csrfToken),
    retry: false,
    onSuccess: (r) => {
      client.setQueryData(key, r)
      set(null)
    },
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  })
  const value = draft ?? current.data
  const changed = current.data && draft && current.data.revision !== draft.revision
  return (
    <section className="space-y-2 text-sm">
      <Button size="sm" variant="outline" aria-expanded={open} onClick={() => show(!open)}>
        {t('title')}
      </Button>
      {open && (
        <>
          <p>{t('hint')}</p>
          {current.isError ? (
            <RequestFailure error={current.error} retry={() => void current.refetch()} />
          ) : (
            value && (
              <>
                {(['chat', 'work'] as const).map((k) => (
                  <label key={k} className="flex min-h-10 items-center gap-2">
                    <input
                      type="checkbox"
                      disabled={save.isPending || !!changed}
                      checked={value[k]}
                      onChange={(e) => {
                        save.reset()
                        set({ ...value, [k]: e.target.checked })
                      }}
                    />
                    {t(k)}
                  </label>
                ))}
                {changed && current.data && (
                  <p role="alert">
                    {t('changed', {
                      chat: t(current.data.chat ? 'yes' : 'no'),
                      work: t(current.data.work ? 'yes' : 'no'),
                    })}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    disabled={!draft || !!changed || save.isPending || current.isFetching}
                    onClick={() => draft && save.mutate(draft)}
                  >
                    {t('save')}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={save.isPending}
                    onClick={() => {
                      save.reset()
                      set(null)
                    }}
                  >
                    {t('reset')}
                  </Button>
                </div>
                {save.isSuccess && <p role="status">{t('saved')}</p>}
                {save.isError && (
                  <RequestFailure error={save.error} retry={() => void current.refetch()} />
                )}
              </>
            )
          )}
        </>
      )}
    </section>
  )
}
