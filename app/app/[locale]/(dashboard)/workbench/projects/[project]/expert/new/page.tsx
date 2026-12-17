import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'

import { AskExpertScreen } from '@/features/expert'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('askExpert')
  return { title: t('title'), robots: { index: false, follow: false } }
}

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
  const from = query.from
  if (
    Array.isArray(from) ||
    from === '' ||
    Array.isArray(query.formalMatch) ||
    query.formalMatch === ''
  )
    notFound()
  return (
    <AskExpertScreen
      key={JSON.stringify([project, from, query.formalMatch, query.formal_method])}
      project={project}
      from={from ?? null}
    />
  )
}
