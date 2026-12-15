'use client'

import { useTranslations } from 'next-intl'

export function PendingPages({
  query,
}: {
  query: {
    isError: boolean
    isFetching: boolean
    hasNextPage: boolean
    refetch: () => Promise<unknown>
    fetchNextPage: () => Promise<unknown>
  }
}) {
  const t = useTranslations('shell.pending')
  if (!query.isError && !query.hasNextPage) return null
  return (
    <div className="my-1 min-w-0 px-2 text-sm">
      {query.isError && <p role="alert">{t('failed')}</p>}
      <button
        type="button"
        className="rounded px-2 py-2 font-medium underline underline-offset-4"
        disabled={query.isFetching}
        onClick={() => void (query.isError ? query.refetch() : query.fetchNextPage())}
      >
        {query.isError ? t('refresh') : t('more')}
      </button>
    </div>
  )
}
