'use client'

import {
  BookOpenIcon,
  FilesIcon,
  GitCompareIcon,
  ShieldCheckIcon,
  PanelRightCloseIcon,
  PanelRightOpenIcon,
} from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { ResizeHandle } from '@/components/common/resize-handle'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { clampWidth, PANE_LIMITS, usePaneWidths } from '@/lib/pane-widths'

import type { FileChanges } from '@/lib/workbench/timeline'
import { TaskPermissions, type useTaskPermissions } from './task-permissions'
import { ChangesPanel } from './changes-panel'
import { DossierPanel } from './dossier-panel'
import { FileTree, ServiceProblem } from './file-tree'
import { FileView } from './file-view'
import { useLinkHandle } from '@/lib/workbench/queries'

export type SideTab = 'dossier' | 'files' | 'changes' | 'permissions'

// 工作页与专家页同一个右边栏（0017 §五、0015 §3.2）：工作底稿 / 文件 / 改动，一次只开一个。
// 「改动」= 这段对话用补丁改的文件；本次打开页面后第一次出现改动时自动弹开一次，之后不抢焦点。
// 「文件」= 那台电脑上的文件树（0022，经代理服务流），当前项目默认展开，点文件看内容；没有电脑就说明。
// 不设「终端」：本机终端等于网页里嵌一个本机终端，用户自己开就行；远程终端也不做（所有者 2026-10-23，SDD 0040 作废、账 83 作废）。
// 「工作底稿」= 这段对话每请一次专家写的底稿，按次分开列（所有者 2026-10-14）；专家交回那一行能直接切过来。
// 项目内聊天只提供返回项目的入口。文件操作独立核对。
// 窗口窄于 1024 时窄轨照留，展开后浮在上层，不再整个藏起来。
export function WorkSidePanel({
  files,
  directory,
  live,
  environment = null,
  conversation = null,
  request = null,
  only = null,
  fileNotice,
  returnToChange = false,
  attemptTrigger,
  permissions,
}: {
  files: FileChanges[]
  directory: string | null
  live: boolean
  // 这段对话在哪台电脑上（环境 id）；专家页暂不传
  environment?: string | null
  // 这段对话的编号：「工作底稿」栏按它列各次委托
  conversation?: string | null
  // 页面要求切到某一栏（at 每次不同，同一栏也能再切一次）
  request?: { tab: SideTab; at: number; returnTo?: string } | null
  // 只摆这几栏（聊天、项目页：文件）；不给就按页面摆全
  only?: readonly SideTab[] | null
  fileNotice?: React.ReactNode
  returnToChange?: boolean
  attemptTrigger?: string
  permissions?: ReturnType<typeof useTaskPermissions>
}) {
  const t = useTranslations('work')
  const tn = useTranslations('nativeApproval')
  const label = permissions?.page
    ? tn('active', { count: permissions.page.count })
    : t('panel.permissions')
  const tr = useTranslations('results')
  const [tab, setTab] = useState<SideTab | null>(null)
  // 收起前开的是哪一栏：点收起栏顶上的展开钮就回到它（所有者 2026-10-18：原来那里只是个箭头图标，点了没反应）
  const [last, setLast] = useState<SideTab | null>(null)
  const [opened, setOpened] = useState<string | null>(null)
  const [paper, setPaper] = useState<string | null>(null)
  const [anchor, setAnchor] = useState<string | null>(null)
  function close(target?: string) {
    setLast(tab)
    setTab(null)
    setAnchor(null)
    const id = target ?? anchor ?? (tab === 'changes' ? attemptTrigger : undefined)
    if (id)
      window.requestAnimationFrame(() => {
        const element =
          document.getElementById(id) ??
          (attemptTrigger ? document.getElementById(attemptTrigger) : null)
        element?.scrollIntoView?.({ block: 'center' })
        element?.focus({ preventScroll: true })
      })
  }
  const [served, setServed] = useState<number | null>(null)
  // 渲染中推导：页面来了新的切栏要求就切过去，回到底稿清单
  if (request && request.at !== served) {
    setServed(request.at)
    setTab(request.tab)
    setAnchor(
      request.tab === 'files'
        ? (request.returnTo ?? null)
        : request.tab === 'changes' && returnToChange
          ? 'change-' + (files.at(-1)?.diffs.at(-1)?.origin?.eventId ?? '')
          : null,
    )
    if (request.tab === 'files') setOpened(null)
    if (request.tab === 'dossier') setPaper(null)
  }
  const count = files.reduce((total, file) => total + Math.max(1, file.diffs.length), 0)
  const [observed, setObserved] = useState({ conversation, live, count, opened: false })
  if (
    observed.conversation !== conversation ||
    observed.live !== live ||
    observed.count !== count
  ) {
    const same = observed.conversation === conversation
    const fresh = same && observed.live && live && count > observed.count && !observed.opened
    setObserved({ conversation, live, count, opened: fresh || (same && observed.opened) })
    if (fresh && tab === null && (!only || only.includes('changes'))) setTab('changes')
  }
  const tabs: { key: SideTab; icon: React.ReactNode }[] = [
    // 「工作底稿」按对话列：不知道是哪段对话（专家进度页）就不摆
    ...(conversation
      ? [{ key: 'dossier' as const, icon: <BookOpenIcon className="size-4" /> }]
      : []),
    { key: 'files' as const, icon: <FilesIcon className="size-4" /> },
    ...(permissions
      ? [{ key: 'permissions' as const, icon: <ShieldCheckIcon className="size-4" /> }]
      : []),
    { key: 'changes' as const, icon: <GitCompareIcon className="size-4" /> },
  ].filter((each) => only === null || only.includes(each.key))
  // 右栏宽度可拖（所有者 2026-10-17）；没拖过是 384px
  const panes = usePaneWidths()
  const tp = useTranslations('panes')
  const sideWidth = panes.widths.side ?? PANE_LIMITS.side.fallback
  if (tab === null) {
    return (
      <aside
        aria-label={tr('title')}
        data-state="collapsed"
        className="hidden w-10 shrink-0 flex-col items-center gap-1 border-l py-2 sm:flex"
      >
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={tp('expandSide')}
          title={tp('expandSide')}
          aria-expanded={false}
          onClick={() =>
            setTab(last && tabs.some((each) => each.key === last) ? last : tabs[0].key)
          }
        >
          <PanelRightOpenIcon />
        </Button>
        {tabs.map((each) => (
          <button
            key={each.key}
            type="button"
            aria-label={each.key === 'permissions' ? label : t(`panel.${each.key}`)}
            title={
              each.key === 'permissions'
                ? label
                : each.key === 'changes' && files.length
                  ? t('changes.files', { count: files.length })
                  : t(`panel.${each.key}`)
            }
            onClick={() => setTab(each.key)}
            className="hover:bg-muted text-muted-foreground hover:text-foreground relative rounded-md p-2"
          >
            {each.icon}
            {each.key === 'permissions' && permissions?.page && (
              <span className="bg-foreground text-background absolute -top-0.5 -right-0.5 rounded-full px-1 text-[10px] leading-4">
                {permissions.page.count}
              </span>
            )}
            {each.key === 'changes' && files.length ? (
              <span className="bg-foreground text-background absolute -top-0.5 -right-0.5 rounded-full px-1 text-[10px] leading-4">
                {files.length}
              </span>
            ) : null}
          </button>
        ))}
      </aside>
    )
  }
  return (
    <aside
      aria-label={tr('title')}
      data-state="open"
      style={{ width: sideWidth, maxWidth: '90vw' }}
      className="bg-background relative flex shrink-0 flex-col border-l max-lg:fixed max-lg:inset-y-0 max-lg:right-0 max-lg:z-40 max-lg:shadow-xl"
    >
      <ResizeHandle
        edge="left"
        width={sideWidth}
        min={PANE_LIMITS.side.min}
        max={PANE_LIMITS.side.max}
        label={tp('side')}
        hint={tp('hint')}
        onResize={(next) =>
          panes.set(
            'side',
            clampWidth(
              'side',
              next,
              window.innerWidth,
              panes.widths.sidebar ?? PANE_LIMITS.sidebar.fallback,
            ),
          )
        }
        onReset={() => panes.set('side', null)}
      />
      <header className="flex h-10 shrink-0 items-center gap-1 border-b px-2">
        {tabs.map((each) => (
          <button
            key={each.key}
            type="button"
            aria-pressed={tab === each.key}
            onClick={() => setTab(each.key)}
            className={cn(
              'flex items-center gap-1.5 rounded-md px-2 py-1 text-[13px]',
              tab === each.key
                ? 'bg-muted font-medium'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {each.icon}
            {each.key === 'permissions' ? label : t(`panel.${each.key}`)}
            {each.key === 'changes' && files.length ? (
              <span className="text-muted-foreground text-xs">{files.length}</span>
            ) : null}
          </button>
        ))}
        <span className="flex-1" />
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={tr('close')}
          aria-expanded
          onClick={() => {
            close()
          }}
        >
          <PanelRightCloseIcon />
        </Button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4 text-[13px]">
        {tab === 'permissions' && permissions ? (
          <TaskPermissions model={permissions} />
        ) : tab === 'changes' ? (
          <ChangesPanel
            files={files}
            directory={directory}
            onReturn={returnToChange ? close : undefined}
            onSelect={
              attemptTrigger
                ? (_, attempt) => setAnchor(attempt ? 'expert-attempt-' + attempt : attemptTrigger)
                : returnToChange
                  ? setAnchor
                  : undefined
            }
          />
        ) : tab === 'dossier' ? (
          paper && environment ? (
            <OpenedFile environment={environment} path={paper} onBack={() => setPaper(null)} />
          ) : (
            <DossierPanel
              conversation={conversation}
              directory={environment ? directory : null}
              onOpen={setPaper}
            />
          )
        ) : fileNotice ? (
          fileNotice
        ) : opened && environment ? (
          <OpenedFile environment={environment} path={opened} onBack={() => setOpened(null)} />
        ) : (
          <section aria-label={t('panel.files')}>
            <FileTree
              environment={environment}
              directory={directory}
              selected={opened}
              onSelect={setOpened}
            />
          </section>
        )}
      </div>
    </aside>
  )
}

// 看文件要先有那台电脑的连接（探口 + 票）；树已经连过，这里从缓存里拿同一份
function OpenedFile({
  environment,
  path,
  onBack,
}: {
  environment: string
  path: string
  onBack: () => void
}) {
  const link = useLinkHandle(environment)
  if (!link.data) return link.error ? <ServiceProblem error={link.error} /> : null
  return <FileView agent={link.data} path={path} onBack={onBack} />
}
