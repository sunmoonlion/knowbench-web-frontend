'use client'

import { create } from 'zustand'

import { usePaneWidths } from './pane-widths'
import { PREFERENCES_KEY } from './preferences-boot'

// 工作台本机设置按登录主体隔离。平台主题由会话边界只读同步。
export const APPEARANCES = ['system', 'light', 'dark'] as const
export const ACCENTS = ['ink', 'blue', 'green', 'orange'] as const
export const SIDEBAR_WIDTHS = ['narrow', 'normal', 'wide'] as const
export const EXPAND_LEVELS = ['collapsed', 'current', 'project'] as const

export type Preferences = {
  appearance: (typeof APPEARANCES)[number]
  accent: (typeof ACCENTS)[number]
  sidebar: (typeof SIDEBAR_WIDTHS)[number]
  // 旧版只展开电脑、工作区的偏好分别对应收起项目和展开当前项目。
  expand: (typeof EXPAND_LEVELS)[number]
}

export const DEFAULT_PREFERENCES: Preferences = {
  appearance: 'system',
  accent: 'ink',
  sidebar: 'normal',
  expand: 'current',
}

function pick<T extends string>(allowed: readonly T[], value: unknown, fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback
}

export function readPreferences(owner: string | null): Preferences {
  if (!owner) return DEFAULT_PREFERENCES
  let raw: Record<string, unknown> = {}
  try {
    const stored: unknown = JSON.parse(
      window.localStorage.getItem(`${PREFERENCES_KEY}:${owner}`) ?? '{}',
    )
    if (stored && typeof stored === 'object' && !Array.isArray(stored))
      raw = stored as Record<string, unknown>
  } catch {
    raw = {}
  }
  return {
    appearance: pick(APPEARANCES, raw.appearance, DEFAULT_PREFERENCES.appearance),
    accent: pick(ACCENTS, raw.accent, DEFAULT_PREFERENCES.accent),
    sidebar: pick(SIDEBAR_WIDTHS, raw.sidebar, DEFAULT_PREFERENCES.sidebar),
    expand:
      raw.expand === 'computer'
        ? 'collapsed'
        : pick(EXPAND_LEVELS, raw.expand, DEFAULT_PREFERENCES.expand),
  }
}

// An older, unscoped key has no verified owner. Only read on explicit preview.
export function previewDeviceTheme(): Partial<Pick<Preferences, 'appearance' | 'accent'>> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(PREFERENCES_KEY) ?? 'null')
    return {
      ...(APPEARANCES.includes(raw?.appearance) ? { appearance: raw.appearance } : {}),
      ...(ACCENTS.includes(raw?.accent) ? { accent: raw.accent } : {}),
    }
  } catch {
    return {}
  }
}

function writePreferences(owner: string | null, preferences: Preferences) {
  if (!owner) return
  try {
    window.localStorage.setItem(`${PREFERENCES_KEY}:${owner}`, JSON.stringify(preferences))
  } catch {
    // 存不了就只在这一次有效
  }
}

// 套到 <html> 上：.dark 给 Tailwind 的深色变体，data-accent / data-sidebar 给 globals.css 与侧边栏
export function applyPreferences(preferences: Preferences, root = document.documentElement) {
  const dark =
    preferences.appearance === 'dark' ||
    (preferences.appearance === 'system' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches)
  root.classList.toggle('dark', dark)
  root.dataset.accent = preferences.accent
  root.dataset.sidebar = preferences.sidebar
}

type Store = {
  preferences: Preferences
  ready: boolean
  owner: string | null
  restore: (owner: string | null) => void
  update: (patch: Partial<Preferences>) => void
}

export const usePreferences = create<Store>((set, get) => ({
  preferences: DEFAULT_PREFERENCES,
  ready: false,
  owner: null,
  restore: (owner) => {
    usePaneWidths.getState().restore(owner)
    const preferences = readPreferences(owner)
    applyPreferences(preferences)
    set({ preferences, owner, ready: !!owner })
  },
  update: (patch) => {
    // 在设置里选了侧边栏宽度，就不再用拖出来的宽度
    if (patch.sidebar) usePaneWidths.getState().set('sidebar', null)
    const preferences = { ...get().preferences, ...patch }
    writePreferences(get().owner, preferences)
    applyPreferences(preferences)
    set({ preferences })
  },
}))
