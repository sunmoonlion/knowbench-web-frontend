'use client'

import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import type { NativeSubject, PermissionScope } from '@/contracts/native-approval'
import { permissionLines } from '@/lib/workbench/timeline'

export function PermissionDetails({ scope }: { scope: PermissionScope }) {
  const t = useTranslations('nativeApproval')
  const op = scope.operation
  return (
    <div className="mt-2 space-y-1 text-[13px] [overflow-wrap:anywhere]">
      <p className="font-medium">
        {scope.task_title} · {t('step', { n: scope.step_number, title: scope.step_title })}
      </p>
      <p>
        {scope.actor} · {scope.environment_name}
      </p>
      <p className="font-mono">{scope.root}</p>
      {'command' in op ? (
        <>
          <pre dir="ltr" className="whitespace-pre-wrap">
            {op.command}
          </pre>
          <p>
            {t('cwd')} <code>{op.cwd}</code>
          </p>
        </>
      ) : (
        op.files.map((row) => (
          <p key={row.path}>
            {t(row.type)} <code>{row.path}</code>
          </p>
        ))
      )}
      <p className="text-muted-foreground">{t('until')}</p>
    </div>
  )
}

export function NativeRequest({
  subject,
  confirm,
  disabled,
}: {
  subject: NativeSubject
  confirm?: (digest: string) => void
  disabled: boolean
}) {
  const t = useTranslations('nativeApproval')
  const tr = useTranslations('work.approval')
  const scope = subject.task_permission
  const kind = subject.registry_action
  const env = subject.environment_name || subject.environmentId
  return (
    <div className="mt-2 space-y-2 text-[13px] [overflow-wrap:anywhere]">
      <p className="font-medium">
        {t(kind)} · {kind === 'permissions' ? t('turn') : t('once')}
      </p>
      {env && (
        <p>
          {t('environment')} <bdi>{env}</bdi>
        </p>
      )}
      {kind === 'mcp_tool_call' && subject.mcp && (
        <>
          <p>
            <bdi>{subject.mcp.service}</bdi> · <code>{subject.mcp.operation}</code>
          </p>
          {subject.mcp.account && (
            <p>
              {t('mcpAccount')} <bdi>{subject.mcp.account}</bdi>
            </p>
          )}
          <p>{t('mcpScope')}</p>
        </>
      )}
      {kind === 'command' && (
        <pre
          dir="ltr"
          className="bg-background max-h-56 overflow-auto rounded-md border p-2 whitespace-pre-wrap select-text"
        >
          {subject.command || t('missing')}
        </pre>
      )}
      {subject.cwd && (
        <p>
          {t('cwd')} <code>{subject.cwd}</code>
        </p>
      )}
      {kind === 'file_change' &&
        (subject.changes?.length ? (
          <div className="space-y-1">
            {subject.grantRoot && (
              <p>
                {t('root')} <code>{subject.grantRoot}</code>
              </p>
            )}
            {subject.changes.map((row) => (
              <details key={row.path} className="bg-background rounded-md border">
                <summary className="cursor-pointer p-2">
                  {t(row.type)} <code>{row.path}</code>{' '}
                  {row.move_path && (
                    <>
                      → <code>{row.move_path}</code>
                    </>
                  )}{' '}
                  · {t('diff')}
                </summary>
                <pre
                  dir="ltr"
                  className="max-h-72 overflow-auto border-t p-2 whitespace-pre-wrap select-text"
                >
                  {row.diff}
                </pre>
              </details>
            ))}
          </div>
        ) : (
          <p role="status">{t('missing')}</p>
        ))}
      {kind === 'permissions' &&
        permissionLines(subject.permissions).map((p, i) => (
          <p key={i}>
            {tr(p.label)} <code>{p.value}</code>
          </p>
        ))}
      <p>
        {t('reason')} {subject.reason?.trim() ? subject.reason : t('noReason')}
      </p>
      <details>
        <summary className="text-muted-foreground cursor-pointer">{t('origin')}</summary>
        {subject.mcp && (
          <p>
            {t('mcpRevision', { n: subject.mcp.revision })} · {t('mcpArguments')}{' '}
            <code>{subject.mcp.arguments_digest}</code>
          </p>
        )}
        <p>
          {t('turnId')} <code>{subject.turnId}</code>
        </p>
        <p>
          {t('item')} <code>{subject.itemId}</code>
        </p>
        <p>
          {t('request')} <code>{subject.request_id}</code>
        </p>
      </details>
      {scope && confirm && (
        <details className="rounded-md border p-2">
          <summary className="cursor-pointer font-medium">{t('settings')}</summary>
          <PermissionDetails scope={scope} />
          <p className="my-2">{t('applies')}</p>
          <Button
            size="sm"
            variant="outline"
            disabled={disabled}
            onClick={() => confirm(scope.digest)}
          >
            {t('confirm')}
          </Button>
        </details>
      )}
    </div>
  )
}
