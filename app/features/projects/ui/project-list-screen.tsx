'use client'

import { FolderIcon, PlusIcon } from 'lucide-react'
import { useFormatter, useTranslations } from 'next-intl'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { useWorkbench } from '@/lib/workbench/context'
import { useAllProjects, useWorkspaces } from '@/lib/workbench/queries'
import { routes } from '@/lib/workbench/routes'

import { byWorkspace } from '../model/projects'
import { NewProjectDialog } from '@/components/workbench/new-project-dialog'

// 项目列表：按工作区分组。归档的默认不显示。
export function ProjectListScreen() {
  const t = useTranslations('projects.list')
  const format = useFormatter()
  const router = useRouter()
  const { locale } = useWorkbench()
  const params = useSearchParams()
  // 侧边栏工作区行的「全部」带 ?workspace=<电脑id\n目录>，「+」再带 new=1（0016，所有者 2026-10-12 定）
  const only = params.get('workspace')
  const [environmentId, workspaceRoot] = only ? only.split('\n') : [null, null]
  const preset =
    environmentId && workspaceRoot
      ? { environment_id: environmentId, workspace_root: workspaceRoot }
      : null
  const [archived, setArchived] = useState(false)
  const [creating, setCreating] = useState(false)
  const fromLink = params.get('new') === '1'
  function openChange(open: boolean) {
    setCreating(open)
    if (!open && fromLink) {
      const remaining = new URLSearchParams(params.toString())
      remaining.delete('new')
      const query = remaining.toString()
      router.replace(routes.projects(locale) + (query ? '?' + query : ''))
    }
  }
  const workspaces = useWorkspaces()
  const projects = useAllProjects(archived)
  const groups = byWorkspace(workspaces.data ?? [], projects.data ?? []).filter(
    (group) =>
      !preset ||
      (group.workspace.environment_id === preset.environment_id &&
        group.workspace.root === preset.workspace_root),
  )
  const ready = projects.data !== undefined
  const unbound = preset ? [] : (projects.data ?? []).filter((p) => p.environment_id === null)

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-4xl space-y-6 px-6 py-10">
        <header className="flex items-start gap-4">
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-semibold tracking-tight">{t('title')}</h1>
            <p className="text-muted-foreground mt-1 text-sm">{t('lead')}</p>
          </div>
          <Button onClick={() => setCreating(true)}>
            <PlusIcon />
            {t('new')}
          </Button>
        </header>

        {projects.isError || (workspaces.isError && !ready) ? (
          <div role="alert">
            {t('loadFailed')}{' '}
            <Button
              variant="outline"
              onClick={() => {
                if (workspaces.isError) void workspaces.refetch()
                if (projects.isError) void projects.refetch()
              }}
            >
              {t('retryList')}
            </Button>
          </div>
        ) : !ready ? (
          <p className="text-muted-foreground text-sm">{t('loading')}</p>
        ) : (
          <>
            {workspaces.isError && (
              <button
                type="button"
                className="text-sm underline"
                onClick={() => void workspaces.refetch()}
              >
                {t('retryList')}
              </button>
            )}
            {groups.length === 0 && unbound.length === 0 && (
              <p className="text-muted-foreground text-sm">{t('empty')}</p>
            )}
            {unbound.length > 0 && (
              <section aria-label={t('unbound')}>
                <h2 className="mb-2 text-sm font-medium">{t('unbound')}</h2>
                <ul className="divide-y rounded-xl border">
                  {unbound.map((p) => (
                    <li key={p.id}>
                      <Link
                        className="hover:bg-muted/60 flex items-center gap-3 px-4 py-3 text-sm"
                        href={routes.project(locale, p.id)}
                      >
                        <FolderIcon className="size-4 shrink-0" />
                        <span className="min-w-0 flex-1 truncate">
                          {p.title} {p.archived && t('archived')}
                        </span>
                        <span className="text-muted-foreground text-xs">
                          {t('conversations', { n: p.conversations })} · {p.id.slice(0, 8)}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {preset ? (
              <p className="text-muted-foreground text-[13px]">
                {t('onlyWorkspace', { root: preset.workspace_root })}{' '}
                <Link href={routes.projects(locale)} className="underline underline-offset-3">
                  {t('seeAll')}
                </Link>
              </p>
            ) : null}
            <label className="flex items-center gap-2 text-[13px]">
              <input
                type="checkbox"
                checked={archived}
                onChange={(event) => setArchived(event.target.checked)}
              />
              {t('showArchived')}
            </label>
            {groups.map((group) => (
              <section
                key={`${group.workspace.environment_id}\n${group.workspace.root}`}
                aria-label={`${group.workspace.environment_name} ${group.workspace.root}`}
              >
                <h2 className="mb-2 flex items-baseline gap-2 text-sm font-medium">
                  {group.workspace.environment_name}
                  <span className="text-muted-foreground font-mono text-xs font-normal">
                    {group.workspace.root}
                  </span>
                  {group.workspace.online ? null : (
                    <span className="text-xs font-normal text-amber-600">{t('offline')}</span>
                  )}
                </h2>
                {group.projects.length === 0 ? (
                  <p className="text-muted-foreground rounded-xl border px-4 py-3 text-sm">
                    {t('none')}
                  </p>
                ) : (
                  <ul className="divide-y rounded-xl border">
                    {group.projects.map((project) => (
                      <li key={project.id}>
                        <Link
                          href={routes.project(locale, project.id)}
                          className="hover:bg-muted/60 flex items-center gap-3 px-4 py-2.5 text-sm"
                        >
                          <FolderIcon className="size-4 shrink-0" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium">
                              {project.title}
                              {project.archived ? (
                                <span className="text-muted-foreground ml-2 text-xs font-normal">
                                  {t('archived')}
                                </span>
                              ) : null}
                            </span>
                            <span className="text-muted-foreground block truncate font-mono text-xs">
                              {project.directory}
                            </span>
                          </span>
                          <span className="text-muted-foreground shrink-0 text-[13px]">
                            {t('conversations', { n: project.conversations })}
                          </span>
                          <span className="text-muted-foreground w-28 shrink-0 text-right text-[13px]">
                            {project.last_active_at
                              ? format.dateTime(new Date(project.last_active_at), {
                                  dateStyle: 'medium',
                                })
                              : t('never')}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </>
        )}
      </div>

      <NewProjectDialog
        key={only ?? ''}
        open={creating || fromLink}
        onOpenChange={openChange}
        onCreated={(project) => router.push(routes.project(locale, project))}
      />
    </div>
  )
}
