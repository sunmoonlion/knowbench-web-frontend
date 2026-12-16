import type { Machine, Project } from '@/contracts/workbench-v2'

export function linkOnline(machine: Machine | null | undefined) {
  return machine?.status === 'online' && !!machine.device_id?.trim()
}

// A later machine list supersedes the project's snapshot, even when the device was removed.
export function projectOnline(
  project: Pick<Project, 'environment_id' | 'online'>,
  machines: Machine[] | undefined,
) {
  if (!project.environment_id) return false
  if (!machines) return project.online
  return machines.some((m) => m.id === project.environment_id && linkOnline(m))
}
