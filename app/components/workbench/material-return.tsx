'use client'

import { useQuery } from '@tanstack/react-query'
import { useNow, useTranslations } from 'next-intl'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { useEffect } from 'react'
import { RequestFailure } from '@/components/common/request-failure'
import { Button } from '@/components/ui/button'
import { materialTarget } from '@/lib/workbench/routes'
import { useWorkbench } from '@/lib/workbench/context'
import { lookupMaterial, materialOrigin, type Origin } from '@/lib/workbench/material-uses'
import {
  lostMaterialAccess,
  MaterialWithdrawal,
  MethodPath,
  useMaterialWithdrawal,
} from './material-withdrawal'

type Props = { project: string | null; conversation: string }

export function MaterialReturn({ where }: { where?: Props }): React.JSX.Element {
  const { user } = useWorkbench()
  const t = useTranslations('capabilities')
  const params = useSearchParams()
  const targets = params.getAll('material_use')
  const commissions = params.getAll('commission')
  const origin = where
    ? {
        project_id: where.project,
        session_id: where.conversation,
        commission_id: commissions[0] ?? null,
      }
    : undefined
  const valid = where
    ? commissions.length <= 1 &&
      [...params.keys()].every((k) => k === 'material_use' || k === 'commission')
    : params.getAll('from').length === 1 &&
      params.get('from') === 'knowbase' &&
      [...params.keys()].every((k) => k === 'material_use' || k === 'from')
  if (!valid || targets.length !== 1 || !materialTarget(targets[0]) || !user?.actorId)
    return (
      <p role="alert" className="p-4">
        {t('materialDenied')}
      </p>
    )
  return (
    <Original
      key={JSON.stringify([user.actorId, targets[0], origin])}
      owner={user.actorId}
      value={targets[0]}
      origin={origin}
    />
  )
}

function Original({
  owner,
  value,
  origin,
}: {
  owner: string
  value: string
  origin?: Origin
}): React.JSX.Element {
  const { locale } = useWorkbench()
  const t = useTranslations('capabilities')
  const router = useRouter()
  const now = useNow({ updateInterval: 1000 })
  const query = useQuery({
    queryKey: ['workbench', 'material-use', owner, value, origin],
    queryFn: () => lookupMaterial(value, origin),
    retry: false,
    gcTime: 0,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: 'always',
    refetchInterval: ({ state }): number | false => (state.error || !origin ? false : 30000),
  })
  const row = query.data
  const source = row?.receipt
  const action = useMaterialWithdrawal(source, query.refetch)
  const receipt = action.receipt
  const href = row ? materialOrigin(locale, row) : null
  useEffect(() => {
    if (!origin && href && query.isSuccess && !query.isFetching)
      router.replace(
        href + (href.includes('?') ? '&' : '?') + 'material_use=' + encodeURIComponent(value),
      )
  }, [origin, href, query.isSuccess, query.isFetching, router, value])
  if (lostMaterialAccess(query.error))
    return (
      <p className="p-4" role="alert">
        {t('materialDenied')}
      </p>
    )
  const proven = receipt?.state === 'revoked' && receipt.withdrawal_id
  if (query.isError && (!origin || !row || (!proven && !action.unknown)))
    return <RequestFailure error={query.error} retry={() => void query.refetch()} />
  if (!origin || !row || !receipt || !href)
    return (
      <p className="p-4" role="status">
        {t('loadingApproval')}
      </p>
    )
  const active = receipt.state === 'active' && Date.parse(receipt.expires_at) > now.getTime()
  const target = 'read' in receipt ? receipt.read : receipt
  return (
    <main className="min-h-0 min-w-0 flex-1 overflow-y-auto">
      <article className="mx-auto max-w-2xl space-y-4 p-4 pb-10 text-sm [overflow-wrap:anywhere] sm:p-6">
        <Link className="inline-flex min-h-11 items-center underline" href={href}>
          {t('materialGoBack')}
        </Link>
        <h1 className="text-lg font-semibold">{t('materialReturn')}</h1>
        {query.isError && (
          <p role="alert">{proven ? t('materialUnavailable') : t('materialChanged')}</p>
        )}
        <p className="font-medium">
          {t('materialVersion', { id: target.material_id, version: target.version_no })}
        </p>
        <p>{t('materialReference', { id: row.task_id ?? row.session_id })}</p>
        {'read' in receipt ? (
          <>
            <p>{receipt.read.purpose}</p>
            <MethodPath read={receipt.read} />
          </>
        ) : (
          <p>{t(receipt.scope === 'format' ? 'itemFormat' : 'itemContent')}</p>
        )}
        <p>{t('materialExpiry', { time: new Date(receipt.expires_at).toLocaleString(locale) })}</p>
        {row.closed && <p>{t('materialClosed')}</p>}
        <div className="bg-card space-y-2 rounded-xl border p-4">
          <MaterialWithdrawal
            state={action}
            active={active}
            disabled={query.isFetching || query.isError}
            closed={row.closed}
          />
        </div>
        {!action.unknown && (
          <Button
            variant="outline"
            disabled={action.pending || query.isFetching}
            onClick={() => void query.refetch()}
          >
            {t('materialCheck')}
          </Button>
        )}
      </article>
    </main>
  )
}
