'use client'

import { useState } from 'react'
import { useLocale } from 'next-intl'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { category, type Category, useRuntimeIssues } from '../api/runtime-issues'

export function ReportRuntimeIssue({ task }: { task: string }) {
  const [open, setOpen] = useState(false)
  const zh = useLocale().startsWith('zh')
  const title = zh ? '报告运行问题' : 'Report a runtime issue'
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        {title}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {zh
              ? '只提交本次委托的步骤和状态。经办人看不到对话或文件，也不能替你批准。'
              : 'Share the step and status only. Staff cannot view conversations, open files, or approve for you.'}
          </DialogDescription>
          {open ? <IssueForm key={task} task={task} zh={zh} /> : null}
        </DialogContent>
      </Dialog>
    </>
  )
}

function IssueForm({ task, zh }: { task: string; zh: boolean }) {
  const { issues, submitIssue } = useRuntimeIssues(task)
  const [kind, setKind] = useState<Category>('progress')
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<{
    operation_id: string
    category: Category
    task_revision: number
  } | null>(null)
  const [message, setMessage] = useState('')
  const names = zh
    ? { progress: '进度没有更新', decision: '待办或审批有疑问', receipt: '操作结果不明确' }
    : {
        progress: 'Progress stalled',
        decision: 'Question about a pending decision',
        receipt: 'Unclear outcome',
      }
  async function submit() {
    if (!issues.data || busy) return
    const body = pending ?? {
      operation_id: crypto.randomUUID(),
      category: kind,
      task_revision: issues.data.task_revision,
    }
    setBusy(true)
    setPending(body)
    try {
      const saved = await submitIssue(body)
      setPending(null)
      setMessage((zh ? '已受理，问题号为 ' : 'Received as ') + saved.issue_id)
    } catch (e) {
      const stale = e && typeof e === 'object' && 'status' in e && e.status === 409
      if (stale) setPending(null)
      setMessage(
        stale
          ? zh
            ? '进度已更新，请核对后再提交。'
            : 'Review the updated task before reporting.'
          : zh
            ? '未确认受理结果，请先查看原记录。重试沿用原提交号。'
            : 'Check existing reports first. Retry uses the original request.',
      )
    } finally {
      await issues.refetch()
      setBusy(false)
    }
  }
  if (issues.isError)
    return (
      <div role="alert">
        {zh ? '暂时查不到原报告。' : 'Reports unavailable.'}
        <Button variant="link" onClick={() => void issues.refetch()}>
          {zh ? '重查' : 'Retry'}
        </Button>
      </div>
    )
  if (!issues.data) return <p role="status">{zh ? '正在核对原委托…' : 'Checking task…'}</p>
  return (
    <>
      <label className="grid gap-2 text-sm">
        {zh ? '遇到的问题' : 'Issue'}
        <select
          className="bg-background rounded-md border p-2"
          value={kind}
          disabled={busy || !!pending}
          onChange={(e) => setKind(category.parse(e.target.value))}
        >
          {category.options.map((c) => (
            <option key={c} value={c}>
              {names[c]}
            </option>
          ))}
        </select>
      </label>
      <Button disabled={busy || issues.isFetching} onClick={() => void submit()}>
        {pending ? (zh ? '按原号重试' : 'Retry original') : zh ? '提交问题' : 'Submit issue'}
      </Button>
      {message ? (
        <p role="status" className="text-sm break-all">
          {message}
        </p>
      ) : null}
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium">{zh ? '本次委托的报告' : 'Reports on this task'}</h3>
        <Button variant="link" disabled={busy} onClick={() => void issues.refetch()}>
          {zh ? '刷新' : 'Refresh'}
        </Button>
      </div>
      {!issues.data.items.length ? (
        <p className="text-muted-foreground text-sm">{zh ? '还没有报告。' : 'No reports yet.'}</p>
      ) : null}
      {issues.data.items.map((i) => (
        <article key={i.issue_id} className="border-t pt-2 text-sm">
          <div className="flex justify-between gap-2">
            <span>{names[i.category]}</span>
            <strong>
              {i.claimed ? (zh ? '已接手' : 'Assigned') : zh ? '待领取' : 'Waiting for staff'}
            </strong>
          </div>
          <p className="text-muted-foreground text-xs break-all">{i.issue_id}</p>
        </article>
      ))}
    </>
  )
}
