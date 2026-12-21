'use client'

import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { RequestFailure } from '@/components/common/request-failure'
import { pendingSubmission } from '@/components/program-editor/shared/pending-submission'
import type { ProgramListing } from '@/lib/program-editor/sources'
import { useWorkbench } from '@/lib/workbench/context'
import { methodSkillCenterKey, resourcePages } from '@/lib/workbench/method-skill-center'
import { readRecommendation, recommendProgram } from '@/lib/workbench/program-controls'

export function ProgramRecommendation({
  selected,
  busy,
}: {
  selected: ProgramListing
  busy: boolean
}) {
  const t = useTranslations('directRegistry.recommendation')
  const { user, csrfToken, locale } = useWorkbench()
  const id = selected.source_id
  const client = useQueryClient()
  // One outstanding decision for the entire program, even after another version opens.
  const pending = pendingSubmission(['recommendation', user?.actorId, id].join('/'))
  const [reviewed, review] = useState<string | null>(null)
  const basis = selected.recommendation_basis
  const action = useMutation({
    retry: false,
    networkMode: 'always',
    mutationFn: async (original: string | null) => {
      if (original) {
        const receipt = await readRecommendation(id, original)
        pending.clear(original)
        return receipt
      }
      if (!user?.actorId || !basis || basis !== reviewed || busy)
        throw new Error('Check the program selection')
      return pending.submit((operation) =>
        recommendProgram(selected, basis, !selected.recommended, operation, csrfToken),
      )
    },
    onSettled: async () => {
      review(null)
      await Promise.all([
        client.invalidateQueries({
          queryKey: [...methodSkillCenterKey, 'sources', user?.actorId, 'versions'],
        }),
        client.invalidateQueries({ queryKey: resourcePages(user?.actorId, locale) }),
      ])
    },
  })
  const original = pending.read()
  const receipt = action.data
  const disabled = busy || action.isPending || !user?.actorId || original === undefined
  return (
    <section className="space-y-2 text-sm">
      {receipt && (
        <p role="status">
          {t(receipt.recommend ? 'saved' : 'cleared', {
            generation: receipt.generation,
            version: receipt.version,
          })}
        </p>
      )}
      {original && !action.isPending ? (
        <>
          <p role="alert">{t('unknown')}</p>
          <Button className="min-h-11" variant="outline" onClick={() => action.mutate(original)}>
            {t('check')}
          </Button>
        </>
      ) : (
        <>
          {action.isError && <RequestFailure error={action.error} />}
          {reviewed && reviewed !== basis && !action.isPending && (
            <p role="alert">{t('changed')}</p>
          )}
          {basis &&
            (reviewed === basis ? (
              <div className="space-y-2 rounded border p-3">
                <p>{t('hint')}</p>
                {!selected.recommended && <p>{t('paused')}</p>}
                <div className="flex flex-wrap gap-2">
                  <Button
                    className="min-h-11"
                    disabled={disabled}
                    onClick={() => action.mutate(null)}
                  >
                    {t(selected.recommended ? 'clear' : 'confirm', { version: selected.version })}
                  </Button>
                  <Button
                    className="min-h-11"
                    variant="outline"
                    disabled={action.isPending}
                    onClick={() => review(null)}
                  >
                    {t('cancel')}
                  </Button>
                </div>
              </div>
            ) : (
              <Button
                className="min-h-11"
                variant="outline"
                disabled={disabled}
                onClick={() => {
                  action.reset()
                  review(basis)
                }}
              >
                {t(selected.recommended ? 'remove' : 'choose', { version: selected.version })}
              </Button>
            ))}
        </>
      )}
    </section>
  )
}
