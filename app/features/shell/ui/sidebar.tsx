'use client'

import {
  BotIcon,
  BrainIcon,
  ChevronRightIcon,
  FolderIcon,
  GraduationCapIcon,
  MessageSquareIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  PlusIcon,
  SettingsIcon,
  Trash2Icon,
  WrenchIcon,
} from 'lucide-react'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'

import { ResizeHandle } from '@/components/common/resize-handle'
import { Button } from '@/components/ui/button'
import { AccountMenu } from '@/components/platform/account-menu'
import { LogoutButton } from '@/components/auth/logout-button'
import { useWorkbench } from '@/lib/workbench/context'
import { usePending } from '@/lib/workbench/queries'
import { useConversation } from '@/lib/workbench/conversation'
import type { Conversation } from '@/contracts/workbench-v2'
import { useSidebarProjects, useSidebarSessions } from '../api/activity'
import { usePreferences } from '@/lib/preferences'
import { clampWidth, PANE_LIMITS, usePaneWidths } from '@/lib/pane-widths'
import { PendingPages } from '@/components/workbench/pending-pages'
import type { WorkbenchError } from '@/lib/workbench/http'
import { useRemove } from '@/lib/workbench/remove'
import { MODES, routes, conversationRoute } from '@/lib/workbench/routes'
import { cn } from '@/lib/utils'

import { FOOT, footHref, modeOf, pendingPointers, startInProject } from '../model/nav'

const row = 'flex items-center gap-2 rounded-md px-2 py-1.5 text-[13px] leading-5'
const rowLink = 'hover:bg-foreground/5'
const rowActive = 'bg-foreground/[0.07] font-medium'
const heading = 'text-muted-foreground px-2 pb-1 text-xs font-medium'

// 还没做的页：显示出来，但不是链接
function Destination({
  href,
  active = false,
  className,
  children,
}: {
  href: string | null
  active?: boolean
  className?: string
  children: React.ReactNode
}) {
  const t = useTranslations('shell')
  if (href === null) {
    return (
      <span
        aria-disabled="true"
        title={t('notBuilt')}
        className={cn(row, 'text-muted-foreground cursor-default', className)}
      >
        {children}
      </span>
    )
  }
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cn(row, rowLink, active && rowActive, className)}
    >
      {children}
    </Link>
  )
}

function KindIcon({ kind, label }: { kind: Conversation['kind']; label: string }) {
  const className = 'size-3.5 shrink-0'
  if (kind === 'chat') return <MessageSquareIcon className={className} aria-label={label} />
  if (kind === 'expert') return <GraduationCapIcon className={className} aria-label={label} />
  return <WrenchIcon className={className} aria-label={label} />
}

// 行尾的「删除」：先一个小垃圾桶，点了换成「确定删除 / 取消」，不弹浏览器对话框
function RemoveControl({
  label,
  asking,
  onAsk,
  onCancel,
  onConfirm,
  busy = false,
}: {
  label: string
  asking: boolean
  onAsk: () => void
  onCancel: () => void
  onConfirm: () => void
  busy?: boolean
}) {
  const t = useTranslations('shell')
  if (!asking) {
    return (
      <button
        type="button"
        aria-label={label}
        onClick={onAsk}
        className="text-muted-foreground hover:text-foreground shrink-0 opacity-0 group-hover:opacity-100 focus:opacity-100"
      >
        <Trash2Icon className="size-3.5" />
      </button>
    )
  }
  return (
    <span className="flex shrink-0 items-center gap-1 text-xs" title={t('remove.note')}>
      <button
        type="button"
        disabled={busy}
        onClick={onConfirm}
        className="rounded bg-red-600 px-1.5 py-0.5 text-white disabled:opacity-50"
      >
        {t('remove.confirm')}
      </button>
      <button type="button" onClick={onCancel} className="rounded border px-1.5 py-0.5">
        {t('remove.cancel')}
      </button>
    </span>
  )
}

type ListState = {
  loading: boolean
  failed: boolean
  more: boolean
  load: () => unknown
}

function PageControl({ state, latest = false }: { state: ListState; latest?: boolean }) {
  const t = useTranslations('shell')
  if (state.loading) return <p className="text-muted-foreground px-2 text-xs">{t('loading')}</p>
  if (!state.failed && (!state.more || latest)) return null
  return (
    <div className="px-2 py-1 text-xs">
      {state.failed ? <p role="alert">{t('readFailed')}</p> : null}
      <button type="button" onClick={() => state.load()} className="underline underline-offset-2">
        {state.failed ? t('retry') : t('loadMore')}
      </button>
    </div>
  )
}

type ArchiveActions = {
  asking: string | null
  ask: (id: string | null) => void
  confirm: (id: string) => void
  busy: boolean
}

function ConversationList({
  project,
  actions,
}: {
  project: string | null
  actions: ArchiveActions
}) {
  const t = useTranslations('shell')
  const { locale } = useWorkbench()
  const pathname = usePathname()
  const sessions = useSidebarSessions(project)
  const format = new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
  return (
    <>
      <ul>
        {sessions.items.map((talk) => {
          const href = conversationRoute(locale, talk)
          const at = talk.last_active_at ?? talk.created_at
          const title = talk.title ?? t('untitled')
          return (
            <li key={talk.id} className="group flex items-center gap-1">
              <Destination href={href} active={pathname === href} className="min-w-0 flex-1">
                <KindIcon kind={talk.kind} label={t(`mode.${talk.kind}`)} />
                <span className="min-w-0">
                  <span className="block truncate" title={title}>
                    {title}
                  </span>
                  <span
                    className="text-muted-foreground block truncate text-[11px]"
                    title={talk.id}
                  >
                    <time dateTime={at}>{format.format(new Date(at))}</time> · {talk.id.slice(-6)}
                  </span>
                </span>
                {talk.wheel === 'runtime' ? (
                  <span
                    title={t('busy')}
                    className="ml-auto size-1.5 shrink-0 rounded-full bg-green-600"
                  />
                ) : null}
              </Destination>
              <RemoveControl
                label={t('conversation.remove', { title })}
                asking={actions.asking === talk.id}
                onAsk={() => actions.ask(talk.id)}
                onCancel={() => actions.ask(null)}
                onConfirm={() => actions.confirm(talk.id)}
                busy={actions.busy}
              />
            </li>
          )
        })}
      </ul>
      {!sessions.items.length && !sessions.loading && !sessions.failed ? (
        <p className="text-muted-foreground px-2 py-1 text-xs">{t('project.noTalks')}</p>
      ) : null}
      <PageControl state={sessions} />
    </>
  )
}

function Latest() {
  const t = useTranslations('shell')
  const { locale } = useWorkbench()
  const latest = useSidebarSessions()
  const here = latest.items[0]
  return (
    <section aria-label={t('resume')}>
      {here ? (
        <Destination href={conversationRoute(locale, here)} className="flex-col items-start gap-0">
          <span className="font-medium">{t('resume')}</span>
          <span className="text-muted-foreground max-w-full truncate text-xs">
            {here.title ?? t('untitled')}
          </span>
        </Destination>
      ) : null}
      <PageControl state={latest} latest />
    </section>
  )
}

function subscribeNarrow(listener: () => void) {
  const query = window.matchMedia('(max-width: 767px)')
  query.addEventListener('change', listener)
  return () => query.removeEventListener('change', listener)
}

export function Sidebar() {
  const t = useTranslations('shell')
  const tAuth = useTranslations('auth')
  const { csrfToken, locale, user } = useWorkbench()
  const pathname = usePathname()
  const narrow = useSyncExternalStore(
    subscribeNarrow,
    () => window.matchMedia('(max-width: 767px)').matches,
    () => false,
  )
  const [mobileOpenAt, setMobileOpenAt] = useState<string | null>(null)
  const search = useSearchParams().toString()

  const projects = useSidebarProjects()
  const pending = usePending()
  const currentId = pathname.match(/\/projects\/[^/]+\/c\/([^/]+)$/)?.[1] ?? ''
  const here = useConversation(currentId)
  const mode = modeOf(pathname, search, here.data?.id === currentId ? here.data : undefined)
  const waiting = pending.total
  const [toggled, setToggled] = useState<Record<string, boolean>>({})
  // 个人偏好（0021）：侧边栏宽度与默认展开到哪一级
  const { preferences } = usePreferences()
  // 拖过分割线就用拖出来的宽度，没拖过按偏好的窄、中、宽（所有者 2026-10-17）
  const panes = usePaneWidths()
  const tp = useTranslations('panes')
  const preferred = { narrow: 208, normal: 240, wide: 288 }[preferences.sidebar]
  const width = panes.widths.sidebar ?? preferred
  // SSR uses the stylesheet width. Apply saved or dragged widths after mounting.
  const applyWidth = useCallback(
    (node: HTMLElement | null) => {
      if (!node) return
      node.style.width = `${width}px`
      return () => {
        node.style.removeProperty('width')
      }
    },
    [width],
  )
  // 哪一行正在问「确定删除？」
  const [asking, setAsking] = useState<string | null>(null)
  const remove = useRemove()
  const router = useRouter()
  const currentLocation = useRef(pathname)
  useLayoutEffect(() => {
    currentLocation.current = pathname
  }, [pathname])
  const archive = (kind: 'project' | 'conversation', id: string) => {
    const confirmation = asking
    remove[kind].mutate(id, {
      onSuccess: () => {
        setAsking((current) => (current === confirmation ? null : current))
        if (currentLocation.current === pathname && pathname.split('/').includes(id)) {
          router.push(routes.home(locale))
        }
      },
    })
  }
  const actions: ArchiveActions = {
    asking,
    ask: setAsking,
    confirm: (id) => archive('conversation', id),
    busy: remove.conversation.isPending,
  }
  const archiveError =
    asking &&
    ((remove.project.variables === asking && remove.project.error) ||
      (remove.conversation.variables === asking && remove.conversation.error))
  const [showPending, setShowPending] = useState(false)
  const pointers = pendingPointers(pending.data ?? [], locale)
  const isOpen = (key: string, fallback: boolean) => toggled[key] ?? fallback
  const flip = (key: string, fallback: boolean) =>
    setToggled({ ...toggled, [key]: !isOpen(key, fallback) })
  const waitingIn = (projectId: string) => pending.projectCounts[projectId] ?? 0

  if (narrow ? mobileOpenAt !== pathname : panes.sidebarCollapsed) {
    return (
      <aside
        aria-label={t('brand')}
        data-state="collapsed"
        className="bg-muted/40 flex h-full w-10 shrink-0 flex-col items-center gap-1 border-r py-2"
      >
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={tp('expandSidebar')}
          title={tp('expandSidebar')}
          onClick={() => (narrow ? setMobileOpenAt(pathname) : panes.collapseSidebar(false))}
        >
          <PanelLeftOpenIcon />
        </Button>
        {user ? (
          <AccountMenu
            csrfToken={csrfToken}
            locale={locale}
            initial={user.name}
            signedIn={tAuth('signedInAs', { name: user.name })}
            compact
          />
        ) : null}
      </aside>
    )
  }
  return (
    <aside
      aria-label={t('brand')}
      data-state="open"
      onClickCapture={(event) => {
        if (narrow && event.target instanceof Element && event.target.closest('a'))
          setMobileOpenAt(null)
      }}
      ref={applyWidth}
      className="bg-muted/40 relative flex h-full w-60 max-w-[calc(100%_-_2.5rem)] min-w-0 shrink-0 flex-col gap-4 border-r p-3"
    >
      <ResizeHandle
        edge="right"
        width={width}
        min={PANE_LIMITS.sidebar.min}
        max={PANE_LIMITS.sidebar.max}
        label={tp('sidebar')}
        hint={tp('hint')}
        onResize={(next) =>
          panes.set(
            'sidebar',
            clampWidth(
              'sidebar',
              next,
              window.innerWidth,
              panes.widths.side ?? PANE_LIMITS.side.fallback,
            ),
          )
        }
        onReset={() => panes.set('sidebar', null)}
      />
      <div className="flex items-center justify-between gap-1">
        <Link href={routes.home(locale)} className="px-2 pt-1 text-sm font-semibold">
          {t('brand')}
        </Link>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={tp('collapseSidebar')}
          title={tp('collapseSidebar')}
          onClick={() => (narrow ? setMobileOpenAt(null) : panes.collapseSidebar(true))}
        >
          <PanelLeftCloseIcon />
        </Button>
      </div>

      {/* 三个标签就是新建入口：点哪个，中间出哪种对话框（0017）。不再有单独的「新建」钮 */}
      <nav
        aria-label={t('modes')}
        className="bg-muted grid grid-cols-3 gap-0.5 rounded-lg border p-0.5"
      >
        {MODES.map((each) => (
          <Link
            key={each}
            href={routes.home(locale, each)}
            aria-current={mode === each ? 'true' : undefined}
            className={cn(
              'rounded-md py-1 text-center text-[13px]',
              mode === each
                ? 'bg-background font-semibold shadow-xs'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {t(`mode.${each}`)}
          </Link>
        ))}
      </nav>

      <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-1">
        {archiveError ? (
          <p role="alert" className="text-destructive px-2 pb-1 text-xs">
            {t(
              (archiveError as WorkbenchError).code === 'project_busy'
                ? 'remove.busy'
                : 'remove.failed',
            )}
          </p>
        ) : null}
        <Latest />
        <section aria-label={t('projects')}>
          <div className="flex items-baseline justify-between">
            <h2 className={heading}>{t('projects')}</h2>
            <Link
              href={routes.projects(locale)}
              className="text-muted-foreground px-2 text-xs hover:underline"
            >
              {t('allProjects')}
            </Link>
          </div>
          <ul>
            {projects.items.map((project) => {
              const href = routes.project(locale, project.id)
              const fallback =
                preferences.expand === 'project' ||
                (preferences.expand === 'current' &&
                  (pathname === href || pathname.startsWith(href + '/')))
              const open = isOpen(project.id, fallback)
              const count = waitingIn(project.id)
              return (
                <li key={project.id}>
                  <div className="group flex items-center gap-1">
                    <button
                      type="button"
                      aria-expanded={open}
                      aria-label={t('project.toggle', { title: project.title })}
                      onClick={() => flip(project.id, fallback)}
                      className="hover:bg-foreground/5 shrink-0 rounded p-1"
                    >
                      <ChevronRightIcon className={cn('size-3.5', open && 'rotate-90')} />
                    </button>
                    <Destination
                      href={href}
                      active={pathname === href}
                      className="min-w-0 flex-1 gap-1 px-1"
                    >
                      <FolderIcon aria-hidden className="size-3.5 shrink-0" />
                      <span className="truncate" title={project.title}>
                        {project.title}
                      </span>
                      {count ? (
                        <span
                          className="text-muted-foreground ml-auto text-xs"
                          aria-label={t('foot.pending')}
                        >
                          {count}
                        </span>
                      ) : null}
                    </Destination>
                    <Link
                      href={startInProject(locale, mode, project.id)}
                      aria-label={t('project.add', {
                        title: project.title,
                        mode: t(`mode.${mode}`),
                      })}
                      className="text-muted-foreground hover:text-foreground shrink-0 rounded p-1"
                    >
                      <PlusIcon className="size-3.5" />
                    </Link>
                    <RemoveControl
                      label={t('project.remove', { title: project.title })}
                      asking={asking === project.id}
                      onAsk={() => setAsking(project.id)}
                      onCancel={() => setAsking(null)}
                      onConfirm={() => archive('project', project.id)}
                      busy={remove.project.isPending}
                    />
                  </div>
                  {open ? (
                    <div className="ml-3 border-l pl-1">
                      <ConversationList project={project.id} actions={actions} />
                      {!project.conversations ? (
                        <Link
                          href={startInProject(locale, 'work', project.id)}
                          className="px-2 text-xs underline"
                        >
                          {t('startWork')}
                        </Link>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ul>
          {!projects.items.length && !projects.failed && !projects.loading ? (
            <Link className={cn(row, rowLink)} href={routes.projects(locale) + '?new=1'}>
              {t('project.new')}
            </Link>
          ) : null}
          <PageControl state={projects} />
        </section>
        <section aria-label={t('chats')}>
          <h2 className={heading}>{t('chats')}</h2>
          <ConversationList project={null} actions={actions} />
        </section>
      </div>

      <nav aria-label={t('more')} className="shrink-0 border-t pt-3">
        {showPending && pointers.length > 0 ? (
          <ul
            aria-label={t('pending.title')}
            className="bg-background mx-1 mb-2 max-h-64 divide-y overflow-y-auto rounded-md border text-[13px]"
          >
            {pointers.map((item) => (
              <li key={item.id}>
                <Destination href={item.href} className="flex-col items-start gap-0.5 py-2">
                  <span className="flex w-full items-center gap-2">
                    <span className="truncate font-medium">{item.about}</span>
                    {item.minutesLeft !== null ? (
                      <span className="text-muted-foreground ml-auto text-xs">
                        {t('pending.minutes', { minutes: item.minutesLeft })}
                      </span>
                    ) : null}
                  </span>
                  <span className="text-muted-foreground truncate text-xs">
                    {[item.project, item.conversation, item.task, item.step]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </Destination>
              </li>
            ))}
          </ul>
        ) : null}
        {showPending ? <PendingPages query={pending} /> : null}
        {FOOT.map((entry) => {
          const href = footHref(entry, locale)
          if (entry.key === 'pending') {
            return (
              <button
                key={entry.key}
                type="button"
                aria-expanded={showPending}
                onClick={() => setShowPending(!showPending)}
                className={cn(row, rowLink, 'w-full text-left')}
              >
                <span>{t(`foot.${entry.key}`)}</span>
                {waiting > 0 ? (
                  <span className="bg-foreground text-background ml-auto rounded-full px-1.5 text-xs">
                    {waiting}
                  </span>
                ) : null}
              </button>
            )
          }
          return (
            <Destination
              key={entry.key}
              href={href}
              active={href === pathname && entry.key !== 'pending'}
            >
              {entry.key === 'settings' ? <SettingsIcon className="size-3.5 shrink-0" /> : null}
              {entry.key === 'agents' ? <BotIcon className="size-3.5 shrink-0" /> : null}
              {entry.key === 'methods' ? <WrenchIcon className="size-3.5 shrink-0" /> : null}
              {entry.key === 'memory' ? <BrainIcon className="size-3.5 shrink-0" /> : null}
              <span>{t(`foot.${entry.key}`)}</span>
              {entry.key === 'pending' && waiting > 0 ? (
                <span className="bg-foreground text-background ml-auto rounded-full px-1.5 text-xs">
                  {waiting}
                </span>
              ) : null}
            </Destination>
          )
        })}
        <div className="mt-2 space-y-1 px-2">
          {user ? (
            <p className="text-muted-foreground truncate text-xs" title={user.email ?? undefined}>
              {tAuth('signedInAs', { name: user.name })}
            </p>
          ) : null}
          <AccountMenu csrfToken={csrfToken} locale={locale} initial={user?.name} />
          <LogoutButton
            csrfToken={csrfToken}
            locale={locale}
            label={tAuth('logout')}
            errorLabel={tAuth('logoutFailed')}
          />
        </div>
      </nav>
    </aside>
  )
}
