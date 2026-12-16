import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'

import { AskExpertScreen } from '@/features/expert'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('askExpert')
  return { title: t('title'), robots: { index: false, follow: false } }
}

const one = (value: string | string[] | undefined) =>
  (Array.isArray(value) ? value[0] : value) || null

// 指定正式方法或引用原对话，提交时再核验来源和项目。
export default async function AskExpertPage({
  params,
  searchParams,
}: {
  params: Promise<{ project: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const [{ project }, query] = await Promise.all([params, searchParams])
  if ('match' in query || 'expert' in query || 'knowbot' in query) notFound()
  const from = one(query.from)
  return <AskExpertScreen key={project + ':' + from} project={project} from={from} />
}
