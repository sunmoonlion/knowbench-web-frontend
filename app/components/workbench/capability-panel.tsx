'use client'
import { useResourceFilter } from './resource-filter'
import { TurnOperations, savedOperations, operationIndex } from './turn-operations'
import { OperationBrowser } from './operation-browser'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { MaintenanceLinks } from './maintenance-links'
import { useState, useRef, useImperativeHandle, useEffect, type Ref } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { RequestFailure } from '@/components/common/request-failure'
import { useWorkbench } from '@/lib/workbench/context'
import { useHydrated } from '@/lib/common/use-hydrated'
import * as api from '@/lib/workbench/capabilities'
import { SkillConnections } from './skill-connections'
import { SkillPrograms } from './skill-programs'
import { ConversationPrograms } from './conversation-programs'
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
  const [requested, setOpen] = useState(
    () =>
      typeof window !== 'undefined' &&
      ((new URLSearchParams(window.location.search).has('maintenance') &&
        !window.location.hash.startsWith('#operation-')) ||
        new URLSearchParams(window.location.search).get('capabilities') === 'open'),
  )
  // Match the closed server markup until the browser can apply the return link.
  const open = useHydrated() && requested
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
    <section className="min-w-0 shrink-0 border-t px-2 py-2 text-sm sm:px-4">
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setReview(undefined)
          setOpen(next)
        }}
      >
        <DialogTrigger
          render={<Button size="sm" variant="outline" className="min-h-11 sm:min-h-9" />}
        >
          {t('thisRun')}{' '}
          {calls.data?.calls.some(
            (c) => c.status === 'awaiting_approval' && !held.includes(c.interaction_id ?? ''),
          )
            ? `· ${t('pendingApproval')}`
            : ''}
        </DialogTrigger>
        <DialogContent
          keepMounted
          className="max-h-[92dvh] grid-cols-1 grid-rows-[auto_minmax(0,1fr)] gap-2 p-3 sm:max-w-3xl sm:p-5 [&_[data-slot=dialog-close]]:size-11"
        >
          <DialogTitle className="flex min-h-10 items-center pr-12">{t('thisRun')}</DialogTitle>
          <div className="min-h-0 space-y-4 overflow-auto overscroll-contain p-1">
            {visible && (
              <div ref={target} tabIndex={-1} className="focus:outline-primary rounded-lg">
                <PendingConnectorAction
                  key={visible.id}
                  sessionId={sessionId}
                  callId={visible.id}
                />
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
        </DialogContent>
      </Dialog>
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
  const [proofs, setProofs] = useState(() => savedOperations(value)),
    [pins, setPins] = useState(value.skill_revisions),
    [purpose, setPurpose] = useState(value.purpose)
  const [base, setBase] = useState(value.revision)
  const [programs, setPrograms] = useState(value.programs)
  const filter = useResourceFilter(value, visible)
  const tFilter = useTranslations('resourceSpecialties')
  const tools = Object.keys(proofs)
  const current = operationIndex(value)
  const staleTools = tools.filter(
    (key) => !proofs[key] || current.get(key)?.tool.selection_proof !== proofs[key],
  )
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
    setProofs(savedOperations(next))
    setPins(next.skill_revisions)
    setPurpose(next.purpose)
    setPrograms(next.programs)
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
          tool_proofs: proofs,
          skill_revisions: pins,
          purpose,
          formal_methods: formalMethods,
          programs: programs.map(({ pin, scope }) => ({ ...pin, scope })),
        },
        csrfToken,
      ),
    onSuccess: async (result) => {
      load(result)
      client.setQueryData(['capability-selection', value.session_id], result)
    },
  })
  function choose(key: string, on: boolean) {
    setProofs((original) => {
      const next = { ...original }
      if (on) next[key] = current.get(key)?.tool.selection_proof ?? ''
      else delete next[key]
      return next
    })
  }
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (value.editable && !changed && !stale && !staleTools.length && !save.isPending)
          save.mutate()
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
      <TurnOperations value={value} index={current} />
      {filter.controls}
      <p className="[overflow-wrap:anywhere]">
        {tFilter('selectedNow', {
          names:
            [
              ...tools.map((key) => {
                const r = current.get(key)
                return r
                  ? [r.account.connection_name, r.account.account_label, r.tool.name].join(' · ')
                  : key.slice(-8)
              }),
              ...(Object.keys(pins).length ? [names(pins)] : []),
              ...programs.map((p) =>
                [p.name, 'v' + p.pin.version, p.pin.entry_key].filter(Boolean).join(' · '),
              ),
            ].join(' / ') || '—',
        })}
      </p>
      {staleTools.length > 0 && (
        <div role="alert" className="space-y-2 [overflow-wrap:anywhere]">
          <p>{t('staleTools')}</p>
          {staleTools.map((key) => (
            <Button
              key={key}
              type="button"
              className="min-h-11"
              variant="outline"
              disabled={!value.editable || save.isPending}
              onClick={() => choose(key, false)}
            >
              {t('discardTool', { key: key.slice(-8) })}
            </Button>
          ))}
        </div>
      )}
      <fieldset disabled={!value.editable || save.isPending} className="space-y-2">
        <legend className="font-medium">{t('connections')}</legend>
        {value.operation_accounts.length > 0 && (
          <p role="status">{t('toolLimit', { selected: tools.length, limit: value.tool_limit })}</p>
        )}
        {value.operation_accounts
          .filter((a) => filter.unfiltered || a.tools.some((op) => filter.matches(op.key)))
          .map((account) => (
            <OperationBrowser
              key={account.connection_id}
              account={account.account_label}
              service={account.connection_name}
              revision={account.revision}
              url={account.url}
              paired={account.paired}
              listing={account.listing}
              rows={account.tools
                .filter((op) => filter.matches(op.key))
                .map((tool) => ({ tool, review: tool, extra: filter.badge(tool.key) }))}
              choice={{
                selected: tools,
                stale: staleTools,
                limit: value.tool_limit,
                change: choose,
              }}
            />
          ))}
      </fieldset>
      <fieldset disabled={!value.editable || save.isPending} className="space-y-2">
        <legend className="font-medium">{t('skills')}</legend>
        <p>
          {t('skillScope')} · {t(value.skill_mode === 'auto' ? 'skillAuto' : 'skillExplicit')}
        </p>
        <p className="text-muted-foreground">{t('skillDiscoveryHint')}</p>
        {value.available_skills
          .filter((skill) => filter.matches('skill:' + skill.id))
          .map((skill) => (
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
                  {filter.badge('skill:' + skill.id)}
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
      <ConversationPrograms
        groups={filter.programGroups}
        disabled={!value.editable || save.isPending || changed}
        selected={programs}
        onChange={setPrograms}
        visible={visible}
      />
      {allowFormalSelection ? (
        <FormalMethodSelection
          sessionId={value.session_id}
          visible={visible}
          disabled={!value.editable || save.isPending}
          selected={formalMethods}
          onChange={setFormalMethods}
        />
      ) : null}
      {!value.operation_accounts.length && !value.available_skills.length && !programs.length ? (
        <p>{t('empty')}</p>
      ) : null}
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
          setProofs({})
          setPins({})
          setFormalMethods([])
          setPrograms([])
        }}
      >
        {t('clearSelection')}
      </Button>{' '}
      <Button
        type="submit"
        disabled={!value.editable || changed || stale || !!staleTools.length || save.isPending}
      >
        {t(save.isPending ? 'saving' : 'saveSelection')}
      </Button>
    </form>
  )
}
