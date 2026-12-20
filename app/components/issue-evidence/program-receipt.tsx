import type { ReportedProgram } from './contract'

const outcomes = {
  succeeded: ['已完成', 'Completed'],
  failed: ['执行失败', 'Execution failed'],
  not_sent: ['尚未派发', 'Not dispatched'],
  unverified: ['实际执行待核实', 'Execution unverified'],
}

export function ProgramReceipt({ value, zh }: { value: ReportedProgram; zh: boolean }) {
  const label = zh ? 0 : 1
  return (
    <>
      <dt>{zh ? '程序绑定' : 'Program binding'}</dt>
      <dd>
        v{value.version} ·{' '}
        {value.origin === 'direct' ? (zh ? '本人直调' : 'Direct') : zh ? '方法调用' : 'Method'} ·{' '}
        {zh ? '脚本文件' : 'Script file'}
      </dd>
      <dt>{zh ? '实际执行' : 'Actual run'}</dt>
      <dd>
        {value.python && (
          <>
            v{value.version} · Python {value.python} ·{' '}
          </>
        )}
        {outcomes[value.result][label]}
      </dd>
      <dt>{zh ? '调用号' : 'Call ID'}</dt>
      <dd className="min-w-0 break-all">{value.call_id}</dd>
    </>
  )
}
