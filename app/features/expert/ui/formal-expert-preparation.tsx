import { useMutation } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import Link from 'next/link'
import { routes } from '@/lib/workbench/routes'
import { useWorkbench } from '@/lib/workbench/context'
import { ExecutionPreview } from './formal-expert-execution-preview'
import type { FrozenScope } from '../api/formal-expert'
import {
  readPreparation,
  checkAccounts,
  savePreparation,
  type Preparation,
  type ModelChoices,
} from '../api/formal-expert-preparation'

type Props = { onConfirmed: () => void; task: string; fingerprint: string; scope: FrozenScope }

export function ExpertPreparation(props: Props) {
  const { user } = useWorkbench()
  return (
    <OwnerPreparation key={[user?.actorId, props.task, props.fingerprint].join('/')} {...props} />
  )
}
function OwnerPreparation(props: Props) {
  const t = useTranslations('formalIntake')
  const load = useMutation({ mutationFn: () => readPreparation(props.task), retry: false })
  if (load.data) {
    return (
      <BindingEditor
        key={load.submittedAt}
        {...props}
        initial={load.data}
        reload={() => load.mutate()}
      />
    )
  }
  return (
    <>
      <Button
        type="button"
        variant="outline"
        disabled={load.isPending}
        onClick={() => load.mutate()}
      >
        {t('prepare')}
      </Button>
      {load.isError && <p role="alert">{t('prepLoadError')}</p>}
    </>
  )
}

function BindingEditor({
  onConfirmed,
  task,
  fingerprint,
  scope,
  initial,
  reload,
}: Props & { initial: Preparation; reload: () => void }) {
  const t = useTranslations('formalIntake')
  const { csrfToken, locale } = useWorkbench()
  const [view, setView] = useState(initial)
  const [edited, setEdited] = useState(false)
  const [texts, setTexts] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      Object.entries(initial.bindings.values).map(([k, v]) => [
        k,
        typeof v === 'string' && initial.input_types[k] === 'string' ? v : JSON.stringify(v),
      ]),
    ),
  )
  const values: Preparation['bindings']['values'] = Object.create(null)
  const invalidValues = new Set<string>()
  const unsafeNumbers = new Set<string>()
  for (const [key, text] of Object.entries(texts)) {
    if (view.input_types[key] === 'string') values[key] = text
    else {
      try {
        values[key] = JSON.parse(text, (_name, value: unknown) => {
          if (
            typeof value === 'number' &&
            (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value)))
          ) {
            unsafeNumbers.add(key)
            throw new RangeError()
          }
          return value
        })
      } catch {
        invalidValues.add(key)
      }
    }
  }
  const [materials, setMaterials] = useState(initial.bindings.materials)
  const [accounts, setAccounts] = useState(initial.bindings.accounts)
  const [checked, setChecked] = useState(texts)
  const recalc = view.account_inputs && checked !== texts
  const probe = useMutation({
    mutationFn: () =>
      checkAccounts(task, csrfToken, {
        review_digest: fingerprint,
        expected_revision: view.revision,
        values,
      }),
    retry: false,
    onSuccess: (data) => {
      setView({ ...view, ...data, invalid_accounts: [] })
      setChecked(texts)
      setEdited(true)
    },
  })
  const [budget, setBudget] = useState(initial.bindings.budget?.limit ?? '')
  const [uncapped, setUncapped] = useState(initial.bindings.budget?.limit === null)
  const shelf = useMutation({ mutationFn: () => readPreparation(task, true), retry: false })
  const [reprice, setReprice] = useState(false)
  const save = useMutation({
    mutationFn: ({ models }: { models: ModelChoices; reprice: boolean }) =>
      savePreparation(task, csrfToken, {
        review_digest: fingerprint,
        expected_revision: view.revision,
        values,
        materials,
        accounts,
        model_choices: models,
        budget_limit: uncapped ? null : budget,
      }),
    onSuccess: (data, action) => {
      setReprice(action.reprice)
      setView(data)
      setChecked(texts)
      setEdited(false)
    },
    retry: false,
  })
  const budgetValid =
    uncapped ||
    (/^\d{1,6}(\.\d{1,2})?$/.test(budget) && Number(budget) > 0 && Number(budget) <= 100000)
  const accountOptions = view.account_options
  function inputName(slot: FrozenScope['inputs'][number]) {
    const name = slot.description || slot.name
    return scope.inputs.some(
      (other) => other.name !== slot.name && (other.description || other.name) === name,
    )
      ? name + ' (' + slot.name + ')'
      : name
  }
  const materialInputSlots = scope.inputs.filter((slot) => view.material_slots.includes(slot.name))
  const obsolete = Object.keys(accounts).filter((k) => !Object.hasOwn(accountOptions, k))
  return (
    <>
      <fieldset
        className="space-y-3 rounded-lg border p-3"
        disabled={save.isPending || probe.isPending}
        onChange={() => setEdited(true)}
      >
        <legend>{t('prepare')}</legend>
        {scope.inputs.map((slot) => (
          <div key={slot.name}>
            <label className="block">
              {t('inputValue', { slot: inputName(slot) })}
              <input
                type="text"
                readOnly={slot.name === view.released_input}
                value={Object.hasOwn(texts, slot.name) ? texts[slot.name] : ''}
                onChange={(e) => setTexts({ ...texts, [slot.name]: e.target.value })}
                aria-invalid={invalidValues.has(slot.name)}
              />
            </label>
            {unsafeNumbers.has(slot.name) && <p role="alert">{t('unsafeInputNumber')}</p>}
            {view.input_types[slot.name] !== 'string' && (
              <small>{t('valueFormat', { type: view.input_types[slot.name] })}</small>
            )}
            {slot.name === view.released_input && <small>{t('fromPrior')}</small>}
            {slot.name !== view.released_input && Object.hasOwn(texts, slot.name) && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  const next = { ...texts }
                  delete next[slot.name]
                  setTexts(next)
                  setEdited(true)
                }}
              >
                {t('omitValue')}
              </Button>
            )}
          </div>
        ))}
        {materialInputSlots.length > 0 && (
          <>
            <Button
              type="button"
              variant="outline"
              disabled={shelf.isPending}
              onClick={() => shelf.mutate()}
            >
              {t('browseMaterials')}
            </Button>
            {shelf.isError && <p role="alert">{t('libraryError')}</p>}
            {materialInputSlots.map((slot) => {
              const current = materials[slot.name]
              const choices = shelf.data?.materials ?? []
              const keyOf = (p: Preparation['materials'][number] | typeof current) =>
                [p.material_id, p.version_no, p.sha256].join('/')
              return (
                <label key={slot.name} className="block">
                  {t('slotMaterial', { slot: inputName(slot) })}
                  <select
                    value={current ? keyOf(current) : ''}
                    onChange={(e) => {
                      const choice = choices.find((p) => keyOf(p) === e.target.value)
                      const next = { ...materials }
                      if (choice)
                        next[slot.name] = {
                          material_id: choice.material_id,
                          version_no: choice.version_no,
                          sha256: choice.sha256,
                        }
                      else delete next[slot.name]
                      setMaterials(next)
                    }}
                  >
                    <option value="">{t('unbound')}</option>
                    {current && !choices.some((p) => keyOf(p) === keyOf(current)) && (
                      <option value={keyOf(current)}>
                        {view.material_names[current.material_id] ?? current.material_id} · v
                        {current.version_no}
                      </option>
                    )}
                    {choices.map((p) => (
                      <option key={keyOf(p)} value={keyOf(p)}>
                        {p.name} · v{p.version_no} · {p.material_id.slice(-8)}
                      </option>
                    ))}
                  </select>
                </label>
              )
            })}
          </>
        )}
        <div className="min-w-0 space-y-2 text-sm [overflow-wrap:anywhere]">
          <p>{t('accountNotice')}</p>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              className="min-h-10 py-2 underline"
              target="_blank"
              rel="noopener noreferrer"
              href={routes.methods(locale)}
            >
              {t('repair')}
            </Link>
            <Button
              type="button"
              variant="outline"
              disabled={invalidValues.size > 0}
              onClick={() => probe.mutate()}
            >
              {t('checkAccounts')}
            </Button>
          </div>
          {probe.isError && <p role="alert">{t('prepLoadError')}</p>}
          {recalc ? (
            <p role="status">{t('accountsChanged')}</p>
          ) : view.account_issue ? (
            <p role="alert">{t('previewIssues.' + view.account_issue)}</p>
          ) : (
            <>
              {obsolete.length > 0 && (
                <p role="alert">
                  {t('unmatched', { count: obsolete.length })}{' '}
                  <button
                    type="button"
                    className="min-h-10 underline"
                    onClick={() => {
                      setAccounts(
                        Object.fromEntries(
                          Object.entries(accounts).filter(([key]) => !obsolete.includes(key)),
                        ),
                      )
                      setEdited(true)
                    }}
                  >
                    {t('clearUnmatched')}
                  </button>
                </p>
              )}
              {view.account_rows.map((req) => {
                const options = accountOptions[req.key] ?? []
                const current = accounts[req.key]
                const selected = options.find(
                  (o) =>
                    o.pin.asset_id === current?.asset_id &&
                    o.pin.revision === current?.revision &&
                    o.pin.policies_digest === current?.policies_digest,
                )
                return (
                  <div key={req.key} className="space-y-1 rounded-lg border p-3">
                    <p className="font-medium">
                      {req.title} · {req.path.join(' / ')}
                    </p>
                    {Object.entries(req.objects).map(([key, v]) => (
                      <p key={key}>
                        {key} · {v}
                      </p>
                    ))}
                    <p>
                      {req.operations.join(' / ')} · {req.purpose}
                    </p>
                    <p>
                      {t('destinationLabel')} · {req.destination}
                    </p>
                    {req.fields.length > 0 && (
                      <p>
                        {t('fieldsLabel')} · {req.fields.join(', ')}
                      </p>
                    )}
                    {req.mode !== 'account' ? (
                      <p>{t(req.mode === 'material' ? 'materialReadAccount' : 'runtimeAccess')}</p>
                    ) : (
                      <>
                        {!options.length && (
                          <p role="status">{t('noAccount', { requirement: req.requirement })}</p>
                        )}
                        {(options.length > 0 || current) && (
                          <label className="block">
                            {t('executionAccount', { requirement: req.requirement })}
                            <select
                              className="block min-h-10 w-full max-w-full rounded-md border px-2 text-base"
                              value={current ? (selected?.pin.asset_id ?? 'stale') : ''}
                              onChange={(e) => {
                                const found = options.find((o) => o.pin.asset_id === e.target.value)
                                const next = { ...accounts }
                                if (found) next[req.key] = found.pin
                                else delete next[req.key]
                                setAccounts(next)
                              }}
                            >
                              <option value="">{t('unbound')}</option>
                              {current && !selected && (
                                <option value="stale" disabled>
                                  {t('staleAccount')}
                                </option>
                              )}
                              {options.map((o) => (
                                <option key={o.pin.asset_id} value={o.pin.asset_id}>
                                  {[o.name, o.account_label, o.pin.asset_id.slice(-8)]
                                    .filter(Boolean)
                                    .join(' · ')}
                                </option>
                              ))}
                            </select>
                          </label>
                        )}
                        {current && !selected && <p role="alert">{t('staleAccount')}</p>}
                      </>
                    )}
                  </div>
                )
              })}
            </>
          )}
        </div>
        <label className="block">
          {t('rootBudget')}{' '}
          <input
            type="text"
            inputMode="decimal"
            disabled={uncapped}
            value={budget}
            onChange={(e) => setBudget(e.target.value)}
          />
        </label>
        <label className="block">
          <input
            type="checkbox"
            checked={uncapped}
            onChange={(e) => setUncapped(e.target.checked)}
          />{' '}
          {t('uncapped')}
        </label>
        {view.invalid_materials.length > 0 && (
          <p role="alert">
            {t('bindingUnavailable', {
              slots: view.invalid_materials.join(', '),
            })}
          </p>
        )}
        <Button
          type="button"
          disabled={!budgetValid || invalidValues.size > 0 || recalc || obsolete.length > 0}
          onClick={() => save.mutate({ models: view.bindings.model_choices, reprice: false })}
        >
          {t('savePreparation')}
        </Button>
        {view.revision > 0 && (
          <p role="status">{t('savedPreparation', { revision: view.revision })}</p>
        )}
        {save.isError && (
          <p role="alert">
            {t('prepSaveError')}{' '}
            <Button type="button" variant="outline" onClick={reload}>
              {t('reloadPreparation')}
            </Button>
          </p>
        )}
      </fieldset>
      {!edited && !save.isPending && !probe.isPending && view.revision > 0 && (
        <ExecutionPreview
          savedModels={view.bindings.model_choices}
          reprice={reprice}
          onApply={(models) => save.mutate({ models, reprice: true })}
          onConfirmed={onConfirmed}
          key={task + '-' + view.revision}
          task={task}
          revision={view.revision}
        />
      )}
    </>
  )
}
