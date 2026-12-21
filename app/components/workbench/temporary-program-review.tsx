'use client'

import { useQueryClient } from '@tanstack/react-query'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { Editor } from '@/components/program-editor/shared/program-editor'
import { programFields } from '@/components/program-editor/shared/use-program-draft'
import type { DirectSource } from '@/lib/program-editor/sources'
import { useWorkbench } from '@/lib/workbench/context'
import { methodSkillCenterKey } from '@/lib/workbench/method-skill-center'
import { routes } from '@/lib/workbench/routes'

export default function Review({ code, close }: { code: string; close: () => void }) {
  const t = useTranslations('temporaryProgram')
  const editor = useTranslations('directRegistry')
  const { user, locale } = useWorkbench()
  const client = useQueryClient()
  const [content, change] = useState(code)
  const [id, edit] = useState<string>()
  const [saved, report] = useState<DirectSource>()
  const editing = !!id && !saved
  const oversized = new TextEncoder().encode(content).length > 262144
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !editing) close()
      }}
    >
      <DialogContent
        className="max-h-[92dvh] overflow-y-auto [overflow-wrap:anywhere] sm:max-w-3xl"
        showCloseButton={!editing}
      >
        <DialogTitle className="pr-8">{t('open')}</DialogTitle>
        {saved ? (
          <>
            <p role="status">{t('saved', { name: saved.name, version: saved.version })}</p>
            <Link
              className="underline"
              href={routes.methods(locale) + '?kind=program&asset=' + saved.source_id}
            >
              {t('center')}
            </Link>
            <Button type="button" onClick={close}>
              {t('back')}
            </Button>
          </>
        ) : id ? (
          <Editor
            preset={{ id, fields: { ...programFields(), content } }}
            cancel={close}
            saved={(row) => {
              report(row)
              void client.invalidateQueries({ queryKey: methodSkillCenterKey })
              void client.invalidateQueries({ queryKey: ['program-choices', user?.actorId] })
            }}
          />
        ) : (
          <>
            <p>{t('review')}</p>
            <textarea
              aria-label={t('code')}
              rows={12}
              spellCheck={false}
              className="w-full min-w-0 rounded-md border p-2 font-mono text-sm"
              value={content}
              onChange={(e) => change(e.target.value)}
            />
            {oversized && <p role="alert">{editor('fileError')}</p>}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                disabled={oversized || !content.trim()}
                onClick={() => edit(crypto.randomUUID())}
              >
                {t('next')}
              </Button>
              <Button type="button" variant="outline" onClick={close}>
                {t('cancel')}
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
