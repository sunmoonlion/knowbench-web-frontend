import { acceptedSchema, type RunControl } from '@/contracts/workbench-v2'
import { seg, sendJson } from './http'

export type StopRequest = Pick<RunControl, 'revision' | 'snapshot'> & {
  operation_id: string
  action: 'cancel'
}
export type ScheduleRequest = Omit<StopRequest, 'action'> & { action: 'pause' | 'resume' }

export function controlCommission(
  task: string,
  body: ScheduleRequest | StopRequest,
  csrfToken: string,
) {
  return sendJson(
    acceptedSchema.refine(
      (row) =>
        row.operation_id === body.operation_id &&
        row.task_id === task &&
        row.control_revision === body.revision + 1 &&
        (body.action === 'cancel'
          ? row.state === 'CANCELLED'
          : row.action === body.action && row.paused === (body.action === 'pause')),
    ),
    `/api/workbench/tasks/${seg(task)}/control`,
    { csrfToken, body },
  )
}
