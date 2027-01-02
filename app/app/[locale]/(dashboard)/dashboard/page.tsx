import { notFound, redirect } from 'next/navigation'
import { z } from 'zod'

import { verificationReference } from '@/contracts/workbench-v2'
import { materialTarget } from '@/lib/workbench/routes'
import { requireBrowserSession } from '@/lib/server/auth-session'

export const dynamic = 'force-dynamic'
export const revalidate = 0

// 登录之后默认到这里。knowbench 的首页是工作台：直接过去。
export default async function DashboardPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}): Promise<never> {
  const { locale } = await params
  const query = await searchParams
  let suffix = ''
  if ('verification' in query) {
    const value = verificationReference.safeParse(query.verification)
    if (!value.success || query.from !== 'knowbase' || Object.keys(query).length !== 2) notFound()
    suffix = '?verification=' + value.data + '&from=knowbase'
  } else if ('material_use' in query) {
    const value = query.material_use
    if (
      typeof value !== 'string' ||
      !materialTarget(value) ||
      query.from !== 'knowbase' ||
      Object.keys(query).length !== 2
    )
      notFound()
    suffix = '?material_use=' + value + '&from=knowbase'
  } else if ('reading' in query) {
    const reference = z.uuid().safeParse(query.reading)
    if (!reference.success || query.from !== 'knowbase' || Object.keys(query).length !== 2)
      notFound()
    suffix = '?reading=' + reference.data + '&from=knowbase'
  } else if ('report' in query || 'ref' in query) {
    const key = 'report' in query ? 'report' : 'ref'
    const id = z.uuid().safeParse(query[key])
    if (!id.success || Object.keys(query).length !== 1) notFound()
    suffix = `?${key}=${id.data}`
  }
  await requireBrowserSession(locale, `/${locale}/dashboard` + suffix)
  redirect(`/${locale}/workbench` + suffix)
}
