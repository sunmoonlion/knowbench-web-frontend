'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useWorkbench } from '@/lib/workbench/context'
import * as api from '@/lib/workbench/personal-agents'

export function ProfileDetails({ item }: { item: api.Registration }) {
  const t = useTranslations('personalAgents')
  const { locale } = useWorkbench()
  return (
    <div className="min-w-0 space-y-1 text-sm break-words">
      <h3 className="text-base font-semibold break-all">{item.profile.name}</h3>
      <p className="break-all whitespace-pre-wrap">{item.profile.duty}</p>
      <p>
        {t('scope')} · {item.profile.scenes.map((x) => t('scene.' + x)).join(' · ') || t('none')}
      </p>
      <p>
        {t('state.' + item.state)} · {t('closed')} · {t('unused')}
      </p>
      <p className="text-muted-foreground text-xs">
        {t('created', {
          at: new Date(item.created_at).toLocaleString(locale),
          id: item.agent_id.slice(-8),
          rev: item.revision,
        })}
      </p>
    </div>
  )
}

export function Registration({
  original,
  current,
  submit,
  close,
  busy,
}: {
  original: api.Registration | null
  current?: api.Registration
  submit: (change: api.Change) => void
  close: () => void
  busy: boolean
}) {
  const t = useTranslations('personalAgents')
  const [action, select] = useState<api.Operation['action'] | null>(original ? null : 'create')
  const [profile, set] = useState<api.Profile>(
    original?.profile ?? { name: '', duty: '', scenes: ['chat', 'work'] },
  )
  const [basis, choose] = useState(original)
  const conflict = !!(current && basis && current.revision !== basis.revision)
  const editing = action === 'create' || action === 'edit'
  const canApply = action && (!current || current.actions.includes(action))
  const send = () => {
    if (!action || busy || conflict || !canApply) return
    submit({
      action,
      operation_id: crypto.randomUUID(),
      expected_revision: basis?.revision ?? 0,
      ...(basis ? { agent_id: basis.agent_id } : {}),
      ...(editing ? { profile } : {}),
    })
  }
  return (
    <section className="space-y-4 rounded-xl border p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{action ? t('action.' + action) : t('manage')}</h2>
        <Button variant="ghost" disabled={busy} onClick={close}>
          {t('back')}
        </Button>
      </div>
      {current ? (
        <div className="space-y-2">
          <ProfileDetails item={current} />
          <p className="break-all">{t('id', { id: current.agent_id })}</p>
          <p>{t('plans', { count: current.linked_plans })}</p>
          <p>{t('permissions')}</p>
          <p>{t('memory')}</p>
          {current.state === 'retired' ? <p>{t('retired')}</p> : null}
        </div>
      ) : null}
      {!action && current ? (
        <div className="flex flex-wrap gap-2">
          {current.actions.map((key) => (
            <Button
              key={key}
              variant="outline"
              disabled={busy}
              onClick={() => {
                choose(current)
                set(current.profile)
                select(key)
              }}
            >
              {t('action.' + key)}
            </Button>
          ))}
        </div>
      ) : null}
      {action ? (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            send()
          }}
        >
          {editing ? (
            <fieldset disabled={busy} className="min-w-0 space-y-3">
              {conflict ? <legend className="font-semibold">{t('local')}</legend> : null}
              <label className="block space-y-1">
                <span>{t('name')}</span>
                <Input
                  required
                  maxLength={80}
                  value={profile.name}
                  onChange={(e) => set({ ...profile, name: e.target.value })}
                />
              </label>
              <label className="block space-y-1">
                <span>{t('duty')}</span>
                <Textarea
                  required
                  rows={4}
                  maxLength={2000}
                  value={profile.duty}
                  onChange={(e) => set({ ...profile, duty: e.target.value })}
                />
              </label>
              <details className="space-y-2" open={conflict || undefined}>
                <summary className="cursor-pointer">{t('advanced')}</summary>
                <p>{t('manual')}</p>
                <div className="flex flex-wrap gap-4">
                  {api.scenes.map((key) => (
                    <label className="flex items-center gap-2" key={key}>
                      <input
                        type="checkbox"
                        checked={profile.scenes.includes(key)}
                        onChange={(e) =>
                          set({
                            ...profile,
                            scenes: e.target.checked
                              ? [...profile.scenes, key]
                              : profile.scenes.filter((s) => s !== key),
                          })
                        }
                      />
                      {t('scene.' + key)}
                    </label>
                  ))}
                </div>
              </details>
              <p className="text-muted-foreground">{t('private')}</p>
            </fieldset>
          ) : (
            <p>{t('impact.' + action)}</p>
          )}
          {conflict && current ? (
            <div className="bg-muted space-y-2 rounded-lg p-3">
              <p role="alert">{t('changed', { rev: current.revision })}</p>
              {action === 'edit' && canApply ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => choose(current)}
                >
                  {t('keep')}
                </Button>
              ) : null}
              <Button
                type="button"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  choose(current)
                  select(null)
                  set(current.profile)
                }}
              >
                {t('discard')}
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button
                type="submit"
                disabled={
                  !canApply || busy || (editing && (!profile.name.trim() || !profile.duty.trim()))
                }
              >
                {editing ? t('save') : t('confirm', { action: t('action.' + action) })}
              </Button>
              {current ? (
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => select(null)}
                >
                  {t('cancel')}
                </Button>
              ) : null}
            </div>
          )}
        </form>
      ) : null}
    </section>
  )
}
