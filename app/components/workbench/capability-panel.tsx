'use client'
import { OperationCaption } from '@/components/workbench/operation-caption'
import { LookupTerms } from '@/components/workbench/lookup-evidence'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { MaintenanceLinks } from './maintenance-links'
import { useState, useRef, useImperativeHandle, useEffect, type Ref } from 'react'
import { Button } from '@/components/ui/button'
import { RequestFailure } from '@/components/common/request-failure'
import { useWorkbench } from '@/lib/workbench/context'
import * as api from '@/lib/workbench/capabilities'
import { SkillConnections } from './skill-connections'
import { SkillPrograms } from './skill-programs'
import { CapabilityActionCard, PendingConnectorAction } from './capability-action-card'
import { FormalMethodSelection } from './formal-method-selection'
import { ResourcePermissions } from './resource-permissions'
import { FormalMethodPanel } from './formal-method-panel'

export type CallReview = { review: (callId: string) => void }

export function CapabilityPanel({
  ref,
  sessionId,
  enableFormalInvocations = false,
  held = [],
  task,
}: {
  ref?: Ref<CallReview>
  held?: string[]
  task?: string
  sessionId: string
  enableFormalInvocations?: boolean
}) {
  const t = useTranslations('capabilities')
  const [open, setOpen] = useState(
    () =>
      typeof window !== 'undefined' &&
      ((new URLSearchParams(window.location.search).has('maintenance') &&
        !window.location.hash.startsWith('#operation-')) ||
        new URLSearchParams(window.location.search).get('capabilities') === 'open'),
  )
  const [review, setReview] = useState<{ sid: string; id: string }>()
  const target = useRef<HTMLDivElement>(null)
  const visible = open && !task && review?.sid === sessionId ? review : null
  useImperativeHandle(
    ref,
    () => ({
      review(id) {
        setReview({ sid: sessionId, id })
        setOpen(true)
      },
    }),
    [sessionId],
  )
  useEffect(() => {
    if (visible) target.current?.focus()
  }, [visible])
  const selection = useQuery({
    queryKey: ['capability-selection', sessionId],
    queryFn: () => api.selection(sessionId),
    enabled: open && !task,
    refetchOnWindowFocus: true,
    refetchInterval: open ? 5000 : false,
  })
  const calls = useQuery({
    queryKey: ['capability-calls', sessionId],
    queryFn: () => api.calls(sessionId),
    refetchInterval: 5000,
    refetchIntervalInBackground: false,
  })
  const visibleCalls = calls.data?.calls.filter(
    (call) =>
      call.id !== visible?.id &&
      (!enableFormalInvocations || call.detail.execution_kind !== 'formal_method_model'),
  )
  function actions(pending: boolean) {
    return visibleCalls
      ?.filter((call) => (call.status === 'awaiting_approval') === pending)
      .map((call) => (
        <CapabilityActionCard
          key={call.id}
          call={call}
          held={held.includes(call.interaction_id ?? '')}
        />
      ))
  }
  return (
    <section className="min-w-0 border-t px-2 py-2 text-sm sm:px-4">
      <Button
        size="sm"
        variant="outline"
        aria-expanded={open}
        onClick={() => {
          setReview(undefined)
          setOpen(!open)
        }}
      >
        {t('thisRun')}{' '}
        {calls.data?.calls.some(
          (c) => c.status === 'awaiting_approval' && !held.includes(c.interaction_id ?? ''),
        )
          ? `· ${t('pendingApproval')}`
          : ''}
      </Button>
      <div
        hidden={!open}
        className="mx-auto mt-3 max-h-[60vh] max-w-3xl space-y-4 overflow-auto rounded-xl border p-2 sm:p-4"
      >
        {visible && (
          <div ref={target} tabIndex={-1} className="focus:outline-primary rounded-lg">
            <PendingConnectorAction key={visible.id} sessionId={sessionId} callId={visible.id} />
          </div>
        )}
        <div className="flex flex-wrap gap-4">
          {open &&
            (task ? (
              <MaintenanceLinks origin={{ task_id: task }} />
            ) : selection.data && !selection.data.method ? (
              <MaintenanceLinks
                origin={{ session_id: sessionId, selection_revision: selection.data.revision }}
                disabled={selection.isError}
              />
            ) : null)}
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              if (!task) void selection.refetch()
              void calls.refetch()
            }}
          >
            {t('reload')}
          </Button>
        </div>
        {calls.isError ? (
          <RequestFailure error={calls.error} retry={() => void calls.refetch()} />
        ) : (
          actions(true)
        )}
        {task ? null : selection.isError ? (
          <RequestFailure error={selection.error} retry={() => void selection.refetch()} />
        ) : selection.data?.method ? (
          open && <ResourcePermissions task={selection.data.method.task_id} />
        ) : selection.data ? (
          <SelectionForm
            key={'selection:' + sessionId}
            value={selection.data}
            allowFormalSelection={enableFormalInvocations}
            visible={open}
          />
        ) : (
          <p>{t('loading')}</p>
        )}
        {enableFormalInvocations ? (
          <FormalMethodPanel key={'formal:' + sessionId} sessionId={sessionId} visible={open} />
        ) : null}
        {!calls.isError && actions(false)}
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
    [pins, setPins] = useState(value.skill_revisions),
    [purpose, setPurpose] = useState(value.purpose)
  const [base, setBase] = useState(value.revision)
  const changed = base !== value.revision
  const stale = Object.entries(pins).some(
    ([id, revision]) =>
      !value.available_skills.some(
        (a) => a.id === id && a.revision === revision && a.status === 'active',
      ),
  )
  const skillName = (skill: api.Selection['available_skills'][number]) =>
    skill.detail.display_name ?? skill.name
  const names = (scope: Record<string, number>) =>
    Object.entries(scope)
      .map(([id, revision]) => {
        const skill = value.available_skills.find((s) => s.id === id)
        return t('selectionSkill', { name: skill ? skillName(skill) : id.slice(0, 8), revision })
      })
      .join(' / ') || '—'
  function load(next: api.Selection) {
    setTools(next.tools)
    setPins(next.skill_revisions)
    setPurpose(next.purpose)
    setFormalMethods(next.formal_methods ?? [])
    setBase(next.revision)
  }
  const [formalMethods, setFormalMethods] = useState(value.formal_methods ?? [])
  const save = useMutation({
    mutationFn: () =>
      api.saveSelection(
        value.session_id,
        {
          revision: base,
          tools,
          skill_revisions: pins,
          purpose,
          formal_methods: formalMethods,
        },
        csrfToken,
      ),
    onSuccess: async (result) => {
      load(result)
      client.setQueryData(['capability-selection', value.session_id], result)
    },
  })
  const toggle = (items: string[], key: string, on: boolean) =>
    on ? [...items, key] : items.filter((x) => x !== key)
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (value.editable && !changed && !stale && !save.isPending) save.mutate()
      }}
    >
      <p className="text-muted-foreground">{t('selectionHint')}</p>
      {changed && (
        <div role="alert" className="space-y-2 [overflow-wrap:anywhere]">
          <p>{t('selectionChanged', { base, revision: value.revision })}</p>
          <p>{t('draftSkills', { names: names(pins) })}</p>
          <p>{t('savedSkills', { names: names(value.skill_revisions) })}</p>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              load(value)
              save.reset()
            }}
          >
            {t('reviewSelection')}
          </Button>
        </div>
      )}
      {stale && <p role="alert">{t('changedSkills')}</p>}
      {!value.editable ? <p role="status">{t('methodFrozen')}</p> : null}
      <p>
        {t('preparation')}：
        {t.has(`state.${value.preparation}`) ? t(`state.${value.preparation}`) : value.preparation}{' '}
        · {t('revision', { revision: value.revision })}
      </p>
      {value.issues.length ? (
        <ul role="alert" className="space-y-1 text-amber-700">
          <li>{t('conversationCapabilitiesExcluded')}</li>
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
              <OperationCaption name={tool.name} label={tool.label} />
              <small className="text-muted-foreground block">
                {tool.connection_name} · {tool.account_label}
              </small>
              <LookupTerms scope={tool.browser ?? tool.local} />
              {tool.status === 'operation_unavailable' ? (
                <small className="block text-amber-700">{t('issue.operation_unavailable')}</small>
              ) : null}
            </span>
          </label>
        ))}
      </fieldset>
      <fieldset disabled={!value.editable || save.isPending} className="space-y-2">
        <legend className="font-medium">{t('skills')}</legend>
        <p>
          {t('skillScope')} · {t(value.skill_mode === 'auto' ? 'skillAuto' : 'skillExplicit')}
        </p>
        <p className="text-muted-foreground">{t('skillDiscoveryHint')}</p>
        {value.available_skills.map((skill) => (
          <div key={skill.id} className="space-y-2 rounded border p-2">
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                checked={skill.id in pins}
                disabled={skill.status !== 'active' && !(skill.id in pins)}
                onChange={(e) => {
                  const next = { ...pins }
                  if (e.target.checked) next[skill.id] = skill.revision
                  else delete next[skill.id]
                  setPins(next)
                }}
              />
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {skillName(skill)} · {skill.detail.version}
                <small className="text-muted-foreground block">{skill.detail.description}</small>
              </span>
            </label>
            <SkillConnections dependencies={skill.detail.dependency_status} />
            <SkillPrograms
              needs={skill.detail.program_requirements}
              status={skill.detail.program_status}
            />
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
          setPins({})
          setFormalMethods([])
        }}
      >
        {t('clearSelection')}
      </Button>{' '}
      <Button type="submit" disabled={!value.editable || changed || stale || save.isPending}>
        {t(save.isPending ? 'saving' : 'saveSelection')}
      </Button>
    </form>
  )
}
