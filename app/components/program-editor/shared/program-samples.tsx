'use client'

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useFormatter, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import type { ProgramTarget } from '@/lib/program-editor/sources'
import { sampleRequest, type LoadSamples, type SampleCursor } from '@/lib/program-editor/samples'

type Props = {
  scope: string
  from: ProgramTarget & { entry?: string }
  to: ProgramTarget & { entry?: string }
  load: LoadSamples
}

export function ProgramSamples(props: Props) {
  const { scope, from, to } = props
  return <Pair key={JSON.stringify([scope, sampleRequest(from, to, {})])} {...props} />
}

function Pair({ scope, from, to, load }: Props) {
  const t = useTranslations('programTrial')
  const format = useFormatter()
  const [cursor, select] = useState<SampleCursor>({})
  const request = sampleRequest(from, to, cursor)
  const query = useQuery({
    queryKey: ['program-samples', scope, request],
    queryFn: () => load(request),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: 'always',
  })
  const page = query.isError || query.isFetching ? undefined : query.data
  return (
    <section
      className="min-w-0 space-y-2 rounded-lg border p-3 text-sm [overflow-wrap:anywhere]"
      aria-label={t('samples.title')}
    >
      <h5 className="font-medium">{t('samples.title')}</h5>
      <p>{t('samples.scope')}</p>
      {query.isError ? (
        <p role="alert">{t('samples.unavailable')}</p>
      ) : !page ? (
        <p role="status">{t('loading')}</p>
      ) : (
        <>
          <div className="grid min-w-0 gap-3 md:grid-cols-2">
            {(['baseline', 'candidate'] as const).map((side) => {
              const version = side === 'baseline' ? from.version : to.version
              const row = page[side]
              const bound = (side === 'baseline' ? from : to).entry
              const key = side === 'baseline' ? 'older_baseline' : 'older_candidate'
              return (
                <div className="min-w-0 space-y-1" key={side}>
                  <h6 className="font-medium">v{version}</h6>
                  {row ? (
                    <>
                      <p>
                        {format.dateTime(new Date(row.created_at), {
                          dateStyle: 'short',
                          timeStyle: 'medium',
                        })}{' '}
                        · {row.trial_id.slice(0, 8)}
                      </p>
                      {row.entry_key && <p>{t('samples.entry', { entry: row.entry_key })}</p>}
                      {row.entry_key && bound && row.entry_key !== bound && (
                        <p role="alert">{t('samples.otherEntry', { entry: bound })}</p>
                      )}
                      <p>{t('state.' + row.state)}</p>
                      <p>{t('compare.' + row.comparison)}</p>
                      {row.has_older && (
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-11"
                          onClick={() => select({ ...cursor, [key]: row.trial_id })}
                        >
                          {t('older')} · v{version}
                        </Button>
                      )}
                    </>
                  ) : (
                    <p>{t('samples.none')}</p>
                  )}
                </div>
              )
            })}
          </div>
          <div role="status" className="space-y-1">
            <p>
              {t(
                page.same_inputs === null
                  ? 'samples.unverified'
                  : page.same_inputs
                    ? 'samples.same'
                    : 'samples.different',
              )}
            </p>
            {page.same_environment === false && <p>{t('samples.environment')}</p>}
            {page.same_inputs && (
              <>
                <p>
                  {t(
                    page.same_expectations === null
                      ? 'samples.noExpected'
                      : page.same_expectations
                        ? 'samples.expectedSame'
                        : 'samples.expectedChanged',
                  )}
                </p>
                <p className="font-medium">
                  {t(page.same_outputs ? 'samples.outputsSame' : 'samples.outputsChanged')}
                </p>
              </>
            )}
          </div>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          type="button"
          className="min-h-11"
          disabled={query.isFetching}
          onClick={() => void query.refetch()}
        >
          {t('refresh')}
        </Button>
        {(cursor.older_baseline || cursor.older_candidate) && (
          <Button variant="outline" type="button" className="min-h-11" onClick={() => select({})}>
            {t('latest')}
          </Button>
        )}
      </div>
    </section>
  )
}
