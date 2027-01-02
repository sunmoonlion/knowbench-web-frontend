'use client'

import { MaterialReturn } from '@/components/workbench/material-return'
import { FirstResources } from '@/components/workbench/message-resources'
import { useTurnModel } from '@/components/workbench/turn-model'
import { ReportRuntimeIssue } from '@/components/workbench/report-runtime-issue'
import { useHomeDraft } from '@/lib/workbench/drafts'
import { useRecoverTurns, forgetTurn, matchesDraft } from '@/lib/workbench/turn-requests'

import { ArrowUpIcon, FolderIcon } from 'lucide-react'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useRef, useState, useSyncExternalStore } from 'react'

import { OpenReport } from '@/components/workbench/report-runtime-issue'
import { RequestFailure } from '@/components/common/request-failure'
import { PendingPages } from '@/components/workbench/pending-pages'
import { NewProjectDialog } from '@/components/workbench/new-project-dialog'
import { ProjectPicker } from '@/components/workbench/project-picker'
import { ConnectComputerLink } from '@/components/workbench/connect-computer'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useWorkbench } from '@/lib/workbench/context'
import { WorkbenchError } from '@/lib/workbench/http'
import {
  useConversations,
  useMachines,
  usePending,
  useProjects,
  useSandboxes,
} from '@/lib/workbench/queries'
import {
  conversationRoute,
  pendingRoute,
  isBuilt,
  MODES,
  routes,
  type Mode,
} from '@/lib/workbench/routes'
import { cn } from '@/lib/utils'
import { settingsFrom } from '@/lib/workbench/settings-return'

import { FormalExpertStart } from '@/components/workbench/formal-expert-start'

import { ReadingDraft } from './reading-draft'
import { useOpenTaskFromRef } from '../api/open-task'
import { useStart } from '../api/start'
import { blockerOf, projectIsRequired } from '../model/start'

function onHashChange(listener: () => void) {
  window.addEventListener('hashchange', listener)
  return () => window.removeEventListener('hashchange', listener)
}

export function HomeScreen(): React.JSX.Element {
  const query = useSearchParams()
  if (query.has('verification')) {
    const keys = query.getAll('verification')
    const valid =
      keys.length === 1 &&
      query.getAll('from').length === 1 &&
      query.get('from') === 'knowbase' &&
      [...query.keys()].every((k) => k === 'from' || k === 'verification')
    return <ReturnToTask reference={valid ? keys[0] : null} verification />
  }
  if (query.has('material_use')) return <MaterialReturn />
  const refs = query.getAll('ref')
  const reports = query.getAll('report')
  const readings = query.getAll('reading')
  if (readings.length) {
    const valid =
      readings.length === 1 &&
      query.getAll('from').length === 1 &&
      query.get('from') === 'knowbase' &&
      [...query.keys()].every((k) => k === 'from' || k === 'reading')
    return <ReadingDraft reference={valid ? readings[0] : null} />
  }
  if (reports.length)
    return <OpenReport id={reports.length === 1 && !refs.length ? reports[0] : ''} />
  if (refs.length) return <ReturnToTask reference={refs.length === 1 ? refs[0] : null} />
  return <HomeComposer />
}

function ReturnToTask({
  reference,
  verification = false,
}: {
  reference: string | null
  verification?: boolean
}): React.JSX.Element {
  const { locale } = useWorkbench()
  const t = useTranslations('commission')
  const { invalid, error, retry } = useOpenTaskFromRef(reference, verification)
  return (
    <section className="space-y-2 p-4">
      {invalid || error ? (
        <RequestFailure
          error={invalid ? { status: 404 } : error}
          retry={invalid ? undefined : () => void retry()}
        />
      ) : (
        <p role="status">{t('loading')}</p>
      )}
      <Link className="underline" href={routes.projects(locale)}>
        {t('back')}
      </Link>
    </section>
  )
}

function HomeComposer() {
  const t = useTranslations('home')
  const intakeText = useTranslations('formalIntake')
  const connect = useTranslations('computerConnection')
  const router = useRouter()
  const { locale, user } = useWorkbench()
  const query = useSearchParams()
  const asked = query.get('mode')
  const mode: Mode = asked === 'work' || asked === 'expert' ? asked : 'chat'
  // 从项目页点「新聊天」「新工作」进来：项目已经选好
  const given = query.get('project')

  const projects = useProjects()
  const machines = useMachines(5000)
  const sandboxes = useSandboxes()
  const pending = usePending()
  const conversations = useConversations()
  const start = useStart()
  const recovered = useRecoverTurns()

  const fragment = useSyncExternalStore(
    onHashChange,
    () => window.location.hash,
    () => '',
  )
  const reference = mode === 'expert' ? query.get('formal_method') : null
  const incoming = reference ? (new URLSearchParams(fragment.slice(1)).get('question') ?? '') : ''
  const { text, projectId, setText, setProjectId, clearDraft, resources, setResources } =
    useHomeDraft(user?.actorId, mode, given, reference, incoming)
  const resumeParams = new URLSearchParams({ mode })
  if (projectId) resumeParams.set('project', projectId)
  if (reference) resumeParams.set('formal_method', reference)
  const modelSettings = settingsFrom(locale, routes.home(locale) + '?' + resumeParams.toString())
  const [creating, setCreating] = useState(false)
  const [picking, setPicking] = useState(false)
  const formalButton = useRef<HTMLButtonElement>(null)
  const project = projects.isError
    ? undefined
    : projects.data?.find((each) => each.id === projectId && !each.archived)
  const blocker =
    projectId && !project
      ? projects.isPending
        ? 'empty'
        : 'missingProject'
      : blockerOf({
          mode,
          text,
          project,
          sandboxes: sandboxes.data?.length,
          machines: machines.data,
        })
  const model = useTurnModel(
    mode === 'expert' ||
      !sandboxes.data?.length ||
      (mode === 'work' && !projectId) ||
      (projectId && !project)
      ? null
      : { kind: mode, project: projectId },
    start.isPending,
  )
  const held = start.isError && (start.error as WorkbenchError).code === 'project_held_by_expert'
  const expertConversation = (conversations.data ?? []).find(
    (each) => each.project_id === projectId && each.active_task_id !== null,
  )

  async function send() {
    if (blocker !== null || start.isPending) return
    if (mode === 'expert') {
      if (projectId) formalButton.current?.click()
      return
    }
    if (!model.choice) return
    try {
      const made = await start.mutateAsync({
        kind: mode,
        project: projectId,
        text: text.trim(),
        modelChoice: model.choice,
        resources,
      })
      model.clear()
      clearDraft()
      router.push(conversationRoute(locale, made))
    } catch {
      model.refresh()
      // 原因显示在输入框下面
    }
  }

  // 「还没写字」不用说出来：发送钮是灰的就够了
  const said = blocker && blocker !== 'empty' ? blocker : null
  const welcome = asked === null && !given && machines.isSuccess && machines.data.length === 0

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-6 pt-[12vh] pb-16">
        {/* 通用首页欢迎卡；明确选择聊天或从项目进入聊天时不提示接电脑。 */}
        {welcome ? (
          <section className="space-y-3 rounded-xl border p-5" aria-label={connect('welcome')}>
            <p>{connect('welcome')}</p>
            <Link href={routes.settings(locale)} className="mr-3 underline underline-offset-3">
              {t('toSettings')}
            </Link>
            <ConnectComputerLink />
          </section>
        ) : null}
        <ReportRuntimeIssue />
        {recovered.isError ? (
          <RequestFailure error={recovered.error} retry={() => void recovered.refetch()} />
        ) : null}
        {recovered.data?.map(({ key, row }) => (
          <div
            key={row.request_id}
            className="bg-muted flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 text-sm"
          >
            <span>{t('recovery.' + row.status, { id: row.request_id.slice(-8) })}</span>
            <ReportRuntimeIssue request={row.request_id} />
            {row.status !== 'unconfirmed' ? (
              <Button
                variant="outline"
                onClick={async () => {
                  if (
                    mode !== 'expert' &&
                    (await matchesDraft(
                      user?.actorId,
                      { kind: mode, project: projectId, text: text.trim() },
                      key,
                    ))
                  )
                    clearDraft()
                  forgetTurn(key, row.request_id)
                  router.push(
                    conversationRoute(locale, {
                      id: row.session_id,
                      kind: row.kind,
                      project_id: row.project_id,
                    }),
                  )
                }}
              >
                {t('recovery.open')}
              </Button>
            ) : (
              <Button variant="outline" onClick={() => void recovered.refetch()}>
                {t('recovery.check')}
              </Button>
            )}
          </div>
        ))}
        <h1 className="text-center text-2xl font-semibold tracking-tight">{t('title')}</h1>

        <section aria-label={t('title')}>
          <nav aria-label={t('modes')} className="mb-3 flex justify-center gap-2">
            {MODES.map((each) => (
              <Link
                key={each}
                href={routes.home(locale, each)}
                aria-current={mode === each ? 'true' : undefined}
                className={cn(
                  'rounded-full border px-4 py-1 text-sm',
                  mode === each
                    ? 'bg-foreground text-background border-foreground font-medium'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {t(`mode.${each}.name`)}
              </Link>
            ))}
          </nav>
          <p className="text-muted-foreground mb-3 text-center text-[13px]">
            {t(`mode.${mode}.what`)}
          </p>

          {given && project ? (
            <h2 className="mb-3 truncate text-lg font-medium">{project.title}</h2>
          ) : (
            projectIsRequired(mode) && (
              <div className="mb-3">
                {projects.isSuccess && !projects.data.length ? (
                  <Button variant="outline" onClick={() => setCreating(true)}>
                    <FolderIcon />
                    {t('project.create')}
                  </Button>
                ) : (
                  <Button variant="outline" className="max-w-full" onClick={() => setPicking(true)}>
                    <FolderIcon />
                    <span className="truncate">
                      {project ? project.title : t('project.choose')}
                    </span>
                  </Button>
                )}
              </div>
            )
          )}
          <div className="bg-background focus-within:border-ring rounded-2xl border p-2 shadow-xs">
            <Textarea
              id="home-question"
              value={text}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  void send()
                }
              }}
              rows={3}
              aria-label={t(`mode.${mode}.placeholder`)}
              placeholder={t(`mode.${mode}.placeholder`)}
              className="max-h-64 min-h-20 resize-none border-0 bg-transparent px-2 text-[15px] shadow-none focus-visible:ring-0 dark:bg-transparent"
            />
            {model.view}
            {mode !== 'expert' && (
              <FirstResources disabled={start.isPending} value={resources} change={setResources} />
            )}
            <div className="flex flex-wrap items-center gap-2 px-1 pt-1">
              <div className="flex-1" />
              {mode === 'expert' && projectId ? (
                <FormalExpertStart
                  key={projectId}
                  project={projectId}
                  question={text}
                  blocked={blocker !== null}
                  startButtonRef={formalButton}
                  onStarted={(task) => {
                    clearDraft()
                    const params = new URLSearchParams({ formalMatch: task })
                    const reference = query.get('formal_method')
                    if (reference !== null) params.set('formal_method', reference)
                    router.push(routes.askExpert(locale, projectId) + '?' + params)
                  }}
                />
              ) : (
                <Button
                  size={mode === 'expert' ? 'default' : 'icon'}
                  onClick={() => void send()}
                  disabled={
                    blocker !== null || start.isPending || (mode !== 'expert' && !model.choice)
                  }
                  aria-label={
                    mode === 'expert' ? intakeText('unifiedTitle') : t(`mode.${mode}.send`)
                  }
                >
                  {mode === 'expert' ? intakeText('unifiedTitle') : <ArrowUpIcon />}
                </Button>
              )}
            </div>
          </div>
          {said && !(welcome && said === 'noSandbox') ? (
            <p className="text-muted-foreground mt-2 text-center text-[13px]">
              {t(`blocker.${said}`)}
              {said === 'needDirectory' && project && (
                <Link className="ml-2 underline" href={routes.project(locale, project.id)}>
                  {t('project.prepare')}
                </Link>
              )}
              {said === 'missingProject' && (
                <Link className="ml-2 underline" href={routes.projects(locale)}>
                  {t('project.return')}
                </Link>
              )}
              {said === 'machineOffline' ? <ConnectComputerLink className="ml-2" /> : null}
              {said === 'noSandbox' && isBuilt('settings') ? (
                <>
                  {' '}
                  <Link href={modelSettings} className="underline underline-offset-3">
                    {t('toSettings')}
                  </Link>
                </>
              ) : null}
            </p>
          ) : null}
          {start.isError ? (
            <p role="alert" className="text-destructive mt-2 text-center text-[13px]">
              {t.has(`problem.${(start.error as WorkbenchError).code}`)
                ? t(`problem.${(start.error as WorkbenchError).code}`)
                : t('problem.other')}
              {held && projectId ? (
                <>
                  {' '}
                  <Link
                    href={
                      expertConversation
                        ? conversationRoute(locale, expertConversation)
                        : routes.project(locale, projectId)
                    }
                    className="underline underline-offset-3"
                  >
                    {t('problem.openExpert')}
                  </Link>
                </>
              ) : null}
            </p>
          ) : null}
        </section>

        {pending.data && pending.data.length > 0 ? (
          <section aria-label={t('pending.title')}>
            <h2 className="mb-2 text-sm font-medium">
              {t('pending.title')}
              <span className="bg-foreground text-background ml-2 rounded-full px-1.5 text-xs">
                {pending.total}
              </span>
            </h2>
            <ul className="divide-y rounded-xl border border-amber-300 bg-amber-50/60 dark:border-amber-900 dark:bg-amber-950/30">
              {pending.data.map((each) => {
                const inner = (
                  <>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">
                        {each.where.about ?? each.kind}
                      </span>
                      <span className="text-muted-foreground block truncate text-[13px]">
                        {[
                          each.where.project?.title,
                          each.where.conversation?.title,
                          each.where.task?.question,
                          each.where.step?.title ?? each.where.origin?.step_id,
                          each.why,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </span>
                    <span className="shrink-0 text-[13px] font-medium">{t('pending.open')}</span>
                  </>
                )
                // 答题只在事发处：点行回到那段对话，审查面就在它发生的位置
                const href = pendingRoute(locale, each.interaction_id, each.where)
                return (
                  <li key={each.interaction_id}>
                    {href ? (
                      <Link
                        href={href}
                        className="flex items-center gap-3 px-4 py-2.5 hover:bg-amber-100/60"
                      >
                        {inner}
                      </Link>
                    ) : (
                      <div className="flex items-center gap-3 px-4 py-2.5">{inner}</div>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>
        ) : null}
        <PendingPages query={pending} />
      </div>

      <NewProjectDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={(id) => {
          setProjectId(id)
          setCreating(false)
        }}
      />
      <ProjectPicker
        onCreate={() => {
          setPicking(false)
          setCreating(true)
        }}
        open={picking}
        onOpenChange={setPicking}
        title={t('project.pickTitle')}
        description={t(`project.pick.${mode}`)}
        onPick={(picked) => {
          setProjectId(picked)
          setPicking(false)
        }}
      />
    </div>
  )
}
