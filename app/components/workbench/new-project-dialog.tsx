'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { createdProjectSchema } from '@/contracts/workbench-v2'
import { useWorkbench } from '@/lib/workbench/context'
import { getJson, sendJson, seg, WorkbenchError } from '@/lib/workbench/http'
import { workbenchKeys } from '@/lib/workbench/queries'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: (project: string) => void
}

// Only an operation ID survives reload. Recovery always asks the server as the
// current actor. A failed recovery never creates anything on its own.
function remember(key: string | null, request: string | null) {
  if (!key) return
  try {
    if (request) sessionStorage.setItem(key, request)
    else sessionStorage.removeItem(key)
  } catch {
    /* Storage disabled. The in-memory key still covers a retry. */
  }
}

export function NewProjectDialog(props: Props) {
  const { user } = useWorkbench()
  if (!props.open) return null
  return (
    <ProjectForm
      key={user?.actorId}
      {...props}
      storageKey={user?.actorId ? 'workbench:project-request:' + user.actorId : null}
    />
  )
}

function ProjectForm({
  onOpenChange,
  onCreated,
  storageKey,
}: Props & { storageKey: string | null }) {
  const t = useTranslations('projects.new')
  const { csrfToken } = useWorkbench()
  const client = useQueryClient()
  const [title, setTitle] = useState('')
  const [lookup, setLookup] = useState<string | null>(() => {
    try {
      return storageKey ? sessionStorage.getItem(storageKey) : null
    } catch {
      return null
    }
  })
  const request = useRef(lookup)
  const submitting = useRef(false)
  const previous = useQuery({
    queryKey: ['workbench', 'project-request', lookup],
    enabled: !!lookup,
    queryFn: () =>
      getJson(createdProjectSchema, '/api/workbench/projects/requests/' + seg(lookup!)),
    gcTime: 0,
    retry: false,
  })
  const create = useMutation({
    mutationFn: (input: { request_id: string; title: string }) =>
      sendJson(createdProjectSchema, '/api/workbench/projects', { csrfToken, body: input }),
    retry: false,
  })
  const finish = async (id: string) => {
    await client.invalidateQueries({ queryKey: workbenchKeys.projects })
    remember(storageKey, null)
    onCreated(id)
  }
  const missing = previous.error instanceof WorkbenchError && previous.error.status === 404
  const canSend = !!title.trim() && !create.isPending && (!lookup || missing)
  async function submit() {
    if (!canSend || submitting.current) return
    submitting.current = true
    const request_id = request.current ?? crypto.randomUUID()
    request.current = request_id
    remember(storageKey, request_id)
    try {
      const result = await create.mutateAsync({ request_id, title: title.trim() })
      if (result.archived) setLookup(request_id)
      else await finish(result.id)
    } catch {
      if (lookup === request_id) await previous.refetch()
      else setLookup(request_id)
    } finally {
      submitting.current = false
    }
  }
  function clear() {
    request.current = null
    remember(storageKey, null)
    setLookup(null)
    create.reset()
  }
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!create.isPending) onOpenChange(next)
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('hint')}</DialogDescription>
        </DialogHeader>
        {lookup && previous.data ? (
          <div className="space-y-4">
            <p role="status">
              {t(previous.data.archived ? 'archived' : 'found', { title: previous.data.title })}
            </p>
            <DialogFooter>
              <Button variant="outline" onClick={clear}>
                {t('another')}
              </Button>
              {!previous.data.archived && (
                <Button onClick={() => void finish(previous.data.id)}>{t('use')}</Button>
              )}
            </DialogFooter>
          </div>
        ) : lookup && !missing ? (
          previous.isError ? (
            <div role="alert">
              {t('unavailable')}{' '}
              <Button variant="outline" onClick={() => void previous.refetch()}>
                {t('check')}
              </Button>
            </div>
          ) : (
            <p role="status">{t('checking')}</p>
          )
        ) : (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault()
              void submit()
            }}
          >
            <label className="block space-y-2 text-sm">
              <span>{t('name')}</span>
              <Input
                value={title}
                maxLength={200}
                required
                disabled={create.isPending}
                onChange={(event) => setTitle(event.target.value)}
              />
            </label>
            {missing && <p role="alert">{t('retry')}</p>}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={create.isPending}
                onClick={() => onOpenChange(false)}
              >
                {t('cancel')}
              </Button>
              <Button type="submit" disabled={!canSend}>
                {t(create.isPending ? 'busy' : 'submit')}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
