'use client'
import { useMutation } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useWorkbench } from '@/lib/workbench/context'
import { commissionRoute } from '@/lib/workbench/routes'
import { issueLocation, type Target } from '@/lib/workbench/resource-returns'

export function ResourceLink({
  owner,
  target,
  label,
}: {
  owner: string
  target: Target
  label: string
}) {
  const { user, locale, csrfToken } = useWorkbench()
  const t = useTranslations('resourceReturn')
  const router = useRouter()
  const request = useMutation({
    mutationFn: () => issueLocation(target, owner, csrfToken),
    retry: false,
    gcTime: 0,
  })
  if (!owner || owner !== user?.actorId) return null
  return (
    <>
      <button
        type="button"
        disabled={request.isPending}
        className="min-h-10 text-sm whitespace-normal underline underline-offset-4"
        onClick={() =>
          request.mutate(undefined, {
            onSuccess: (r) =>
              router.push(
                commissionRoute(locale, { ...r, id: r.commission_id }) +
                  '&resource=' +
                  encodeURIComponent(r.reference),
              ),
          })
        }
      >
        {request.isPending ? t('checking') : label}
      </button>
      {request.isError && <p role="alert">{t('unavailable')}</p>}
    </>
  )
}
