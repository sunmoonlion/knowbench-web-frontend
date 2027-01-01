'use client'
import type { QueryClient } from '@tanstack/react-query'
import { ReportRuntimeIssue } from '@/components/workbench/report-runtime-issue'
import { resourceVocabulary } from '@/lib/workbench/method-skill-center'
import { useWorkbench } from '@/lib/workbench/context'
import { usageKey } from '@/lib/workbench/resource-history'
import { readDraft, writeDraft, decideDraft } from '@/lib/workbench/program-drafts'
import { inspectProgram } from '@/lib/workbench/program-inspection'
import {
  reviewTrial,
  approveTrial,
  readTrial,
  stopTrial,
  readCandidate,
} from '@/lib/workbench/program-trials'
import {
  reviewAssistance,
  explanationPermission,
  readAssistance,
  decideAssistance,
  authorizeAssistance,
} from '@/lib/workbench/program-assistance'
import type { TrialReceipt } from '@/lib/program-editor/trials'

export { RequestFailure } from '@/components/common/request-failure'
export { methodSkillCenterKey as receiptPrefix } from '@/lib/workbench/method-skill-center'

export function notifyUsage(client: QueryClient, owner: string) {
  void client.invalidateQueries({ queryKey: usageKey(owner) })
}

function afterReceipt(row: TrialReceipt) {
  return row.event_id && <ReportRuntimeIssue task={row.task_id} event={row.event_id} />
}

export function useEditor() {
  const { user, locale, csrfToken } = useWorkbench()
  return {
    user,
    locale,
    csrfToken,
    workshop: false,
    specialtyScope: [],
    readSpecialties: resourceVocabulary,
    afterReceipt,
    readDraft,
    writeDraft,
    decideDraft,
    inspectProgram,
    reviewTrial,
    approveTrial,
    readTrial,
    stopTrial,
    readCandidate,
    reviewAssistance,
    explanationPermission,
    readAssistance,
    decideAssistance,
    authorizeAssistance,
  }
}
