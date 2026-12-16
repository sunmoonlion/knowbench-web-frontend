'use client'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { RequestFailure } from '@/components/common/request-failure'
import { useWorkbench } from '@/lib/workbench/context'
import { routes } from '@/lib/workbench/routes'
import * as api from '@/lib/workbench/capabilities'
import { SkillConnections } from './skill-connections'
import { CapabilityActionCard } from './capability-action-card'
import { FormalMethodSelection } from './formal-method-selection'
import {
  ResourceDelegationSelection,
  delegationSelectionValid,
} from './resource-delegation-selection'
import { FormalMethodPanel } from './formal-method-panel'

export function CapabilityPanel({
  sessionId,
  enableFormalInvocations = false,
  held = [],
}: {
  held?: string[]
  sessionId: string
  enableFormalInvocations?: boolean
}) {
  const t = useTranslations('capabilities'),
    { locale } = useWorkbench()
  const pathname = usePathname()
  const [open, setOpen] = useState(false)
  const selection = useQuery({
    queryKey: ['capability-selection', sessionId],
    queryFn: () => api.selection(sessionId),
    enabled: open,
    refetchOnWindowFocus: true,
    refetchInterval: open ? 5000 : false,
  })
  const calls = useQuery({
    queryKey: ['capability-calls', sessionId],
    queryFn: () => api.calls(sessionId),
    refetchInterval: 5000,
    refetchIntervalInBackground: false,
  })
  return (
    <section className="border-t px-4 py-2 text-sm">
      <Button size="sm" variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}>
        {t('thisRun')}{' '}
        {calls.data?.calls.some(
          (c) => c.status === 'awaiting_approval' && !held.includes(c.interaction_id ?? ''),
        )
          ? `· ${t('pendingApproval')}`
          : ''}
      </Button>
      <div
        hidden={!open}
        className="mx-auto mt-3 max-h-[60vh] max-w-3xl space-y-4 overflow-auto rounded-xl border p-4"
      >
        <div className="flex flex-wrap gap-4">
          <Link
            className="underline"
            href={`${routes.settings(locale, 'connections')}?returnTo=${encodeURIComponent(pathname)}`}
          >
            {t('connections')}
          </Link>
          <Link
            className="underline"
            href={`${routes.settings(locale, 'skills')}?returnTo=${encodeURIComponent(pathname)}`}
          >
            {t('skills')}
          </Link>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              void selection.refetch()
              void calls.refetch()
            }}
          >
            {t('reload')}
          </Button>
        </div>
        {selection.isError ? (
          <RequestFailure error={selection.error} retry={() => void selection.refetch()} />
        ) : selection.data ? (
          <SelectionForm
            key={`${selection.data.revision}:${selection.data.method?.context ?? 'chat'}:${selection.data.editable}`}
            value={selection.data}
            allowFormalSelection={enableFormalInvocations && !selection.data.method}
            visible={open}
          />
        ) : (
          <p>{t('loading')}</p>
        )}
        {enableFormalInvocations ? (
          <FormalMethodPanel key={sessionId} sessionId={sessionId} visible={open} />
        ) : null}
        {calls.isError ? (
          <RequestFailure error={calls.error} retry={() => void calls.refetch()} />
        ) : (
          calls.data?.calls
            .filter(
              (call) =>
                !enableFormalInvocations ||
                !['formal_method', 'formal_method_model'].includes(
                  call.detail.execution_kind ?? '',
                ),
            )
            .map((call) => (
              <CapabilityActionCard
                key={call.id}
                call={call}
                held={held.includes(call.interaction_id ?? '')}
              />
            ))
        )}
      </div>
    </section>
  )
}

function SelectionForm({
  value,
  allowFormalSelection,
  visible,
}: {
  value: api.Selection
  allowFormalSelection: boolean
  visible: boolean
}) {
  const t = useTranslations('capabilities'),
    { csrfToken } = useWorkbench(),
    client = useQueryClient()
  const [tools, setTools] = useState(value.tools),
    [skills, setSkills] = useState(value.skills),
    [purpose, setPurpose] = useState(value.purpose)
  const [skillMode, setSkillMode] = useState(value.skill_mode)
  const [formalMethods, setFormalMethods] = useState(value.formal_methods ?? [])
  const [delegations, setDelegations] = useState(value.delegations ?? {})
  const [delegationReviewRequired, setDelegationReviewRequired] = useState(false)
  const delegationOptions = value.method?.delegation_options ?? []
  const validDelegations = delegationSelectionValid(delegationOptions, delegations, tools)
  const save = useMutation({
    mutationFn: () =>
      api.saveSelection(
        value.session_id,
        {
          revision: value.revision,
          tools,
          skills: skillMode === 'auto' ? [] : skills,
          purpose,
          skill_mode: skillMode,
          method_context: value.method?.context ?? null,
          formal_methods: formalMethods,
          delegations,
        },
        csrfToken,
      ),
    onSuccess: async (result) => {
      client.setQueryData(['capability-selection', value.session_id], result)
    },
  })
  const toggle = (items: string[], key: string, on: boolean) =>
    on ? [...items, key] : items.filter((x) => x !== key)
  const revoke = useMutation({
    mutationFn: () =>
      api.revokeMethodPermissions(
        value.session_id,
        {
          revision: value.revision,
          method_context: value.method!.context!,
        },
        csrfToken,
      ),
    onSuccess: (result) => {
      client.setQueryData(['capability-selection', value.session_id], result)
      void client.invalidateQueries({ queryKey: ['capability-calls', value.session_id] })
    },
  })
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (!delegationSelectionValid(delegationOptions, delegations, tools)) {
          setDelegationReviewRequired(true)
          return
        }
        save.mutate()
      }}
    >
      <p className="text-muted-foreground">{t('selectionHint')}</p>
      {!value.editable ? <p role="status">{t('methodFrozen')}</p> : null}
      {value.method ? (
        <div className="space-y-2 rounded border p-3">
          <p>
            {value.method.profile_id} · {value.method.step_id ?? t('notStarted')}
          </p>
          <p>
            {t('declaredTools')}：{value.method.declared_tools.join(', ') || t('noneDeclared')}
          </p>
          <p>
            {t(
              value.method.managed_bindings_supported
                ? 'methodBindingHint'
                : 'methodManagedUnavailable',
            )}
          </p>
          {value.method.requirements?.tools.map((requirement) => (
            <p key={`${requirement.url}:${requirement.name}`}>
              {requirement.name} · {requirement.url}
            </p>
          ))}
          {value.method.requirements?.skills.map((requirement) => (
            <p key={requirement.name}>
              {requirement.name} · {requirement.version}
            </p>
          ))}
          {value.method.access_requirements.map((requirement) => (
            <div key={requirement.requirement_id} className="space-y-1 rounded border p-2">
              <p>
                {t('methodPermissionOperation', {
                  capability: requirement.capability_ref,
                  version: requirement.version,
                  operations: requirement.operations.join(', '),
                })}
              </p>
              {requirement.resources.map((resource) => (
                <p key={`${resource.resource_kind}:${resource.resource_role}`}>
                  {t('methodPermissionResources', {
                    role: resource.resource_role,
                    values: resource.values.join(', '),
                  })}
                </p>
              ))}
              <p>
                {t('methodPermissionTransfer', {
                  destination: requirement.data_transfer.destination,
                  fields: requirement.data_transfer.argument_fields.join(', ') || t('noneDeclared'),
                })}
              </p>
              <p>{t('methodPermissionPurpose', { purpose: requirement.data_transfer.purpose })}</p>
            </div>
          ))}
          {value.method.access_requirements.length ? (
            <p>{t('methodPermissionConfirmHint')}</p>
          ) : null}
          {value.method.permission_status === 'active' && value.method.context ? (
            <div className="space-y-2">
              <p>{t('methodRevokeHint')}</p>
              <Button
                type="button"
                variant="outline"
                disabled={revoke.isPending || save.isPending}
                onClick={() => revoke.mutate()}
              >
                {t('methodRevoke')}
              </Button>
            </div>
          ) : null}
          {revoke.isError ? <RequestFailure error={revoke.error} /> : null}
        </div>
      ) : null}
      <p>
        {t('preparation')}：
        {t.has(`state.${value.preparation}`) ? t(`state.${value.preparation}`) : value.preparation}{' '}
        · {t('revision', { revision: value.revision })}
      </p>
      {value.issues.length ? (
        <ul role="alert" className="space-y-1 text-amber-700">
          <li>
            {t(value.method ? 'methodCapabilitiesBlocked' : 'conversationCapabilitiesExcluded')}
          </li>
          {value.issues.map((issue, i) => (
            <li key={i}>{t.has(`issue.${issue.code}`) ? t(`issue.${issue.code}`) : issue.code}</li>
          ))}
        </ul>
      ) : null}
      <fieldset disabled={!value.editable || save.isPending} className="space-y-2">
        <legend className="font-medium">{t('connections')}</legend>
        {value.available_tools.map((tool) => (
          <label key={tool.key} className="flex items-start gap-2 rounded border p-2">
            <input
              type="checkbox"
              checked={tools.includes(tool.key)}
              disabled={tool.status !== 'active' && !tools.includes(tool.key)}
              onChange={(e) => setTools(toggle(tools, tool.key, e.target.checked))}
            />
            <span>
              {tool.name}
              <small className="text-muted-foreground block">
                {tool.connection_name} · {tool.account_label}
              </small>
              {tool.status === 'operation_unavailable' ? (
                <small className="block text-amber-700">{t('issue.operation_unavailable')}</small>
              ) : null}
            </span>
          </label>
        ))}
      </fieldset>
      {value.method?.context &&
      (delegationOptions.length > 0 || Object.keys(delegations).length > 0) ? (
        <ResourceDelegationSelection
          options={delegationOptions}
          selected={delegations}
          tools={tools}
          availableTools={value.available_tools}
          disabled={!value.editable || save.isPending}
          onChange={(next) => {
            setDelegations(next)
            setDelegationReviewRequired(false)
          }}
        />
      ) : null}
      {delegationReviewRequired || !validDelegations ? (
        <p role="alert">{t('delegationReviewRequired')}</p>
      ) : null}
      <fieldset disabled={!value.editable || save.isPending} className="space-y-2">
        <legend className="font-medium">{t('skills')}</legend>
        <label className="block">
          {t('skillScope')}
          <select
            className="mt-1 w-full rounded border px-3 py-2"
            value={skillMode}
            disabled={!!value.method}
            onChange={(e) => setSkillMode(e.target.value as 'auto' | 'explicit')}
          >
            <option value="auto">{t('skillAuto')}</option>
            <option value="explicit">{t('skillExplicit')}</option>
          </select>
        </label>
        <p className="text-muted-foreground">{t('skillDiscoveryHint')}</p>
        {value.available_skills.map((skill) => (
          <div key={skill.id} className="space-y-2 rounded border p-2">
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                checked={
                  skillMode === 'auto' ? skill.status === 'active' : skills.includes(skill.id)
                }
                disabled={
                  skillMode === 'auto' || (skill.status !== 'active' && !skills.includes(skill.id))
                }
                onChange={(e) => setSkills(toggle(skills, skill.id, e.target.checked))}
              />
              <span>
                {skill.name} · {skill.detail.version}
                <small className="text-muted-foreground block">{skill.detail.description}</small>
              </span>
            </label>
            <SkillConnections dependencies={skill.detail.dependency_status} />
          </div>
        ))}
      </fieldset>
      {allowFormalSelection ? (
        <FormalMethodSelection
          sessionId={value.session_id}
          visible={visible}
          disabled={!value.editable || save.isPending}
          selected={formalMethods}
          onChange={setFormalMethods}
        />
      ) : null}
      {!value.available_tools.length && !value.available_skills.length ? <p>{t('empty')}</p> : null}
      <label className="block">
        {t('purpose')}
        <input
          className="mt-1 w-full rounded border px-3 py-2"
          maxLength={1000}
          disabled={!value.editable || save.isPending}
          value={purpose}
          onChange={(e) => setPurpose(e.target.value)}
        />
      </label>
      {save.isError ? (
        <RequestFailure
          error={save.error}
          retry={() =>
            void client.invalidateQueries({ queryKey: ['capability-selection', value.session_id] })
          }
        />
      ) : null}
      <Button
        type="button"
        variant="outline"
        disabled={!value.editable || save.isPending}
        onClick={() => {
          setTools([])
          setSkills([])
          setSkillMode('explicit')
          setFormalMethods([])
          setDelegations({})
          setDelegationReviewRequired(false)
        }}
      >
        {t('clearSelection')}
      </Button>{' '}
      <Button type="submit" disabled={!value.editable || save.isPending || !validDelegations}>
        {t(
          save.isPending
            ? 'saving'
            : value.method?.access_requirements.length
              ? 'confirmMethodPermissions'
              : 'saveSelection',
        )}
      </Button>
    </form>
  )
}
