import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'

import { ProjectDuty } from '@/features/expert'
import { ProjectScreen } from '@/features/projects'

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('projects.list')
  return { title: t('title'), robots: { index: false, follow: false } }
}

export default async function ProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ project: string }>
  searchParams: Promise<{ duty?: string | string[] }>
}) {
  const [{ project }, { duty }] = await Promise.all([params, searchParams])
  return (
    <ProjectScreen project={project}>
      {duty !== undefined && (
        <ProjectDuty project={project} id={typeof duty === 'string' ? duty : ''} />
      )}
    </ProjectScreen>
  )
}
