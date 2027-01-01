'use client'

import { useEffect, useMemo, useState } from 'react'
import { useQuery, useMutation } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { RequestFailure } from '@/components/common/request-failure'
import { pendingSubmission } from '@/components/program-editor/shared/pending-submission'
import { useWorkbench } from '@/lib/workbench/context'
import {
  readDefaults,
  originalDefaults,
  saveDefaults,
  searchPrograms,
  type Defaults,
  type Picked,
  type Summary,
} from '@/lib/workbench/conversation-programs'

import type { Groups } from '@/components/common/specialty-search'

type Scene = 'chat' | 'work'
type Edit = {
  selected: Picked[]
  onChange: (rows: Picked[]) => void
  disabled: boolean
  visible: boolean
  groups: Groups | undefined
}
const sameSource = (item: Summary, row: Summary) => item.pin.source_id === row.pin.source_id
const label = (row: Summary) =>
  [row.name + ' · v' + row.pin.version, row.pin.entry_key].filter(Boolean).join(' · ')
function choices(row: Summary): Summary[] {
  return (
    row.entries?.map((key) => ({
      ...row,
      pin: { ...row.pin, entry_key: key },
      entry: key === 'cli' || key === 'script_file' ? key : 'function',
    })) ?? [row]
  )
}
const button = 'min-h-11 max-w-full whitespace-normal'

function ProgramList({
  rows,
  remove,
  disabled,
}: {
  rows: (Summary | Picked)[]
  remove: (item: Summary) => void
  disabled: boolean
}) {
  const t = useTranslations('capabilities.programs')
  return (
    <ul className="space-y-2">
      {rows.map((row) => (
        <li key={row.pin.source_id} className="flex flex-wrap items-center justify-between gap-1">
          <span>
            {label(row)}
            {'scope' in row && ' · ' + t(row.scope)}
            {row.status !== 'active' && ' · ' + t('state.' + row.status)}
          </span>
          <Button
            type="button"
            variant="outline"
            className={button}
            disabled={disabled}
            aria-label={t('removeNamed', { name: label(row) })}
            onClick={() => remove(row)}
          >
            {t('remove')}
          </Button>
        </li>
      ))}
    </ul>
  )
}

function Catalog({
  groups,
  selected,
  choose,
  disabled,
}: {
  groups: Groups
  selected: Summary[]
  choose: (item: Summary) => void
  disabled: boolean
}) {
  const t = useTranslations('capabilities.programs')
  const { user, csrfToken } = useWorkbench()
  const advice = useTranslations('resourceSpecialties')
  const [text, edit] = useState('')
  const [position, find] = useState({ term: '', page: 1, groups })
  const { term } = position
  const page = groups === position.groups ? position.page : 1
  const query = useQuery({
    queryKey: ['program-choices', user?.actorId, term, page, groups],
    queryFn: () => searchPrograms(term, page, groups, csrfToken),
    gcTime: 0,
    retry: false,
  })
  const submit = () => {
    if (term === text.trim() && page === 1) void query.refetch()
    else find({ groups, term: text.trim(), page: 1 })
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-0 flex-1">
          {t('filter')}
          <input
            type="search"
            maxLength={160}
            value={text}
            onChange={(e) => edit(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                if (!e.nativeEvent.isComposing) submit()
              }
            }}
            className="mt-1 min-h-11 w-full rounded border px-2"
          />
        </label>
        <Button type="button" variant="outline" className={button} onClick={submit}>
          {t('find')}
        </Button>
      </div>
      {query.isError ? (
        <RequestFailure error={query.error} retry={() => void query.refetch()} />
      ) : query.isPending ? (
        <p role="status">{t('loading')}</p>
      ) : (
        <>
          {!query.data.items.length && <p>{t('empty')}</p>}
          <ul className="divide-y">
            {query.data.items.map((row) => {
              const existing = selected.find((item) => sameSource(item, row))
              const blocked = row.status !== 'active'
              return (
                <li className="space-y-1 py-2" key={row.pin.source_id + '/' + row.pin.version}>
                  <p className="font-medium">
                    {label(row)}
                    {row.suggested && ' · ' + advice('suggested')} ·{' '}
                    {!row.entries && t('entry.' + row.entry) + ' · '}
                    {row.pin.source_id.slice(0, 8)}
                  </p>
                  <p>{row.purpose}</p>
                  {blocked ? (
                    <p>{t('state.' + row.status)}</p>
                  ) : (
                    <div className="flex min-w-0 flex-wrap gap-2">
                      {choices(row).map((item) => (
                        <Button
                          key={item.pin.entry_key ?? 'only'}
                          type="button"
                          variant="outline"
                          className={button}
                          disabled={
                            disabled || query.isFetching || (!existing && selected.length >= 20)
                          }
                          onClick={() => choose(item)}
                        >
                          {existing && existing.pin.version !== row.pin.version
                            ? t('replace', { from: existing.pin.version, to: row.pin.version })
                            : t('select', { version: row.pin.version })}
                          {item.pin.entry_key && ' · ' + item.pin.entry_key}
                        </Button>
                      ))}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
          {selected.length >= 20 && <p>{t('limit')}</p>}
          {(page > 1 || query.data.more) && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                className={button}
                disabled={page <= 1}
                onClick={() => find({ groups, term, page: page - 1 })}
              >
                {t('previous')}
              </Button>
              <span>{page}</span>
              <Button
                type="button"
                variant="outline"
                className={button}
                disabled={!query.data.more}
                onClick={() => find({ groups, term, page: page + 1 })}
              >
                {t('next')}
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  )
}

function Advanced({ groups }: { groups: Groups | undefined }) {
  const t = useTranslations('capabilities.programs')
  const { user, csrfToken } = useWorkbench()
  const [scene, switchTo] = useState<Scene>('chat')
  const [draft, setDraft] = useState<Defaults | null>(null)
  const pending = useMemo(
    () => pendingSubmission('program-defaults/' + user?.actorId),
    [user?.actorId],
  )
  const query = useQuery({
    queryKey: ['program-defaults', user?.actorId],
    gcTime: 0,
    retry: false,
    queryFn: async () => {
      const op = pending.read()
      const recovered = op ? await originalDefaults(op).catch(() => null) : null
      const current = await readDefaults()
      const waiting = pending.read()
      const held = waiting !== null && (!recovered || waiting !== recovered.operation_id)
      return { current, recovered, held }
    },
  })
  // Only a mounted panel displaying the complete result may release its operation.
  const confirmed = query.isSuccess && !query.data.held && query.data.recovered?.operation_id
  useEffect(() => {
    if (confirmed) pending.clear(confirmed)
  }, [confirmed, pending])
  async function checkDefaults(discardDraft = false) {
    const checked = await query.refetch()
    if (discardDraft || (checked.isSuccess && checked.data.recovered)) setDraft(null)
  }
  const save = useMutation({
    mutationFn: (value: Defaults) => pending.submit((op) => saveDefaults(value, op, csrfToken)),
    retry: false,
    networkMode: 'always',
    onSettled: (result) => checkDefaults(Boolean(result)),
  })
  if (query.isError)
    return <RequestFailure error={query.error} retry={() => void checkDefaults()} />
  if (query.isPending) return <p role="status">{t('loading')}</p>
  const { current, recovered, held } = query.data
  const value = draft ?? current
  const changed = value.revision !== current.revision
  const busy = query.isFetching || save.isPending || held || changed
  const receipt = recovered ?? save.data
  const items = value[scene]
  const replace = (next: Summary[]) => setDraft({ ...value, [scene]: next })
  return (
    <div className="space-y-2">
      <p>{t('defaultsHint')}</p>
      {(['chat', 'work'] as const).map((kind) => (
        <div key={kind}>
          <Button
            type="button"
            aria-pressed={scene === kind}
            variant={scene === kind ? 'default' : 'outline'}
            className={button}
            onClick={() => switchTo(kind)}
          >
            {t(kind)}
          </Button>
          {value[kind].length ? (
            <ProgramList
              disabled={busy}
              rows={value[kind]}
              remove={(row) =>
                setDraft({ ...value, [kind]: value[kind].filter((item) => !sameSource(item, row)) })
              }
            />
          ) : (
            <p>{t('none')}</p>
          )}
        </div>
      ))}
      <p>{t('editing', { scene: t(scene) })}</p>
      {groups !== undefined && (
        <Catalog
          groups={groups}
          selected={items}
          disabled={busy}
          choose={(row) => replace([...items.filter((r) => !sameSource(r, row)), row])}
        />
      )}
      {held ? (
        <p role="alert">{t('pending')}</p>
      ) : changed || (save.isError && !recovered) ? (
        <p role="alert">{t('conflict')}</p>
      ) : receipt ? (
        <p role="status">{t('saved', { revision: receipt.revision })}</p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          className={button}
          disabled={
            !draft || busy || [...value.chat, ...value.work].some((r) => r.status !== 'active')
          }
          onClick={() => save.mutate(value)}
        >
          {t('save')}
        </Button>
        <Button
          type="button"
          variant="outline"
          className={button}
          disabled={save.isPending || query.isFetching}
          onClick={async () => {
            save.reset()
            const updated = await query.refetch()
            if (updated.isSuccess) setDraft(null)
          }}
        >
          {t('refresh')}
        </Button>
      </div>
    </div>
  )
}

export function ConversationPrograms({ selected, onChange, disabled, visible, groups }: Edit) {
  const t = useTranslations('capabilities.programs')
  const { user } = useWorkbench()
  const [open, toggle] = useState(false)
  const [advanced, show] = useState(false)
  const [scope, set] = useState<Picked['scope']>('turn')
  return (
    <section className="space-y-2 rounded border p-3 [overflow-wrap:anywhere]">
      <Button
        type="button"
        variant="outline"
        className={button}
        aria-expanded={open}
        onClick={() => toggle(!open)}
      >
        {t('title')}
      </Button>
      <ProgramList
        rows={selected}
        disabled={disabled}
        remove={(row) => onChange(selected.filter((item) => !sameSource(item, row)))}
      />
      {visible && open && (
        <>
          <p>{t('hint')}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              className={button}
              aria-pressed={!advanced}
              variant={advanced ? 'outline' : 'default'}
              onClick={() => show(false)}
            >
              {t('current')}
            </Button>
            <Button
              type="button"
              className={button}
              aria-pressed={advanced}
              variant={advanced ? 'default' : 'outline'}
              onClick={() => show(true)}
            >
              {t('advanced')}
            </Button>
          </div>
          {advanced ? (
            <Advanced key={user?.actorId} groups={groups} />
          ) : (
            <>
              <label className="block">
                {t('scope')}
                <select
                  className="mt-1 block min-h-11 w-full rounded border px-2"
                  value={scope}
                  disabled={disabled}
                  onChange={(e) => set(e.target.value === 'session' ? 'session' : 'turn')}
                >
                  <option value="turn">{t('turn')}</option>
                  <option value="session">{t('session')}</option>
                </select>
              </label>
              {groups !== undefined && (
                <Catalog
                  groups={groups}
                  selected={selected}
                  disabled={disabled}
                  choose={(row) =>
                    onChange([
                      ...selected.filter((item) => !sameSource(item, row)),
                      { ...row, scope },
                    ])
                  }
                />
              )}
            </>
          )}
        </>
      )}
    </section>
  )
}
