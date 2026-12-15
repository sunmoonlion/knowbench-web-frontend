import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { ExternalHistory } from '@/features/agents'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('shell.foot')
  return { title: t('agents'), robots: { index: false, follow: false } }
}

export default async function AgentsPage({
  searchParams,
}: {
  searchParams: Promise<{ connection?: string }>
}) {
  const { connection } = await searchParams
  const t = await getTranslations('externalHistory')
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl space-y-5 px-4 py-6 lg:px-6 lg:py-10">
        <h1 className="text-xl font-semibold">{t('title')}</h1>
        <ExternalHistory selected={connection} />
      </div>
    </div>
  )
}
