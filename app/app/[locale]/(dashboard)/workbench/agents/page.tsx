import type { Metadata } from 'next'
import Link from 'next/link'
import { routes } from '@/lib/workbench/routes'
import { getLocale, getTranslations } from 'next-intl/server'
import { ExternalHistory, PersonalAgents } from '@/features/agents'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('shell.foot')
  return { title: t('agents'), robots: { index: false, follow: false } }
}

export default async function AgentsPage({
  searchParams,
}: {
  searchParams: Promise<{ connection?: string; tab?: string }>
}) {
  const { connection, tab } = await searchParams
  const locale = await getLocale()
  const t = await getTranslations('personalAgents')
  const title = await getTranslations('shell.foot')
  const section =
    tab === 'external' || connection
      ? 'external'
      : tab === 'collaboration'
        ? 'collaboration'
        : 'mine'
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl space-y-5 px-4 py-6 lg:px-6 lg:py-10">
        <h1 className="text-xl font-semibold">{title('agents')}</h1>
        <nav
          aria-label={title('agents')}
          className="flex flex-wrap gap-x-5 gap-y-2 border-b text-sm"
        >
          {(['mine', 'external', 'collaboration'] as const).map((key) => (
            <Link
              key={key}
              aria-current={section === key ? 'page' : undefined}
              className={
                section === key
                  ? 'border-primary border-b-2 pb-2 font-semibold'
                  : 'text-muted-foreground pb-2'
              }
              href={routes.agents(locale) + (key === 'mine' ? '' : '?tab=' + key)}
            >
              {t(key)}
            </Link>
          ))}
        </nav>
        {section === 'external' ? (
          <ExternalHistory selected={connection} />
        ) : section === 'collaboration' ? (
          <section className="space-y-3 text-sm">
            <h2 className="font-semibold">{t('single')}</h2>
            <p>{t('bounds')}</p>
          </section>
        ) : (
          <PersonalAgents />
        )}
      </div>
    </div>
  )
}
