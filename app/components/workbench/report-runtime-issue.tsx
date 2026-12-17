'use client'

import { ApprovalTimeline } from './approval-timeline'
import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import Link from 'next/link'
import { useLocale } from 'next-intl'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { useWorkbench } from '@/lib/workbench/context'
import { WorkbenchError } from '@/lib/workbench/http'
import { commissionRoute, conversationRoute } from '@/lib/workbench/routes'
import {
  category,
  readPreview,
  readIssue,
  myReports,
  submitReport,
  recoverIssue,
  submitAnswer,
  type ExecutionSummary,
  type Source,
  type Category,
  type Status,
  type ReportItem,
} from '@/lib/workbench/runtime-issues'

const summaryTerms = {
  program: ['程序直调', 'Program'],
  interactor: ['交互者', 'Interactor'],
  planner: ['规划者', 'Planner'],
  executor: ['执行者', 'Executor'],
  reviewer: ['复核者', 'Reviewer'],
  synthesizer: ['综合者', 'Synthesizer'],
  coordinator: ['协调者', 'Coordinator'],
  blind: ['盲审', 'Blind review'],
  comparison: ['封存后对照', 'Comparison'],
  review: ['复核', 'Review'],
  revision: ['返修', 'Revision'],
  matched: ['与预选相符', 'Matches plan'],
  different: ['与预选不同', 'Differs from plan'],
  conflict: ['回报不一致', 'Conflicting reports'],
  unknown: ['待核', 'Unverified'],
  not_required: ['无需模型', 'No model required'],
  verified: ['已核实', 'Verified'],
  reported: ['有记录', 'Recorded'],
  original: ['本单原参与者', 'Original participant'],
  separate: ['本单另行指派的参与者', 'Separately assigned participant'],
  unverified: ['待核实', 'Unverified'],
  awaiting_approval: ['待审批', 'Awaiting approval'],
  pending_dispatch: ['已批准，等待派发', 'Approved, awaiting dispatch'],
  not_dispatched: ['已批准，未执行', 'Approved, not dispatched'],
  dispatching: ['派发中', 'Dispatching'],
  succeeded: ['调用成功', 'Succeeded'],
  failed: ['调用失败', 'Failed'],
  declined: ['已拒绝', 'Declined'],
  cancelled: ['已取消', 'Cancelled'],
  expired: ['已过期', 'Expired'],
}
function Summary({ value, zh }: { value: ExecutionSummary; zh: boolean }) {
  const text = (key: keyof typeof summaryTerms) => summaryTerms[key][zh ? 0 : 1]
  const selected = value.selected
  const comparison = {
    different: ['模型家族不同', 'Different model families'],
    same: ['模型家族相同', 'Same model family'],
    model_changed: ['回报与约定不符', 'Reported model differs from plan'],
    unverified: ['待核实', 'Unverified'],
  }
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm wrap-anywhere">
      {value.file && (
        <>
          <dt>{zh ? '文件改动来源' : 'File change source'}</dt>
          <dd>
            {value.file.target === 'sandbox'
              ? zh
                ? '原沙箱回合'
                : 'Original sandbox turn'
              : zh
                ? '所选执行尝试'
                : 'Selected attempt'}
          </dd>
          <dt>{zh ? '执行器回报' : 'Executor report'}</dt>
          <dd>
            {
              {
                completed: zh ? '改动已完成' : 'Change completed',
                declined: zh ? '改动请求被拒绝' : 'Change declined',
                failed: zh ? '改动失败' : 'Change failed',
              }[value.file.outcome]
            }
          </dd>
          <dt>{zh ? '内容版本' : 'Content versions'}</dt>
          <dd>
            {
              {
                created: zh ? '新增，已核新版本' : 'New version verified',
                changed: zh ? '已核修改前后版本' : 'Before and after versions verified',
                deleted: zh ? '删除，已核原版本' : 'Deletion with original version verified',
                unverified: zh ? '前后版本待核' : 'Versions unverified',
              }[value.file.versions]
            }
          </dd>
          <dd className="text-muted-foreground col-span-2">
            {zh
              ? '设备落盘回执待核。请在原设备确认文件，结果未明时不要重复写入。'
              : 'Device write receipt unverified. Check the original device before considering another write.'}
          </dd>
        </>
      )}
      {selected && (
        <>
          <dt>{zh ? '所选尝试' : 'Selected attempt'}</dt>
          <dd>
            {zh ? '第 ' + selected.number + ' 次' : 'Attempt ' + selected.number} ·{' '}
            <time dateTime={selected.opened_at}>
              {new Date(selected.opened_at).toLocaleString(zh ? 'zh-CN' : 'en')}
            </time>
          </dd>
          {selected.member && (
            <>
              <dt>{zh ? '本步派工' : 'Assignment'}</dt>
              <dd>{text(selected.member)}</dd>
            </>
          )}
          {selected.isolation && (
            <>
              <dt>{zh ? '执行隔离' : 'Isolation'}</dt>
              <dd>{text(selected.isolation)}</dd>
            </>
          )}
          {selected.comparison && (
            <>
              <dt>{zh ? '家族对照' : 'Family check'}</dt>
              <dd>{comparison[selected.comparison][zh ? 0 : 1]}</dd>
            </>
          )}
          {selected.operation && (
            <>
              <dt>{zh ? '调用结果' : 'Operation'}</dt>
              <dd>{text(selected.operation)}</dd>
            </>
          )}
        </>
      )}
      <dt>{zh ? '职责' : 'Duty'}</dt>
      <dd>
        {text(value.duty)}
        {value.role_version && ' v' + value.role_version}
        {value.phase && ' · ' + text(value.phase)}
      </dd>
      {value.definition_version && (
        <>
          <dt>{zh ? '默认定义' : 'Default agent'}</dt>
          <dd>v{value.definition_version}</dd>
        </>
      )}
      <dt>{zh ? '模型回报' : 'Model report'}</dt>
      <dd>{text(value.model)}</dd>
      <dt>{zh ? '模型家族' : 'Model family'}</dt>
      <dd>{text(value.family)}</dd>
      <dt>{zh ? '实际操作' : 'Recorded actions'}</dt>
      <dd>{text(value.operations)}</dd>
      <dt>{zh ? '预算扣减' : 'Budget debit'}</dt>
      <dd>{text(value.debit)}</dd>
    </dl>
  )
}

const field = 'w-full min-w-0 rounded-md border bg-background p-2 text-sm'
const labels: Record<string, [string, string]> = {
  decision: ['待办或审批有疑问', 'Decision needs review'],
  receipt: ['操作结果不明确', 'Unclear outcome'],
  progress: ['进度没有更新', 'Progress stalled'],
  ask: ['请补充说明', 'Information requested'],
  answer: ['已收到补充说明，待核对', 'Reply received for review'],
  withdraw: ['已撤回补证请求', 'Request withdrawn'],
  finding: ['核对结果', 'Findings'],
  cancel: ['本人已停止本项核对', 'Owner stopped this check'],
  decline: ['工作台未接办，回服务单继续', 'Declined. Follow up in My services'],
  close: ['已办结', 'Closed'],
  accepted: ['已受理，等待启动', 'Accepted, waiting to start'],
  started: ['已启动', 'Started'],
  finished: ['已结束', 'Finished'],
  unconfirmed: ['受理未明', 'Acceptance unknown'],
  device_hold: [
    '等待原电脑连接和项目目录授权，原提交已保留',
    'Waiting for Link and folder access on the original computer. Your request is saved.',
  ],
  project_hold: [
    '项目正由其他委托使用，保留原提交',
    'Project in use by another task. Submission retained.',
  ],
  version_hold: [
    '原版本暂不可用，保留原提交等待兼容版本',
    'Waiting for a compatible version under the original submission',
  ],
  verification_required: ['执行结果待核', 'Needs verification'],
  cancelled: ['已取消', 'Cancelled'],
  running: ['运行中', 'Running'],
  waiting: ['等待处理', 'Waiting'],
  received: ['已收到', 'Received'],
  failed: ['执行失败', 'Failed'],
  succeeded: ['已完成', 'Completed'],
  queued: ['排队中', 'Queued'],
  status: ['状态', 'Status'],
  observed_at: ['记录时间', 'Observed'],
  task_revision: ['委托修订', 'Revision'],
  step: ['步骤序号', 'Step'],
  message: ['原消息已记录', 'Message recorded'],
  dispatch: ['派发', 'Dispatch'],
  usage: ['用量', 'Usage'],
  acknowledged: ['宿主已接收', 'Host receipt'],
  unknown: ['待核对', 'Unknown'],
  yes: ['是', 'Yes'],
  reported: ['有记录', 'Reported'],
  ready: ['待派发', 'Not dispatched'],
  sent: ['已派发', 'Dispatched'],
  confirmed: ['已确认', 'Confirmed'],
  check: ['待核实', 'Needs verification'],
}
const label = (v: string, zh: boolean) => labels[v.toLowerCase()]?.[zh ? 0 : 1] ?? v
const date = (v: string, zh: boolean) => new Date(v).toLocaleString(zh ? 'zh-CN' : 'en')
function stored(key: string) {
  try {
    return key ? (sessionStorage.getItem(key) ?? '') : ''
  } catch {
    return ''
  }
}
function keep(key: string, value: string) {
  if (!key) return
  try {
    if (value) sessionStorage.setItem(key, value)
    else sessionStorage.removeItem(key)
  } catch {
    /* Storage may be disabled. */
  }
}
function useDraft(slot: string) {
  const [value, set] = useState(() => stored(slot))
  return [
    value,
    (v: string) => {
      set(v)
      keep(slot, v)
    },
  ] as const
}
function problem(e: unknown, zh: boolean) {
  if (e instanceof WorkbenchError) {
    if (e.status === 422)
      return zh
        ? '请仅填写简短说明，移除路径、账号、联系方式或凭据。'
        : 'Remove paths, account details, contact information and credentials.'
    if ([409, 403, 404].includes(e.status ?? 0))
      return zh
        ? '状态或权限已变化，请核对原记录。未提交的文字保留在本页。'
        : 'Access or status changed. Check the record. Your draft is retained.'
  }
  return zh ? '尚未确认接收，请先查原记录。' : 'Receipt unconfirmed. Check the original record.'
}
function List({
  items,
  zh,
  show,
}: {
  items: ReportItem[]
  zh: boolean
  show: (id: string) => void
}) {
  return (
    <div className="grid gap-2">
      {!items.length ? (
        <p className="text-muted-foreground">{zh ? '还没有报告。' : 'No reports yet.'}</p>
      ) : null}
      {items.map((r) => (
        <button
          type="button"
          key={r.issue_id}
          className="hover:bg-muted rounded-lg border p-3 text-start"
          onClick={() => show(r.issue_id)}
        >
          <span className="flex justify-between gap-2">
            <strong>{label(r.category, zh)}</strong>
            <span>{zh ? '查看进度' : 'View progress'} →</span>
          </span>
          <span className="text-muted-foreground block text-xs">{date(r.received_at, zh)}</span>
          <span className="block text-xs break-all">{r.issue_id}</span>
        </button>
      ))}
    </div>
  )
}
function NewReport({
  source,
  zh,
  slot,
  show,
}: {
  source: Source
  zh: boolean
  slot: string
  show: (id: string) => void
}) {
  const { csrfToken } = useWorkbench()
  const [kind, setKind] = useState<Category>('progress')
  const [shared, share] = useState<string | null>(null)
  const [note, write] = useDraft(slot)
  const opKey = slot ? slot + ':pending' : ''
  const [operation, pending] = useState(() => stored(opKey))
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const [review, confirm] = useState<string | null>(null)
  const view = useQuery({
    queryKey: ['workbench', 'issue-preview', slot, source],
    queryFn: () => readPreview(source),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  })
  const remember = (v: string) => {
    pending(v)
    keep(opKey, v)
  }
  function success(id: string) {
    remember('')
    write('')
    show(id)
  }
  async function submit() {
    if (busy || !view.data) return
    wait(true)
    fail('')
    try {
      if (operation) {
        try {
          success((await recoverIssue(operation)).issue_id)
        } catch (e) {
          if (e instanceof WorkbenchError && e.status === 404) {
            remember('')
            confirm(null)
            await view.refetch()
          }
          throw e
        }
        return
      }
      if (review !== view.data.snapshot) {
        confirm(view.data.snapshot)
        return
      }
      const op = crypto.randomUUID()
      remember(op)
      try {
        success(
          (
            await submitReport(csrfToken, source, {
              operation_id: op,
              category: kind,
              snapshot: review,
              ...(shared === review && view.data.execution ? { include_execution: true } : {}),
              explanation: note.trim() || null,
            })
          ).issue_id,
        )
      } catch (e) {
        if (e instanceof WorkbenchError && [409, 403, 422, 404].includes(e.status ?? 0)) {
          remember('')
          confirm(null)
          await view.refetch()
        } else {
          const receipt = await recoverIssue(op).catch(() => null)
          if (receipt) {
            success(receipt.issue_id)
            return
          }
        }
        throw e
      }
    } catch (e) {
      fail(problem(e, zh))
    } finally {
      wait(false)
    }
  }
  if (view.isError || !view.data)
    return <Check zh={zh} failed={view.isError} retry={() => void view.refetch()} />
  const readonly = busy || !!operation || review !== null
  return (
    <>
      <div className="grid gap-1 rounded-lg border p-3">
        <strong>{label(view.data.status, zh)}</strong>
        <span className="break-all">
          {source.task ? (zh ? '委托号' : 'Task') : zh ? '原提交号' : 'Request'} ·{' '}
          {source.task ?? source.request}
        </span>
        <span>
          {view.data.observed_at
            ? date(view.data.observed_at, zh)
            : zh
              ? '原受理时间待核实'
              : 'Receipt time unknown'}
        </span>
      </div>
      <label>
        {zh ? '遇到的问题' : 'Issue'}
        <select
          className={field}
          disabled={readonly}
          value={kind}
          onChange={(e) => {
            share(null)
            setKind(category.parse(e.target.value))
          }}
        >
          {category.options.map((c) => (
            <option key={c} value={c}>
              {label(c, zh)}
            </option>
          ))}
        </select>
      </label>
      {view.data.execution &&
      !view.data.items.some((item) => item.category === kind) &&
      (!review || shared === review) ? (
        <section className="grid gap-2 rounded-lg border p-3">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={shared === view.data.snapshot}
              disabled={readonly}
              onChange={(e) => share(e.target.checked ? view.data.snapshot : null)}
            />
            {zh
              ? '向本问题获派经办人附送以下执行摘要'
              : 'Include this summary for the assigned issue handler'}
          </label>
          <Summary value={view.data.execution} zh={zh} />
          {view.data.execution.approvals && (
            <>
              <p className="text-sm">
                {zh
                  ? '附送后，经办人可以核对下列请求的状态及后续回执。其他请求不在分享范围内。'
                  : 'Sharing lets the assigned handler check the status and later receipts of only the requests below.'}
              </p>
              <ApprovalTimeline items={view.data.execution.approvals} zh={zh} />
            </>
          )}
          <p className="text-muted-foreground">
            {zh
              ? '不含模型名、工具名、金额或正文。'
              : 'Excludes model and tool names, amounts and content.'}
          </p>
        </section>
      ) : null}
      <label>
        {zh ? '补充说明（选填）' : 'Additional details (optional)'}
        <textarea
          maxLength={360}
          rows={3}
          className={field}
          value={note}
          readOnly={readonly}
          onChange={(e) => write(e.target.value)}
        />
      </label>
      {review ? (
        <p>
          {zh
            ? '请确认以上提交内容。获派经办人可查看本问题的定位、状态和你选定的内容。'
            : 'Confirm the content above. Assigned staff can see the reference, status and selected details.'}
        </p>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      <div className="flex gap-2">
        <Button disabled={busy || view.isFetching} onClick={() => void submit()}>
          {operation
            ? zh
              ? '查原提交'
              : 'Check receipt'
            : review
              ? zh
                ? '确认提交'
                : 'Confirm submission'
              : zh
                ? '预览报告'
                : 'Preview report'}
        </Button>
        {review && !operation ? (
          <Button variant="outline" disabled={busy} onClick={() => confirm(null)}>
            {zh ? '返回修改' : 'Edit'}
          </Button>
        ) : null}
      </div>
      <h3 className="font-medium">{zh ? '原报告' : 'Previous reports'}</h3>
      <List items={view.data.items} zh={zh} show={show} />
    </>
  )
}
function Check({ zh, failed, retry }: { zh: boolean; failed: boolean; retry: () => void }) {
  return failed ? (
    <Button variant="outline" onClick={retry}>
      {zh ? '重新核对原记录' : 'Retry original record'}
    </Button>
  ) : (
    <p role="status">{zh ? '正在核对…' : 'Checking…'}</p>
  )
}

function ReplyForm({
  row,
  zh,
  slot,
  refresh,
}: {
  row: Status
  zh: boolean
  slot: string
  refresh: () => Promise<unknown>
}) {
  const { csrfToken } = useWorkbench()
  const [note, write] = useDraft(slot)
  const [choice, choose] = useState('note')
  const [review, confirm] = useState<number | null>(null)
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const ask = row.feedback.find((x) => x.action === 'ask' && x.evidence_id === row.pending)
  if (!ask || !row.available || row.closed) return null
  async function answer() {
    if (busy || !note.trim() || !ask) return
    if (review !== row.revision) {
      confirm(row.revision)
      return
    }
    wait(true)
    fail('')
    try {
      // Recheck the receiving assignment, request and revision before sending any text.
      const current = await readIssue(row.issue_id)
      if (
        current.pending !== row.pending ||
        current.revision !== review ||
        !current.available ||
        current.closed
      )
        throw new WorkbenchError('changed', 409)
      await submitAnswer(csrfToken, row, {
        operation_id: crypto.randomUUID(),
        message: note.trim(),
        piece: choice === 'piece' ? ask.piece : null,
        unavailable: choice === 'none',
      })
      write('')
    } catch (e) {
      fail(problem(e, zh))
    } finally {
      await refresh()
      wait(false)
    }
  }
  return (
    <div className="grid gap-3 rounded-lg border p-3">
      <strong>{zh ? '补充说明' : 'Respond to request'}</strong>
      <span>
        {zh
          ? '仅限当前分派的经办人查看。改派后如需再次提供，须重新确认。'
          : 'Only the current assignee can read your reply. Reassignment requires fresh consent.'}
      </span>
      <label>
        {zh ? '提供内容' : 'Share'}
        <select
          className={field}
          value={choice}
          disabled={busy || review !== null}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="note">{zh ? '仅说明' : 'Note only'}</option>
          {row.preview && ask.piece ? (
            <option value="piece">{zh ? '说明及所选回执片段' : 'Note and receipt fragment'}</option>
          ) : null}
          <option value="none">{zh ? '无法提供，说明原因' : 'Unavailable, explain why'}</option>
        </select>
      </label>
      {row.preview && choice === 'piece' ? (
        <div className="bg-muted rounded-md p-2">
          {Object.entries(row.preview).map(([k, v]) => (
            <div key={k}>
              {label(k, zh)} · {k === 'observed_at' ? date(v, zh) : label(v, zh)}
            </div>
          ))}
        </div>
      ) : null}
      <label>
        {zh ? '说明或原因' : 'Explanation'}
        <textarea
          className={field}
          value={note}
          readOnly={busy || review !== null}
          maxLength={360}
          onChange={(e) => write(e.target.value)}
        />
      </label>
      {error ? <p role="alert">{error}</p> : null}
      <div className="flex gap-2">
        <Button disabled={busy || !note.trim()} onClick={() => void answer()}>
          {review === row.revision
            ? zh
              ? '确认补充'
              : 'Send reply'
            : zh
              ? '预览补充'
              : 'Preview reply'}
        </Button>
        {review !== null ? (
          <Button variant="outline" disabled={busy} onClick={() => confirm(null)}>
            {zh ? '返回修改' : 'Edit'}
          </Button>
        ) : null}
      </div>
    </div>
  )
}

function PreviousReply({
  slot,
  receipt,
  zh,
}: {
  slot: string
  receipt: string | null
  zh: boolean
}) {
  const [note] = useState(() => stored(slot))
  const acknowledged = !!note && note.trim() === receipt
  useEffect(() => {
    if (acknowledged && stored(slot) === note) keep(slot, '')
  }, [acknowledged, note, slot])
  if (!note || acknowledged) return null
  return (
    <label>
      {zh ? '上次补证的本地草稿（不会传送）' : 'Previous draft (local only)'}
      <textarea readOnly className={field} value={note} />
    </label>
  )
}

export function OpenReport({ id }: { id: string }) {
  const { user, locale } = useWorkbench()
  const zh = locale === 'zh-CN'
  if (!user?.actorId || !z.uuid().safeParse(id).success)
    return (
      <p role="alert" className="p-4">
        {zh ? '无法核对原报告' : 'Unable to verify the report'}
      </p>
    )
  return (
    <section className="grid min-h-0 min-w-0 content-start gap-3 overflow-y-auto p-4 text-sm [overflow-wrap:anywhere]">
      <h2 className="font-semibold">{zh ? '我的报告' : 'My report'}</h2>
      <Detail
        id={id}
        key={user.actorId + ':' + id}
        zh={zh}
        slot={'workbench:draft:' + user.actorId + ':issue'}
      />
    </section>
  )
}

function Detail({ id, zh, slot }: { id: string; zh: boolean; slot: string }) {
  const { locale } = useWorkbench()
  const query = useQuery({
    queryKey: ['workbench', 'issue', slot, id],
    queryFn: () => readIssue(id),
    gcTime: 0,
    retry: false,
    refetchInterval: (q) => (q.state.data?.closed ? false : 17000),
  })
  if (!query.data || query.isError)
    return <Check zh={zh} failed={query.isError} retry={() => void query.refetch()} />
  const row = query.data
  const origin = row.origin
  const replySlot = (evidence: string) => (slot ? slot + ':reply:' + id + ':' + evidence : '')
  const replies = new Map(
    row.feedback.filter((e) => e.action === 'answer').map((e) => [e.evidence_id, e.message]),
  )
  const path =
    origin &&
    (origin.kind === 'expert' && origin.task_id
      ? origin.commission_id &&
        origin.project_id &&
        commissionRoute(locale, {
          id: origin.commission_id,
          session_id: origin.session_id,
          project_id: origin.project_id,
        }) +
          '&report=' +
          encodeURIComponent(id)
      : conversationRoute(locale, {
          id: origin.session_id,
          kind: origin.kind,
          project_id: origin.project_id,
        }) + (origin.request_id ? '#turn-' + encodeURIComponent(origin.request_id) : ''))
  return (
    <>
      <span className="break-all">
        {zh ? '问题号' : 'Issue'} · {id}
      </span>
      <div className="flex items-center justify-between">
        <strong>
          {row.closed
            ? zh
              ? '已办结'
              : 'Closed'
            : row.pending
              ? zh
                ? '请补充说明'
                : 'Reply requested'
              : zh
                ? '已受理'
                : 'Received'}
        </strong>
        <Button variant="link" disabled={query.isFetching} onClick={() => void query.refetch()}>
          {zh ? '刷新进度' : 'Refresh'}
        </Button>
      </div>
      {row.feedback.map((n) => (
        <article className="grid gap-1 border-l-2 pl-3" key={n.revision}>
          <div>
            {label(n.action, zh)} · {date(n.at, zh)}
          </div>
          <p className="break-words">{n.message}</p>
          {n.next_step ? (
            <p className="text-muted-foreground">
              {zh ? '下一步' : 'Next'} · {n.next_step}
            </p>
          ) : null}
        </article>
      ))}
      {row.available ? null : (
        <p>
          {zh
            ? '原工作不可访问，只保留可见结论。'
            : 'The original work is unavailable. Only permitted outcomes remain.'}
        </p>
      )}
      {row.feedback.map((e) =>
        e.action === 'ask' && e.evidence_id && e.evidence_id !== row.pending ? (
          <PreviousReply
            key={e.evidence_id}
            slot={replySlot(e.evidence_id)}
            zh={zh}
            receipt={replies.get(e.evidence_id) ?? null}
          />
        ) : null,
      )}
      <ReplyForm
        key={row.pending ?? 'readonly'}
        row={row}
        zh={zh}
        slot={row.pending ? replySlot(row.pending) : ''}
        refresh={query.refetch}
      />
      {path ? (
        <Link className="inline-flex min-h-11 items-center underline" href={path}>
          {origin?.commission_id && origin.step
            ? zh
              ? `回到报告时的第 ${origin.step.number} 步`
              : `Return to reported step ${origin.step.number}`
            : zh
              ? '回到原处'
              : 'Return to work'}
        </Link>
      ) : null}
    </>
  )
}
function AllReports({ zh, show }: { zh: boolean; show: (id: string) => void }) {
  const { user } = useWorkbench()
  const [pages, go] = useState<string[]>([])
  const after = pages.at(-1) ?? null
  const list = useQuery({
    queryKey: ['workbench', 'my-issues', user?.actorId, after],
    queryFn: () => myReports(after),
    gcTime: 0,
    retry: false,
  })
  if (list.isError || !list.data)
    return <Check zh={zh} failed={list.isError} retry={() => void list.refetch()} />
  const next = list.data.after
  return (
    <>
      <List items={list.data.items} show={show} zh={zh} />
      <div className="flex gap-2">
        {after ? (
          <Button variant="outline" onClick={() => go(pages.slice(0, -1))}>
            {zh ? '上一页' : 'Previous'}
          </Button>
        ) : null}
        {next ? (
          <Button variant="outline" onClick={() => go([...pages, next])}>
            {zh ? '下一页' : 'Next'}
          </Button>
        ) : null}
      </div>
    </>
  )
}
function Reports({ source, zh }: { source: Source; zh: boolean }) {
  const { user } = useWorkbench()
  const slot = user?.actorId
    ? 'workbench:draft:' +
      user.actorId +
      ':issue:' +
      (source.task ?? source.request ?? 'mine') +
      (source.event ? ':event:' + source.event : '') +
      (source.file ? ':file:' + source.file.event + ':' + String(source.file.index) : '')
    : ''
  const [id, show] = useState('')
  return (
    <div key={slot} className="grid min-w-0 gap-3 text-sm">
      {id ? (
        <>
          <Button className="justify-self-start" variant="outline" onClick={() => show('')}>
            {zh ? '返回列表' : 'Back to reports'}
          </Button>
          <Detail
            key={id}
            id={id}
            zh={zh}
            slot={user?.actorId ? 'workbench:draft:' + user.actorId + ':issue' : ''}
          />
        </>
      ) : source.request || source.task ? (
        <NewReport source={source} zh={zh} slot={slot} show={show} />
      ) : (
        <AllReports zh={zh} show={show} />
      )}
    </div>
  )
}
export function ReportRuntimeIssue(source: Source) {
  const zh = useLocale().startsWith('zh')
  const [open, set] = useState(false)
  if (source.request !== undefined && !z.uuid().safeParse(source.request).success) return null
  if (source.event && (!source.task || source.request || !z.uuid().safeParse(source.event).success))
    return null
  if (
    source.file &&
    (!z.uuid().safeParse(source.file.event).success ||
      !Number.isSafeInteger(source.file.index) ||
      source.file.index < 0 ||
      (!source.request && !source.event))
  )
    return null
  const title = source.event
    ? zh
      ? '报告这次尝试'
      : 'Report this attempt'
    : source.task
      ? zh
        ? '报告运行问题'
        : 'Report a runtime issue'
      : source.request
        ? zh
          ? '报告问题'
          : 'Report issue'
        : zh
          ? '我的报告'
          : 'My reports'
  return (
    <>
      <Button
        type="button"
        variant={source.task ? 'outline' : 'link'}
        size="sm"
        className={source.task ? '' : 'text-muted-foreground h-auto px-0 text-xs'}
        onClick={() => set(true)}
      >
        {title}
      </Button>
      <Dialog open={open} onOpenChange={set}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {zh
              ? '提交定位、时间、状态和你确认的内容。请勿填写账号、凭据或正文。报告不会停止工作，经办人不能代为审批。'
              : 'Only the reference, time, status and confirmed details are shared. Omit private details. Reporting cannot stop work or grant approval.'}
          </DialogDescription>
          {open ? <Reports source={source} zh={zh} /> : null}
          <Button variant="outline" onClick={() => set(false)}>
            {zh ? '关闭并保留草稿' : 'Close and keep draft'}
          </Button>
        </DialogContent>
      </Dialog>
    </>
  )
}
