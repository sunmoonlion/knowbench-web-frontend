'use client'

import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { ConnectComputerLink } from '@/components/workbench/connect-computer'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { linkOnline } from '@/lib/workbench/project-connection'
import {
  canMakeProjects,
  isRemote,
  directoryOperation,
  checkLocalDirectory,
  pendingDirectorySchema,
  type PendingDirectory,
  localProblemCode,
} from '@/lib/workbench/local-agent'
import { useWorkbench } from '@/lib/workbench/context'
import { useLinkHandle, useMachines } from '@/lib/workbench/queries'
import { cn } from '@/lib/utils'

import { useProjectActions } from '../api/projects'
import { fullDirectory, onlyMachine, pathProblem, repoFolder, rootsOf } from '../model/projects'

const label = 'text-muted-foreground mb-1.5 block text-xs font-medium'
const choice = 'hover:bg-muted/60 w-full rounded-lg border px-3 py-2 text-left text-sm'

type Mode = 'existing' | 'folder' | 'clone'
type Busy = 'checkingReceipt' | 'making' | 'cloning' | 'registering' | null

// This screen only works on an existing project. Rechecking a folder never
// invokes a file-creating operation, even when a prior reply was lost.
export function ProjectDirectoryDialog({
  project,
  onOpenChange,
  onBound,
}: {
  project: string
  onOpenChange: (open: boolean) => void
  onBound: (id: string) => void
}) {
  const t = useTranslations('projects.create')
  const { user, csrfToken } = useWorkbench()
  const storageKey = `workbench:draft:${user?.actorId ?? ''}:directory:${project}`
  const [pending, setPending] = useState<PendingDirectory | null>(() => {
    if (!user?.actorId) return null
    try {
      const value = pendingDirectorySchema.parse(
        JSON.parse(sessionStorage.getItem(storageKey) ?? 'null'),
      )
      return value.operation.project_id === project &&
        fullDirectory(value.root, value.relative) === value.operation.path
        ? value
        : null
    } catch {
      return null
    }
  })
  function rememberOrder(order: PendingDirectory | null) {
    if (!user?.actorId) return
    try {
      if (order) sessionStorage.setItem(storageKey, JSON.stringify(order))
      else sessionStorage.removeItem(storageKey)
    } catch {
      /* The open dialog still remembers the operation. */
    }
  }
  const machines = useMachines()
  const { bind } = useProjectActions()
  const all = machines.data ?? []
  const [picked, setPicked] = useState<string | null>(null)
  const [root, setRoot] = useState<string | null>(null)
  const [mode, setMode] = useState<Mode>('existing')
  const [url, setUrl] = useState('')
  const [path, setPath] = useState('')
  // 仓库要登录时才出现；令牌只在这里的内存里，发往本机代理，关掉对话框就清
  const [asking, setAsking] = useState(false)
  const [username, setUsername] = useState('')
  const [token, setToken] = useState('')
  const [remember, setRemember] = useState(false)
  const [busy, setBusy] = useState<Busy>(null)
  const [recovered, setRecovered] = useState<PendingDirectory['operation'] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const stop = useRef<AbortController | null>(null)

  const machine = pending?.environment ?? picked ?? onlyMachine(all)
  const selected = all.find((each) => each.id === machine)
  const device = selected?.device_id
  const roots = rootsOf(all, machine)
  const workspace = pending
    ? roots.includes(pending.root)
      ? pending.root
      : null
    : root && roots.includes(root)
      ? root
      : roots.length === 1
        ? roots[0]
        : null
  // 这台是装有本地 link 的电脑就直连回环口；是远程登录 link 的电脑就经工作台转发（账 165）
  const connected =
    machines.isSuccess &&
    linkOnline(selected) &&
    (!pending || (device === pending.operation.device_id && !!workspace))
  const needsLink = !!pending || mode !== 'existing'
  const local = useLinkHandle(connected && workspace && needsLink ? machine : null)
  const agent = local.data && canMakeProjects(local.data) ? local.data : null
  const remote = !!local.data && isRemote(local.data)
  const relative = pending?.relative ?? (mode === 'clone' && !path.trim() ? repoFolder(url) : path)
  const wrong = pathProblem(relative)
  const inScope =
    connected &&
    !!machine &&
    !!workspace &&
    (!needsLink || !!agent) &&
    wrong === null &&
    busy === null
  const ready =
    inScope &&
    (!!pending || mode !== 'clone' || (!!url.trim() && !!relative.trim() && (!asking || !!token)))

  useEffect(() => () => stop.current?.abort(), [])
  function close(next: boolean) {
    if (!next) {
      stop.current?.abort()
      setToken('')
      setAsking(false)
      setProblem(null)
    }
    onOpenChange(next)
  }

  async function submit(discover = false) {
    if (
      (discover ? !inScope : !ready) ||
      (!agent && mode !== 'existing') ||
      !workspace ||
      !machine ||
      stop.current
    )
      return
    const directory = fullDirectory(workspace, relative)
    const controller = new AbortController()
    stop.current = controller
    setProblem(null)
    setRecovered(null)
    let order: PendingDirectory | null = pending
    let dispatched = !!pending
    let prepared = false
    try {
      if (pending || mode !== 'existing') {
        if (!agent || !device) return
        if (!order) {
          if (mode === 'existing') return
          order = {
            environment: machine,
            root: workspace,
            relative,
            operation: {
              project_id: project,
              request_id: crypto.randomUUID(),
              device_id: device,
              path: directory,
              operation: mode,
            },
          }
        }
        setBusy(pending || discover ? 'checkingReceipt' : mode === 'clone' ? 'cloning' : 'making')
        if (!isRemote(agent)) await checkLocalDirectory(order, csrfToken, controller.signal)
        if (controller.signal.aborted) return
        if (!discover) {
          rememberOrder(order)
          dispatched = true
        }
        const result = await directoryOperation(
          agent,
          order,
          controller.signal,
          discover
            ? 'discover'
            : pending
              ? 'receipt'
              : mode === 'folder'
                ? 'folder'
                : {
                    url: url.trim(),
                    auth: asking
                      ? {
                          token,
                          ...(remote ? {} : { remember }),
                          ...(username.trim() ? { username: username.trim() } : {}),
                        }
                      : undefined,
                  },
        )
        if (controller.signal.aborted) return
        rememberOrder(null)
        setPending(null)
        setAsking(false)
        setToken('')
        setMode('existing')
        setRoot(workspace)
        setPicked(machine)
        setPath(relative)
        if (pending || discover) {
          setRecovered(result)
          setProblem(null)
          return
        }
      }
      prepared = true
      setBusy('registering')
      const made = await bind.mutateAsync({
        project,
        environment_id: machine,
        workspace_root: workspace,
        path: relative.trim(),
      })
      if (controller.signal.aborted) return
      setToken('')
      setAsking(false)
      if (made.id !== project) throw new Error('unexpected project')
      onBound(project)
    } catch (error) {
      const code = localProblemCode(error)
      setToken('')
      if (discover) {
        setProblem(code)
        return
      }
      const refused = [
        'auth_required',
        'invalid_url',
        'invalid_params',
        'not_a_directory',
        'target_not_empty',
        'repo_not_found',
        'host_key_unknown',
        'ssh_auth_failed',
        'clone_failed',
        'clone_timeout',
        'git_missing',
        'project_target_busy',
      ].includes(code)
      if (dispatched && !prepared && !refused && order) {
        setPending(order)
        setAsking(false)
        setProblem(
          [
            'local_read_only',
            'outside_whitelist',
            'machine_not_connected',
            'project_request_conflict',
            'project_receipt_pending',
          ].includes(code) && t.has('problem.' + code)
            ? code
            : 'unknownResult',
        )
        return
      }
      if (controller.signal.aborted) return
      if (refused) {
        rememberOrder(null)
        setPending(null)
      }
      if (code === 'auth_required' && !pending && !prepared) setAsking(true)
      else {
        setAsking(false)
        setMode('existing')
        setPath(relative)
      }
      setProblem(code)
    } finally {
      if (stop.current === controller) {
        setBusy(null)
        stop.current = null
      }
    }
  }

  const agentNote =
    !connected || !workspace || !needsLink
      ? null
      : local.isPending
        ? t('agent.checking')
        : local.isError
          ? t.has(`agent.${localProblemCode(local.error)}`)
            ? t(`agent.${localProblemCode(local.error)}`)
            : t('agent.failed')
          : !agent
            ? t(remote ? 'agent.remoteOutdated' : 'agent.outdated')
            : remote
              ? t('agent.remote')
              : null

  return (
    <Dialog open onOpenChange={close}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          {machines.isPending ? <p role="status">{t('loadingMachines')}</p> : null}
          {machines.isError ? (
            <div role="alert">
              <p>{t('machinesFailed')}</p>
              <button type="button" className="underline" onClick={() => void machines.refetch()}>
                {t('retryMachines')}
              </button>
            </div>
          ) : null}
          {machines.isSuccess && all.length === 0 ? (
            <div className="space-y-3">
              <p>{t('noMachine')}</p>
              <ConnectComputerLink />
            </div>
          ) : null}
          {connected && roots.length === 0 ? (
            <div className="space-y-3">
              <p>{t('noRoots')}</p>
              <ConnectComputerLink />
            </div>
          ) : null}
          {pending && (
            <div className="text-sm break-all" role="status">
              <p>
                {t('pendingReceipt', {
                  operation: t(
                    pending.operation.operation === 'folder' ? 'modeFolder' : 'modeClone',
                  ),
                })}
              </p>
              <p>{pending.operation.path}</p>
              <p>{pending.operation.request_id}</p>
            </div>
          )}
          {!pending && (all.length > 1 || (all.length === 1 && !selected)) ? (
            <div>
              <span className={label}>{t('machine')}</span>
              <ul className="space-y-1.5">
                {all.map((each) => (
                  <li key={each.id}>
                    <button
                      type="button"
                      aria-pressed={machine === each.id}
                      disabled={busy !== null}
                      onClick={() => {
                        setToken('')
                        setAsking(false)
                        setRemember(false)
                        setProblem(null)
                        setPicked(each.id)
                        setRoot(null)
                      }}
                      className={cn(choice, machine === each.id && 'border-foreground bg-muted/60')}
                    >
                      {each.name}
                      {linkOnline(each) ? '' : t('machineOffline')}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {!pending && machine ? (
            <div>
              <span className={label}>{t('workspace')}</span>
              <ul className="space-y-1.5">
                {roots.map((each) => (
                  <li key={each}>
                    <button
                      type="button"
                      aria-pressed={workspace === each}
                      disabled={busy !== null}
                      onClick={() => setRoot(each)}
                      className={cn(
                        choice,
                        'font-mono text-[13px]',
                        workspace === each && 'border-foreground bg-muted/60',
                      )}
                    >
                      {each}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {machines.isSuccess && machine && (!connected || problem === 'machine_not_connected') ? (
            <div className="space-y-2 text-sm">
              <p role="alert">{t('problem.machine_not_connected')}</p>
              <div className="flex flex-wrap items-center gap-3">
                <ConnectComputerLink />
                <button
                  type="button"
                  className="underline"
                  disabled={machines.isFetching || busy !== null}
                  onClick={() => {
                    setPicked(machine)
                    setRoot(workspace)
                    setProblem(null)
                    void machines.refetch()
                  }}
                >
                  {t('retryMachines')}
                </button>
              </div>
            </div>
          ) : null}
          {agentNote ? (
            <p role={local.isPending ? 'status' : 'alert'} className="text-[13px]">
              {agentNote}
            </p>
          ) : null}

          {!pending && workspace ? (
            <>
              <div className="flex gap-2" role="group" aria-label={t('how')}>
                {(['existing', 'folder', 'clone'] as const).map((each) => (
                  <Button
                    key={each}
                    type="button"
                    size="sm"
                    variant={mode === each ? 'default' : 'outline'}
                    aria-pressed={mode === each}
                    disabled={busy !== null}
                    onClick={() => {
                      setMode(each)
                      setToken('')
                      setAsking(false)
                      setProblem(null)
                    }}
                  >
                    {t(
                      each === 'existing'
                        ? 'modeExisting'
                        : each === 'folder'
                          ? 'modeFolder'
                          : 'modeClone',
                    )}
                  </Button>
                ))}
              </div>
              {mode === 'clone' ? (
                <div>
                  <label htmlFor="project-repo" className={label}>
                    {t('repo')}
                  </label>
                  <Input
                    disabled={busy !== null}
                    id="project-repo"
                    value={url}
                    placeholder="https://github.com/owner/repo.git"
                    onChange={(event) => {
                      setUrl(event.target.value)
                      setToken('')
                      setUsername('')
                      setRemember(false)
                      setAsking(false)
                    }}
                    className="font-mono"
                  />
                  <p className="text-muted-foreground mt-1.5 text-[13px]">{t('repoHint')}</p>
                </div>
              ) : null}
              <div>
                <label htmlFor="project-path" className={label}>
                  {t('path')}
                </label>
                <Input
                  disabled={busy !== null}
                  id="project-path"
                  value={path}
                  placeholder={mode === 'clone' ? repoFolder(url) : undefined}
                  onChange={(event) => {
                    setRecovered(null)
                    setPath(event.target.value)
                  }}
                  aria-invalid={wrong !== null}
                  className="font-mono"
                />
                <p className="text-muted-foreground mt-1.5 text-[13px]">
                  {mode === 'existing'
                    ? t('existingHint')
                    : mode === 'clone'
                      ? t('clonePathHint')
                      : t('pathHint')}
                </p>
                {mode !== 'existing' && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="mt-2"
                    disabled={!inScope || (mode === 'clone' && !relative.trim())}
                    onClick={() => void submit(true)}
                  >
                    {t('discoverReceipt')}
                  </Button>
                )}
                {mode === 'existing' &&
                  recovered &&
                  recovered.device_id === device &&
                  recovered.path === fullDirectory(workspace, relative) && (
                    <p role="status" className="mt-2 text-sm break-all">
                      {t('foundReceipt', { id: recovered.request_id })}
                    </p>
                  )}
                {wrong ? (
                  <p role="alert" className="text-destructive mt-1 text-[13px]">
                    {t(`problem.${wrong}`)}
                  </p>
                ) : (
                  <p className="mt-1 text-[13px]">
                    <span className="text-muted-foreground">{t('directory')}：</span>
                    <span className="font-mono">{fullDirectory(workspace, relative)}</span>
                  </p>
                )}
              </div>
            </>
          ) : null}

          {mode === 'clone' && asking ? (
            <fieldset className="space-y-3 rounded-lg border p-3">
              <legend className="px-1 text-sm font-medium">{t('auth.title')}</legend>
              <p className="text-muted-foreground text-[13px]">
                {t(remote ? 'auth.remoteLead' : 'auth.lead')}
              </p>
              <div>
                <label htmlFor="project-username" className={label}>
                  {t('auth.username')}
                </label>
                <Input
                  id="project-username"
                  value={username}
                  autoComplete="off"
                  onChange={(event) => setUsername(event.target.value)}
                />
              </div>
              <div>
                <label htmlFor="project-token" className={label}>
                  {t('auth.token')}
                </label>
                <Input
                  id="project-token"
                  type="password"
                  value={token}
                  autoComplete="off"
                  onChange={(event) => setToken(event.target.value)}
                />
              </div>
              {remote ? null : (
                <label className="flex items-start gap-2 text-[13px]">
                  <input
                    type="checkbox"
                    checked={remember}
                    onChange={(event) => setRemember(event.target.checked)}
                    className="mt-0.5"
                  />
                  {t('auth.remember')}
                </label>
              )}
            </fieldset>
          ) : null}

          {busy ? (
            <p role="status" className="text-[13px]">
              {t(busy)}
            </p>
          ) : null}
          {problem && problem !== 'machine_not_connected' ? (
            <p role="alert" className="text-destructive text-[13px]">
              {t.has(`problem.${problem}`) ? t(`problem.${problem}`) : t('problem.other')}
            </p>
          ) : null}
        </div>
        <DialogFooter>
          {busy === 'cloning' ? (
            <Button variant="outline" onClick={() => stop.current?.abort()}>
              {t('cancelClone')}
            </Button>
          ) : (
            <Button variant="outline" onClick={() => close(false)}>
              {t('cancel')}
            </Button>
          )}
          <Button disabled={!ready} onClick={() => void submit()}>
            {busy
              ? t('submitting')
              : pending
                ? t('lookupReceipt')
                : mode === 'clone'
                  ? asking
                    ? t('auth.retry')
                    : t('submitClone')
                  : mode === 'existing'
                    ? t('bind')
                    : t('submit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
