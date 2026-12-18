'use client'

import { useMutation } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { z } from 'zod'

import { Button } from '@/components/ui/button'
import type { PairedTarget } from '@/lib/workbench/capabilities'
import type { Machine } from '@/contracts/workbench-v2'
import { useWorkbench } from '@/lib/workbench/context'
import { WorkbenchError } from '@/lib/workbench/http'
import { inspectLink } from '@/lib/workbench/local-agent'
import { useMachines } from '@/lib/workbench/queries'

function pairing(machine: Machine) {
  const device = z.uuidv4().safeParse(machine.device_id).data
  const state =
    machine.status !== 'online'
      ? 'offline'
      : !device || (machine.first_host && machine.first_host !== machine.host)
        ? 'unpaired'
        : null
  return { state, device }
}

export function usePairedChoices(location: PairedTarget['location'] | undefined) {
  const machines = useMachines(location ? 10000 : false, !!location)
  const choices =
    location && !machines.isError
      ? (machines.data ?? []).flatMap((machine) => {
          const { device, state } = pairing(machine)
          if (state || !device) return []
          return [{ name: machine.name, location, environment_id: machine.id, device_id: device }]
        })
      : []
  return { choices, loading: machines.isLoading, failed: machines.isError }
}

function Device({ machine }: { machine: Machine }) {
  const t = useTranslations('linkInventory')
  const { csrfToken } = useWorkbench()
  const { device, state } = pairing(machine)
  const check = useMutation({
    mutationFn: () => inspectLink(machine.id, device, csrfToken),
    retry: false,
  })
  const result = check.data
  const code = check.error instanceof WorkbenchError ? check.error.code : null
  return (
    <li className="min-w-0 space-y-2 border-t py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">
          {machine.name} · {device?.slice(-8) ?? t('unknown')}
        </span>
        {state ? (
          <span>{t(state)}</span>
        ) : (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={check.isPending}
            aria-label={t('forDevice', { name: machine.name, id: device?.slice(-8) ?? '' })}
            onClick={() => check.mutate()}
          >
            {t(check.isPending ? 'checking' : 'check')}
          </Button>
        )}
      </div>
      {!state && (
        <div role="status" className="text-sm">
          {check.isError ? (
            t(
              code === 'method_not_found'
                ? 'upgrade'
                : code === 'machine_not_connected'
                  ? 'offline'
                  : 'failed',
            )
          ) : result?.status === 'inspected' ? (
            <>
              <p>{t('driver', { version: result.version })}</p>
              <p>
                {t('browser')} · {t(result.browser ? 'found' : 'incomplete')}
              </p>
              <p>
                {t('desktop')} · {t(result.desktop ? 'found' : 'incomplete')}
              </p>
            </>
          ) : result ? (
            t(result.status)
          ) : null}
        </div>
      )}
    </li>
  )
}

export function LinkInventory() {
  const t = useTranslations('linkInventory')
  const [open, setOpen] = useState(false)
  const devices = useMachines(open ? 10000 : false, open)
  return (
    <details
      className="rounded-lg border px-3 py-2 text-sm"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="cursor-pointer py-2 font-medium">{t('title')}</summary>
      {open && (
        <>
          <p className="text-muted-foreground pb-2">{t('scope')}</p>
          {devices.isError ? (
            <p role="alert">{t('failed')}</p>
          ) : devices.isPending ? (
            <p role="status">{t('loading')}</p>
          ) : devices.data.length === 0 ? (
            <p>{t('empty')}</p>
          ) : (
            <ul>
              {devices.data.map((machine) => (
                <Device
                  key={JSON.stringify([
                    machine.id,
                    machine.device_id,
                    machine.host,
                    machine.first_host,
                    machine.status,
                    machine.agent_version,
                  ])}
                  machine={machine}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </details>
  )
}
