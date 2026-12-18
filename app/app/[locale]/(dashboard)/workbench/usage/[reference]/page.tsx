import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { UsageOrigin } from '@/features/usage'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('usageOrigin')
  return { title: t('title'), robots: { index: false, follow: false } }
}

export default async function UsageOriginPage({
  params,
}: {
  params: Promise<{ reference: string }>
}) {
  const { reference } = await params
  return <UsageOrigin reference={reference} />
}
