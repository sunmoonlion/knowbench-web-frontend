import type { ReportedProgram, ScriptUsage } from './contract'

const outcomes = {
  succeeded: ['已完成', 'Completed'],
  failed: ['执行失败', 'Execution failed'],
  not_sent: ['尚未派发', 'Not dispatched'],
  unverified: ['实际执行待核实', 'Execution unverified'],
}

const entries = {
  script_file: ['脚本文件', 'Script file'],
  function: ['函数', 'Function'],
  cli: ['命令行 (CLI)', 'Command line (CLI)'],
}

export function ContainerUsage({ usage, zh }: { usage: ScriptUsage; zh: boolean }) {
  const state = {
    pending: zh ? '退出和用量待核实' : 'Exit and usage unverified',
    ended: zh ? '已确认退出' : 'Exit confirmed',
    not_started: zh ? '已确认未启动' : 'Not started',
  }
  return (
    <>
      {usage.stop_requested && (
        <>
          <dt>{zh ? '停止请求' : 'Stop request'}</dt>
          <dd>{zh ? '已记录' : 'Recorded'}</dd>
        </>
      )}
      <dt>{zh ? '隔离容器' : 'Container'}</dt>
      <dd>{state[usage.container]}</dd>
      {usage.seconds !== null && (
        <>
          <dt>{zh ? '容器用量' : 'Container time'}</dt>
          <dd>
            {usage.seconds}
            {zh ? ' 秒' : ' s'}
          </dd>
        </>
      )}
    </>
  )
}

export function ProgramReceipt({ value, zh }: { value: ReportedProgram; zh: boolean }) {
  const label = zh ? 0 : 1
  return (
    <>
      <dt>{zh ? '程序绑定' : 'Program binding'}</dt>
      <dd>
        v{value.version} ·{' '}
        {value.origin === 'direct' ? (zh ? '本人直调' : 'Direct') : zh ? '方法调用' : 'Method'} ·{' '}
        {entries[value.entry][label]}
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
      {value.usage && <ContainerUsage usage={value.usage} zh={zh} />}
      <dt>{zh ? '调用号' : 'Call ID'}</dt>
      <dd className="min-w-0 break-all">{value.call_id}</dd>
    </>
  )
}
