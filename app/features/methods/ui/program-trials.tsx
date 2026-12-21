'use client'
import { useState } from 'react'
import { listOriginals } from '@/lib/workbench/program-original'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { TrialPanel } from '@/components/program-editor/shared/program-trials'
import type { ProgramListing } from '@/lib/program-editor/sources'
export function ProgramTrials({ source, editing }: { source: ProgramListing; editing: boolean }) {
  const t = useTranslations('programTrial')
  const [open, toggle] = useState(false)
  return (
    <section className="min-w-0 space-y-3">
      <Button
        variant="outline"
        className="min-h-11"
        aria-expanded={open}
        onClick={() => toggle(!open)}
      >
        {t('title', { version: source.version })}
      </Button>
      {open && (
        <TrialPanel
          key={source.digest}
          source={source}
          editing={editing}
          loadOriginals={listOriginals}
        />
      )}
    </section>
  )
}
