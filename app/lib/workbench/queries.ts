'use client'

import { useState } from 'react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'

import {
  conversationsSchema,
  localLinkSchema,
  machinesSchema,
  pendingListSchema,
  projectDetailSchema,
  projectsSchema,
  sandboxesSchema,
  tasksSchema,
  workspacesSchema,
} from '@/contracts/workbench-v2'
import { connectionsSchema, provisionedSandboxSchema } from '@/contracts/workbench-settings'
import { useWorkbench } from './context'
import { getJson, seg, WorkbenchError } from './http'
import { linkSide } from './link-side'
import {
  connectLink,
  connectLocalAgent,
  probeLocalAgent,
  readDirectory,
  readFile,
  readSettings,
  type LinkHandle,
  type FileChunk,
  type ReadPosition,
  isRemote,
  type LocalAgent,
} from './local-agent'

// 好几个功能都要的清单：工作区、项目、对话、待办、机器、沙箱。
// 键都以 'workbench' 开头：哪个功能改了东西，按键让别处重取。
export const workbenchKeys = {
  workspaces: ['workbench', 'workspaces'] as const,
  projects: ['workbench', 'projects'] as const,
  conversations: ['workbench', 'conversations'] as const,
  pending: ['workbench', 'pending'] as const,
  run: (task: string) => ['workbench', 'run', task] as const,
  machines: ['workbench', 'machines'] as const,
  sandboxes: ['workbench', 'sandboxes'] as const,
  // 代理服务流（0022）：按电脑、按路径
  agentService: (environment: string) => ['workbench', 'agent', environment, 'service'] as const,
  directory: (environment: string, path: string) =>
    ['workbench', 'agent', environment, 'dir', path] as const,
  file: (environment: string, path: string) =>
    ['workbench', 'agent', environment, 'file', path] as const,
  // 一段对话里请过的专家，带各次的底稿位置
  tasks: (conversation: string) => ['workbench', 'tasks', conversation] as const,
}

export function useConversationTasks(conversation: string | null) {
  return useQuery({
    queryKey: workbenchKeys.tasks(conversation ?? ''),
    enabled: Boolean(conversation),
    queryFn: async () =>
      (
        await getJson(
          tasksSchema,
          `/api/workbench/tasks?session_id=${encodeURIComponent(conversation ?? '')}`,
        )
      ).tasks,
  })
}

export function useWorkspaces() {
  return useQuery({
    queryKey: workbenchKeys.workspaces,
    queryFn: async () => (await getJson(workspacesSchema, '/api/workbench/workspaces')).workspaces,
  })
}

export function useProjects() {
  return useQuery({
    queryKey: workbenchKeys.projects,
    queryFn: async () => (await getJson(projectsSchema, '/api/workbench/projects')).projects,
  })
}

export function useConversations() {
  return useQuery({
    queryKey: workbenchKeys.conversations,
    queryFn: async () => (await getJson(conversationsSchema, '/api/workbench/sessions')).sessions,
  })
}

export function usePending() {
  const query = useInfiniteQuery({
    queryKey: workbenchKeys.pending,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) =>
      getJson(
        pendingListSchema,
        '/api/workbench/interactions' +
          (pageParam ? '?after=' + encodeURIComponent(pageParam) : ''),
        (url, options) => fetch(url, { ...options, signal }),
      ),
    getNextPageParam: (last) => last.next ?? undefined,
    refetchInterval: 30000,
    retry: false,
  })
  const pages = query.isError ? undefined : query.data?.pages
  const rows = pages?.flatMap((page) => page.interactions)
  return {
    ...query,
    data: rows ? [...new Map(rows.map((r) => [r.interaction_id, r])).values()] : undefined,
    total: pages?.at(-1)?.total ?? rows?.length ?? 0,
    projectCounts: pages?.at(-1)?.project_counts ?? {},
  }
}

export function useMachines(refetchInterval: number | false = false, enabled = true) {
  return useQuery({
    queryKey: workbenchKeys.machines,
    enabled,
    refetchInterval,
    queryFn: async () =>
      (await getJson(machinesSchema, '/api/workbench/environments')).environments,
  })
}

// 沙箱的状态（就绪没有）与登记过的模型 key：工作台顶上的核对与设置页共用同一份缓存（账 143）
export function useSandboxStatus() {
  return useQuery({
    queryKey: ['wb-provisioned'],
    retry: false,
    queryFn: () => getJson(provisionedSandboxSchema, '/api/workbench/sandboxes/provisioned'),
    refetchInterval: 5000,
  })
}

export function connectionPage(search = '', fetchImpl: typeof fetch = fetch) {
  return getJson(
    connectionsSchema,
    '/api/workbench/credentials' + (search ? '?' + search : ''),
    fetchImpl,
  )
}

export function useConnections(search = '') {
  return useQuery({ queryKey: ['wb-credentials', search], queryFn: () => connectionPage(search) })
}

// 配给当前账号的那份本地 link（账 143）：打开工作台时的核对和设置页「电脑与沙箱」都用
export function useLocalLink() {
  return useQuery({
    queryKey: ['workbench', 'local-link'] as const,
    queryFn: () => getJson(localLinkSchema, '/api/workbench/local-link'),
    refetchInterval: 15_000,
  })
}

export function useSandboxes() {
  return useQuery({
    queryKey: workbenchKeys.sandboxes,
    queryFn: async () =>
      (await getJson(sandboxesSchema, '/api/workbench/sandboxes?for_start=true')).sandboxes,
    refetchInterval: 15000,
  })
}

// 一个项目：它的对话、底稿、有没有专家正在做
export function useProjectDetail(project: string, title = '', kind = '') {
  const actor = useWorkbench().user?.actorId
  const query = new URLSearchParams()
  if (title) query.set('title', title)
  if (kind) query.set('kind', kind)
  return useQuery({
    queryKey: ['workbench', 'project', project, 'detail', actor, title, kind],
    retry: false,
    queryFn: async ({ signal }) => {
      const data = await getJson(
        projectDetailSchema,
        '/api/workbench/projects/' + seg(project) + (query.size ? '?' + query : ''),
        (url, options) => fetch(url, { ...options, signal }),
      )
      if (
        (actor && data.actor_id !== actor) ||
        data.project.id !== project ||
        data.filters.title !== title ||
        data.filters.kind !== (kind || null) ||
        data.commissions.some((c) => c.project_id !== project)
      )
        throw new WorkbenchError('list_mismatch')
      return data
    },
  })
}

// 全部项目。归档的默认不取
export function useAllProjects(includeArchived: boolean) {
  return useQuery({
    queryKey: ['workbench', 'projects', 'all', includeArchived],
    queryFn: async () =>
      (
        await getJson(
          projectsSchema,
          `/api/workbench/projects${includeArchived ? '?include_archived=true' : ''}`,
        )
      ).projects,
  })
}

// ---------------- 代理回环口（0022 乙案）：那台电脑上的文件，不经工作台 ----------------
// 探口、要票、问代理是谁，三步合成一个查询；失败的 code 由页面挑话说
export function useLocalAgent(environment: string | null) {
  return useQuery({
    queryKey: workbenchKeys.agentService(environment ?? ''),
    enabled: environment !== null,
    retry: false,
    staleTime: 30_000,
    queryFn: () => connectLocalAgent(environment!),
  })
}

// 看文件、新建项目用的句柄（账 165）：这台是装有本地 link 的电脑就直连回环口，是远程登录 link 的电脑就走工作台转发。
// 这台电脑上的设置只在装有本地 link 的电脑上用，照旧走 useLocalAgent
export function useLinkHandle(environment: string | null) {
  const { csrfToken } = useWorkbench()
  const presence = useLocalPresence()
  const local = useLocalLink()
  const side = linkSide(
    presence.isSuccess ? (presence.data?.presence ?? null) : presence.isError ? null : undefined,
    local.isSuccess ? local.data.assigned : local.isError ? null : undefined,
  )
  return useQuery({
    queryKey: [...workbenchKeys.agentService(environment ?? ''), side ?? 'pending'],
    enabled: environment !== null && side !== undefined,
    retry: false,
    staleTime: 30_000,
    queryFn: () => connectLink(environment!, side!, csrfToken),
  })
}

function readerKey(agent: LinkHandle | null) {
  return agent
    ? JSON.stringify([
        agent.info.userId,
        agent.environment,
        isRemote(agent) ? 'remote' : agent.port,
      ])
    : ''
}
export function useLocalDirectory(agent: LinkHandle | null, path: string | null) {
  return useQuery({
    queryKey: workbenchKeys.directory(readerKey(agent), path ?? ''),
    enabled: agent !== null && path !== null,
    retry: false,
    staleTime: 5_000,
    queryFn: () => readDirectory(agent!, path!),
  })
}

function combineBlocks(data: { pages: FileChunk[] }): FileChunk {
  const last = data.pages[data.pages.length - 1]
  if (data.pages.length === 1) return last
  const bytes = new Uint8Array(data.pages.reduce((n, b) => n + b.bytes.length, 0))
  let at = 0
  for (const block of data.pages) {
    bytes.set(block.bytes, at)
    at += block.bytes.length
  }
  return { ...last, bytes }
}

export function useLocalFile(agent: LinkHandle | null, path: string | null) {
  const [generation, reset] = useState(0)
  const query = useInfiniteQuery({
    queryKey: [...workbenchKeys.file(readerKey(agent), path ?? ''), generation],
    enabled: agent !== null && path !== null,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    initialPageParam: { offset: 0 } as ReadPosition,
    queryFn: ({ pageParam }) => readFile(agent!, path!, pageParam),
    getNextPageParam: (block, _pages, position) =>
      block.eof
        ? undefined
        : {
            offset: position.offset + block.bytes.length,
            version: block.version,
            size: block.size,
          },
    select: combineBlocks,
  })
  return {
    ...query,
    data: query.isError ? undefined : query.data,
    restart: () => reset((n) => n + 1),
  }
}

// 这台电脑上有没有在跑的代理（账 92）：页面加载探一次，一分钟内不重探；探不到不是错
export function useLocalPresence() {
  return useQuery({
    queryKey: ['workbench', 'local', 'presence'] as const,
    queryFn: () => probeLocalAgent(),
    retry: false,
    staleTime: 60_000,
  })
}

// 代理那头的设置（白名单、上限、自启、知识库目录），经回环口读
export function useLocalSettings(agent: LocalAgent | null) {
  return useQuery({
    queryKey: ['workbench', 'local', agent?.info.userId ?? '', 'settings'] as const,
    enabled: agent !== null,
    retry: false,
    staleTime: 5_000,
    queryFn: () => readSettings(agent!),
  })
}
