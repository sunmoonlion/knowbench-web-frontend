'use client'
import { useState } from 'react'
import { useWorkbench } from '@/lib/workbench/context'
import type { DirectSource } from '@/lib/program-editor/sources'
import type { ProgramDraft } from '@/lib/program-editor/drafts'
import type { ProgramRevision } from '@/components/program-editor/shared/use-program-draft'
import { Editor } from '@/components/program-editor/shared/program-editor'
import { DraftShelf, VersionReview } from './program-draft-review'
type Props = {
  source?: ProgramRevision
  saved: (row: DirectSource) => void
  cancel: () => void
}
export function ProgramEditor(props: Props) {
  const { user } = useWorkbench()
  const [draft, open] = useState<ProgramDraft>()
  return (
    <Editor
      key={[user?.actorId, draft?.draft_id].join('/')}
      {...props}
      initial={draft}
      VersionReview={VersionReview}
      shelf={<DraftShelf open={open} saved={props.saved} />}
    />
  )
}
