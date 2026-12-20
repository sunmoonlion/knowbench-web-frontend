'use client'

import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { WordingRequest } from './wording-request'
import { useWorkbench } from '@/lib/workbench/context'
import {
  correctPrivateLabel,
  type OperationLabel,
  type OperationText,
} from '@/lib/workbench/capabilities'
import { methodSkillCenterKey } from '@/lib/workbench/method-skill-center'

const fields = { title: 100, purpose: 280, category: 80 } as const
export function PrivateLabel({
  id,
  revision,
  name,
  digest,
  label,
  requested,
}: {
  id: string
  revision: number
  name: string
  digest: string
  requested?: boolean
  label: OperationLabel
}) {
  const t = useTranslations('operationLabels')
  const [draft, edit] = useState<OperationText | null>(null)
  const { csrfToken, user } = useWorkbench(),
    client = useQueryClient()
  const save = useMutation({
    retry: false,
    mutationFn: (wording: OperationText) =>
      correctPrivateLabel(
        id,
        {
          name,
          descriptor_digest: digest,
          revision,
          operation_id: crypto.randomUUID(),
          label_revision: label.revision,
          wording,
        },
        csrfToken,
      ),
    onSettled: async () => {
      edit(null)
      await Promise.all(
        [methodSkillCenterKey, ['capability-selection']].map((queryKey) =>
          client.invalidateQueries({ queryKey }),
        ),
      )
    },
  })
  if (!draft)
    return (
      <div className="space-y-2">
        <p className="text-muted-foreground">{t('private')}</p>
        {(label.source === 'native' || requested) && (
          <WordingRequest
            key={user?.actorId}
            id={id}
            requested={Boolean(requested)}
            target={{ revision, name, descriptor_digest: digest }}
          />
        )}
        {save.isError ? <p role="alert">{t('uncertain')}</p> : null}
        <Button
          className="min-h-11"
          variant="outline"
          type="button"
          disabled={save.isPending}
          onClick={() => {
            save.reset()
            edit(
              label.wording ?? { title: name.length <= 100 ? name : '', purpose: '', category: '' },
            )
          }}
        >
          {t('edit')}
        </Button>
      </div>
    )
  return (
    <form
      className="space-y-3 rounded-md border p-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (!save.isPending && draft.title.trim()) save.mutate(draft)
      }}
    >
      <p className="font-medium">{t('scope', { name })}</p>
      {(Object.keys(fields) as (keyof OperationText)[]).map((key) => (
        <label key={key} className="block">
          {t(key)}
          <input
            className="mt-1 block min-h-11 w-full rounded-md border px-3 text-base"
            required={key === 'title'}
            maxLength={fields[key]}
            disabled={save.isPending}
            value={draft[key]}
            onChange={(e) => edit({ ...draft, [key]: e.target.value })}
          />
        </label>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" className="min-h-11" disabled={save.isPending || !draft.title.trim()}>
          {t('save')}
        </Button>
        <Button
          type="button"
          className="min-h-11"
          variant="outline"
          disabled={save.isPending}
          onClick={() => edit(null)}
        >
          {t('cancel')}
        </Button>
      </div>
    </form>
  )
}
