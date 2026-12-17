import { z } from 'zod'
import { readMethod } from './formal-method-reference'
import { routes, type SettingsSection } from './routes'

// Carry only an application route and typed identifiers. The destination
// reloads the project, source event and user permissions on entry.
export function taskDestination(locale: string, value: string | null): string | null {
  if (
    !value ||
    value.length > 2048 ||
    value.includes('#') ||
    value.includes('\\') ||
    /[\u0000-\u001f]/.test(value)
  )
    return null
  const [path, ...query] = value.split('?')
  const base = routes.home(locale)
  if (query.length > 1 || !(path === base || path.startsWith(base + '/'))) return null
  const params = new URLSearchParams(query[0] ?? '')
  const ids = z.uuid()
  const dest = new URLSearchParams()
  const parts = path.slice(base.length + 1).split('/')
  const [kind, id, segment, last] = parts
  const isHome = path === base
  const chat = parts.length === 2 && kind === 'chat' && ids.safeParse(id).success
  const proj = parts.length === 4 && kind === 'projects' && ids.safeParse(id).success
  const work = proj && segment === 'c' && ids.safeParse(last).success
  const intake = proj && segment === 'expert' && last === 'new'
  if (!isHome && !chat && !work && !intake) return null
  for (const [k, v] of params) {
    if (dest.has(k)) return null
    if (isHome && k === 'mode' && ['work', 'expert', 'chat'].includes(v)) dest.set(k, v)
    else if (
      ((isHome && k === 'project') ||
        (intake && (k === 'from' || k === 'formalMatch')) ||
        (work && k === 'commission')) &&
      ids.safeParse(v).success
    )
      dest.set(k, v)
    else if ((intake || (isHome && params.get('mode') === 'expert')) && k === 'formal_method') {
      const pin = readMethod(v)
      if (!pin) return null
      dest.set(k, JSON.stringify(pin))
    } else return null
  }
  return path + (dest.size ? '?' + dest.toString() : '')
}

export function settingsFrom(
  locale: string,
  value: string | null,
  section: SettingsSection = 'cloud',
) {
  const target = taskDestination(locale, value)
  return (
    routes.settings(locale, section) + (target ? '?returnTo=' + encodeURIComponent(target) : '')
  )
}
