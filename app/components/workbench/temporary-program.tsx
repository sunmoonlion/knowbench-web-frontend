'use client'

import dynamic from 'next/dynamic'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import type { Components } from 'react-markdown'
import { Markdown } from '@/components/common/markdown'
import { Button } from '@/components/ui/button'
import { useWorkbench } from '@/lib/workbench/context'

const Review = dynamic(() => import('./temporary-program-review'))

export function SaveProgram({ code }: { code: string }) {
  const { user } = useWorkbench()
  if (!user?.actorId || !code.trim()) return null
  return <Offer key={user.actorId} code={code} />
}

function Offer({ code }: { code: string }) {
  const t = useTranslations('temporaryProgram')
  const [review, setReview] = useState<string>()
  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setReview(code)}>
        {t('open')}
      </Button>
      {review && <Review code={review} close={() => setReview(undefined)} />}
    </>
  )
}

const codeBlocks: Components = {
  pre({ node, children }) {
    const code = node?.children.length === 1 && node.children[0]
    const classes =
      code && code.type === 'element' && code.tagName === 'code' && code.properties.className
    const literal =
      code && code.type === 'element' && code.children.length === 1 && code.children[0]
    return (
      <>
        <pre>{children}</pre>
        {Array.isArray(classes) &&
          classes.some((c) => /^language-(py|python|python3)$/i.test(String(c))) &&
          literal &&
          literal.type === 'text' && <SaveProgram code={literal.value} />}
      </>
    )
  },
}

export function ConversationMarkdown({
  personal,
  children,
}: {
  personal: boolean
  children: string
}) {
  return <Markdown components={personal ? codeBlocks : undefined}>{children}</Markdown>
}
