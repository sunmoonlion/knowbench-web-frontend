'use client'

import { MessageSquareIcon, WrenchIcon } from 'lucide-react'
import { useFormatter, useTranslations } from 'next-intl'
import Link from 'next/link'
import { useState } from 'react'

import { Button, buttonVariants } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { ConnectComputerLink } from '@/components/workbench/connect-computer'
import { ConversationTitle } from '@/components/workbench/conversation-title'
import { WorkSidePanel } from '@/components/workbench/side-panel'
import { useWorkbench } from '@/lib/workbench/context'
import { CommissionFacts } from '@/components/workbench/commission-facts'
import { RequestFailure } from '@/components/common/request-failure'
import { projectOnline } from '@/lib/workbench/project-connection'
import { useMachines, useProjectDetail } from '@/lib/workbench/queries'
import { routes, commissionRoute } from '@/lib/workbench/routes'
import { cn } from '@/lib/utils'

import { useProjectActions } from '../api/projects'
import { ProjectDirectoryDialog } from './project-directory-dialog'
import { ProjectBoard } from './project-board'

export function ProjectScreen({
  project: id,
  children,
}: {
  project: string
  children?: React.ReactNode
}) {
  const t = useTranslations('projects.page')
  const format = useFormatter()
  const { locale } = useWorkbench()
  const detail = useProjectDetail(id)
  const machines = useMachines(5000, Boolean(detail.data?.project.environment_id))
  const [term, setTerm] = useState('')
  const [filters, setFilters] = useState({ title: '', kind: '' })
  const results = useProjectDetail(id, filters.title, filters.kind)
  const tc = useTranslations('commission')
  const act = useProjectActions()
  const [preparing, setPreparing] = useState(false)
  const [archiving, setArchiving] = useState(false)
  // 委托看列表还是看板（请专家方案设计第 4.8 节）
  const [view, setView] = useState<'list' | 'board'>('list')
  const tb = useTranslations('projects.board')

  if (
    detail.isError ||
    (results.error && [401, 403, 404].includes((results.error as { status?: number }).status ?? 0))
  ) {
    return (
      <div className="p-6">
        <RequestFailure
          error={detail.error ?? results.error}
          retry={() => void Promise.all([detail.refetch(), results.refetch()])}
        />
        <Link className="underline" href={routes.projects(locale)}>
          {tc('back')}
        </Link>
      </div>
    )
  }
  if (!detail.data) return <p className="text-muted-foreground p-6 text-sm">{t('loading')}</p>
  const { project, commissions } = detail.data
  const conversations = results.data?.conversations ?? []
  const occupying = commissions.find((c) => c.id === detail.data.active_commission_id)
  const unbound = !project.environment_id
  const offline = !unbound && !projectOnline(project, machines.data)
  const closed = project.archived
  const start = (mode: 'chat' | 'work') =>
    `${routes.home(locale)}?mode=${mode}&project=${encodeURIComponent(id)}`
  const heading = 'mb-2 text-sm font-medium'
  const when = (at: string | null) =>
    at ? format.dateTime(new Date(at), { dateStyle: 'medium', timeStyle: 'short' }) : ''

  return (
    <div className="flex h-full min-h-0">
      <div className="min-w-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-4xl space-y-8 px-6 py-10">
          <header className="space-y-3">
            <div className="flex items-center gap-3">
              <div className="min-w-0 [&_button]:text-2xl [&_button]:font-semibold">
                <ConversationTitle
                  title={project.title}
                  onRename={(title) => act.rename.mutate({ project: id, title })}
                />
              </div>
              <div className="flex-1" />
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  closed ? act.archive.mutate({ project: id, archived: false }) : setArchiving(true)
                }
              >
                {closed ? t('unarchive') : t('archive')}
              </Button>
            </div>
            {children}
            <p className="text-muted-foreground text-sm">{t('lead')}</p>
            {unbound ? (
              <div className="space-y-2">
                <p className="text-muted-foreground text-sm">{t('unbound')}</p>
                {!closed && (
                  <Button variant="outline" onClick={() => setPreparing(true)}>
                    {t('prepare')}
                  </Button>
                )}
              </div>
            ) : (
              <dl className="grid grid-cols-[4rem_1fr] gap-x-3 gap-y-1 text-sm">
                <dt className="text-muted-foreground">{t('machine')}</dt>
                <dd className="flex items-center gap-2">
                  <span
                    className={cn('size-2 rounded-full', offline ? 'bg-amber-500' : 'bg-green-600')}
                  />
                  {project.environment_name}
                  <span className="text-muted-foreground">
                    {offline ? t('offline') : t('online')}
                  </span>
                </dd>
                <dt className="text-muted-foreground">{t('workspace')}</dt>
                <dd className="font-mono text-[13px]">{project.workspace_root}</dd>
                <dt className="text-muted-foreground">{t('directory')}</dt>
                <dd className="font-mono text-[13px] break-all">
                  {project.directory} {project.directory_status === 'unverified' && t('unverified')}
                </dd>
              </dl>
            )}
            {closed ? <p className="text-sm text-amber-700">{t('archivedNote')}</p> : null}
            {act.rename.isError || act.archive.isError ? (
              <p role="alert" className="text-destructive text-sm">
                {t('problem')}
              </p>
            ) : null}
          </header>

          {closed ? null : (
            <section>
              <div className="flex flex-wrap gap-2">
                <Link href={start('chat')} className={cn(buttonVariants({ variant: 'outline' }))}>
                  {t('newChat')}
                </Link>
                {offline ? (
                  <>
                    <Button variant="outline" disabled>
                      {t('newWork')}
                    </Button>
                    <Button disabled>{t('askExpert')}</Button>
                  </>
                ) : (
                  <>
                    <Link href={start('work')} className={buttonVariants({ variant: 'outline' })}>
                      {t('newWork')}
                    </Link>
                    <Link href={routes.askExpert(locale, id)} className={buttonVariants()}>
                      {t('askExpert')}
                    </Link>
                  </>
                )}
              </div>
              {offline ? (
                <p className="text-muted-foreground mt-2 text-[13px]">
                  {t('offlineNote')} <ConnectComputerLink className="ml-2" />
                </p>
              ) : null}
            </section>
          )}

          {occupying ? (
            <Link
              href={commissionRoute(locale, occupying)}
              className="block rounded-lg border px-4 py-3 text-sm underline"
            >
              {tc('busy', { title: occupying.question || t('untitled') })}
            </Link>
          ) : null}
          {detail.data.conversations.length === 0 && commissions.length === 0 ? (
            <p className="text-muted-foreground rounded-xl border px-4 py-6 text-center text-sm">
              {t('empty')}
            </p>
          ) : (
            <>
              <section aria-label={t('conversations')}>
                <h2 className={heading}>{t('conversations')}</h2>
                <form
                  className="mb-2 flex flex-wrap gap-2 text-sm"
                  onSubmit={(event) => {
                    event.preventDefault()
                    setFilters({ ...filters, title: term.trim() })
                  }}
                >
                  <input
                    type="search"
                    aria-label={tc('search')}
                    placeholder={tc('search')}
                    value={term}
                    maxLength={200}
                    onChange={(e) => setTerm(e.target.value)}
                    className="min-w-0 flex-1 rounded-md border px-2 py-1.5"
                  />
                  <select
                    aria-label={tc('kind')}
                    value={filters.kind}
                    onChange={(e) => setFilters({ title: term.trim(), kind: e.target.value })}
                    className="bg-background rounded-md border px-2"
                  >
                    <option value="">{tc('all')}</option>
                    {(['chat', 'work', 'expert'] as const).map((kind) => (
                      <option key={kind} value={kind}>
                        {t(`kind.${kind}`)}
                      </option>
                    ))}
                  </select>
                  <Button type="submit" size="sm" variant="outline">
                    {tc('query')}
                  </Button>
                </form>
                {results.isError ? (
                  <RequestFailure error={results.error} retry={() => void results.refetch()} />
                ) : results.isPending ? (
                  <p>{t('loading')}</p>
                ) : conversations.length === 0 ? (
                  <p className="text-muted-foreground text-sm">{t('noConversations')}</p>
                ) : (
                  <ul className="divide-y rounded-xl border">
                    {conversations.map((each) => (
                      <li key={each.id}>
                        <Link
                          href={routes.projectConversation(locale, id, each.id)}
                          className="hover:bg-muted/60 flex items-center gap-3 px-4 py-2.5 text-sm"
                        >
                          {each.kind === 'chat' ? (
                            <MessageSquareIcon className="size-4 shrink-0" />
                          ) : (
                            <WrenchIcon className="size-4 shrink-0" />
                          )}
                          <span className="text-muted-foreground w-8 shrink-0 text-xs">
                            {t(`kind.${each.kind}`)}
                          </span>
                          <span className="min-w-0 flex-1 truncate">
                            {each.title ?? t('untitled')}
                          </span>
                          {each.active_task_id ? (
                            <span className="shrink-0 text-[13px] text-amber-600">
                              {t('taskRunning')}
                            </span>
                          ) : null}
                          <span className="text-muted-foreground w-36 shrink-0 text-right text-[13px]">
                            {when(each.last_active_at)}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section aria-label={t('handbacks')}>
                <div className="mb-2 flex items-center gap-2">
                  <h2 className="text-sm font-medium">{t('handbacks')}</h2>
                  <div className="flex-1" />
                  {(['list', 'board'] as const).map((each) => (
                    <Button
                      key={each}
                      size="sm"
                      variant={view === each ? 'secondary' : 'ghost'}
                      aria-pressed={view === each}
                      onClick={() => setView(each)}
                    >
                      {tb(each)}
                    </Button>
                  ))}
                </div>
                {view === 'board' ? (
                  <ProjectBoard project={id} />
                ) : commissions.length === 0 ? (
                  <p className="text-muted-foreground text-sm">{t('noHandbacks')}</p>
                ) : (
                  <ul className="divide-y rounded-xl border">
                    {commissions.map((item) => (
                      <li key={item.id}>
                        <Link
                          className="hover:bg-muted/60 block space-y-1 px-4 py-2.5 text-sm"
                          href={commissionRoute(locale, item)}
                        >
                          <span className="flex items-baseline gap-2">
                            <span className="min-w-0 flex-1 truncate">
                              {item.question || t('untitled')}
                            </span>
                            <span className="text-muted-foreground text-xs">{item.expert}</span>
                          </span>
                          <CommissionFacts item={item} />
                          <span className="text-muted-foreground text-xs">
                            {when(item.last_active_at)} · {item.id.slice(-6)}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}
        </div>
      </div>
      {/* 在项目页就能看这个项目的文件、开终端，不用先进某段对话（所有者 2026-10-18） */}
      {preparing && !closed && unbound && (
        <ProjectDirectoryDialog
          project={id}
          onOpenChange={setPreparing}
          onBound={() => setPreparing(false)}
        />
      )}
      {!closed && !unbound && (
        <WorkSidePanel
          files={[]}
          directory={project.directory}
          live={false}
          environment={project.environment_id}
          only={['files']}
        />
      )}

      <Dialog open={archiving} onOpenChange={setArchiving}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('archiveTitle')}</DialogTitle>
            <DialogDescription>{t('archiveBody')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setArchiving(false)}>
              {t('cancel')}
            </Button>
            <Button
              disabled={act.archive.isPending}
              onClick={() =>
                act.archive.mutate(
                  { project: id, archived: true },
                  { onSuccess: () => setArchiving(false) },
                )
              }
            >
              {t('archiveConfirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
