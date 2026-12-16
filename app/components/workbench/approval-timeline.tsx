import type { ApprovalStatus } from '@/lib/workbench/runtime-issues'

const terms = {
  business: ['业务审批', 'Business approval'],
  codex: ['Codex 执行许可', 'Codex permission'],
  unverified: ['待核实', 'Unverified'],
  pending: ['待决定', 'Pending'],
  approved: ['已同意', 'Approved'],
  declined: ['已拒绝', 'Declined'],
  expired: ['已过期', 'Expired'],
  cancelled: ['已取消', 'Cancelled'],
  waiting: ['等待处理', 'Waiting'],
  unsent: ['未派发', 'Not dispatched'],
  in_flight: ['派发中', 'Dispatch in progress'],
  completed: ['已完成', 'Completed'],
  failed: ['失败', 'Failed'],
  unknown: ['结果待核', 'Outcome unknown'],
  recorded: ['有授权记录', 'Grant recorded'],
  changed: ['依据已变更', 'Basis changed'],
  withdrawn: ['已撤回', 'Withdrawn'],
  ended: ['已结束', 'Ended'],
  paused: ['已暂停', 'Paused'],
} as const

export function ApprovalTimeline({ items, zh }: { items: ApprovalStatus[]; zh: boolean }) {
  const label = (key: keyof typeof terms) => terms[key][zh ? 0 : 1]
  const time = (at: string) => (
    <time dateTime={at}>{new Date(at).toLocaleString(zh ? 'zh-CN' : 'en')}</time>
  )
  return (
    <ol className="grid min-w-0 gap-2 text-sm wrap-anywhere">
      {items.map((item, index) => (
        <li className="grid gap-1 rounded-md border p-3" key={index}>
          <h4 className="font-medium">
            {index + 1} · {label(item.kind)}
          </h4>
          <dl className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-2 gap-y-1">
            <dt>{zh ? '发起请求' : 'Requested'}</dt>
            <dd>{time(item.requested_at)}</dd>
            <dt>{zh ? '决定' : 'Decision'}</dt>
            <dd>
              {label(item.decision)}
              {item.decided_at && <> · {time(item.decided_at)}</>}
            </dd>
            <dt>
              {zh
                ? item.kind === 'codex'
                  ? '开始答复'
                  : '开始派发'
                : item.kind === 'codex'
                  ? 'Reply started'
                  : 'Dispatch started'}
            </dt>
            <dd>{item.started_at ? time(item.started_at) : zh ? '暂无记录' : 'No record'}</dd>
            {item.kind === 'codex' && (
              <>
                <dt>{zh ? '答复已发' : 'Reply sent'}</dt>
                <dd>{item.sent_at ? time(item.sent_at) : zh ? '暂无记录' : 'No record'}</dd>
              </>
            )}
            <dt>{zh ? '执行结果' : 'Outcome'}</dt>
            <dd>
              {label(item.result)}
              {item.received_at && <> · {time(item.received_at)}</>}
            </dd>
            <dt>{zh ? '授权核查' : 'Access check'}</dt>
            <dd>
              {label(item.access)}
              {item.withdrawn_at && <> · {time(item.withdrawn_at)}</>}
            </dd>
          </dl>
        </li>
      ))}
    </ol>
  )
}
