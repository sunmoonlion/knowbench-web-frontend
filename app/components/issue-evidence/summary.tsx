import type { ExecutionSummary } from './contract'
import { ProgramReceipt } from './program-receipt'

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
export function Summary({ value, zh }: { value: ExecutionSummary; zh: boolean }) {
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
      {value.program && <ProgramReceipt value={value.program} zh={zh} />}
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
          {selected.operation && selected.operation !== value.program?.result && (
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
