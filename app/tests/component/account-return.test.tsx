import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MenuOwner } from '@/components/platform/owner-boundary'
import { AccountMenu } from '@/components/platform/account-menu'

const actor = crypto.randomUUID()
const item = 'da26f59d-70be-46b1-aa71-5131b571b61d'
const project = '07d4eda6-49d9-4812-bbc1-297cf83e2b13'
const thread = 'cdd1bcef-d87d-4584-95d1-d9b3aba2210e'
const page = 'workbench/projects/' + project + '/c/' + thread
const visits: unknown[] = []
beforeEach(() => {
  vi.stubGlobal('open', () => null)
  vi.stubGlobal('fetch', async (url: string, req: RequestInit) => {
    if (url.endsWith('/cross-app/links'))
      return Response.json({
        app: 'knowbench',
        targets: { knowservice: { web_base_url: 'https://service.example' } },
      })
    if (url.endsWith('/personal-card'))
      return Response.json({
        actor_id: actor,
        display_name: null,
        revision: 1,
        mail_revision: 1,
        reminder: 0,
      })
    if (url.endsWith('/visits')) {
      visits.push(JSON.parse(String(req.body)))
      return Response.json({ ref: project, expires: 2000000000 })
    }
    throw Error('Unexpected request')
  })
})
afterEach(() => {
  visits.length = 0
  history.replaceState(null, '', '/')
  vi.unstubAllGlobals()
})

async function visit(path: string, owner: string | null = actor): Promise<void> {
  history.replaceState(null, '', '/en/' + path)
  const { container } = render(
    <MenuOwner.Provider value={owner}>
      <AccountMenu locale="en" csrfToken="test" />
    </MenuOwner.Provider>,
  )
  const dialog = container.querySelector('dialog')!
  dialog.showModal = () => {
    dialog.open = true
  }
  fireEvent.click(screen.getByRole('button', { name: 'Account menu' }))
  fireEvent.click(await screen.findByRole('button', { name: 'User center' }))
}

it.each([
  [page, { interaction: item }],
  [page, { commission: item, resource: project }],
  [page, { commission: item, report: project }],
  ['workbench/projects/' + project + '/expert/new', { formalMatch: item, from: thread }],
  ['workbench/agents', { tab: 'external', connection: item }],
] as const)('keeps only current selectors on %s', async (where, selectors) => {
  await visit(
    where +
      '?' +
      new URLSearchParams(selectors) +
      '&draft=private&task=old&conversation=old#secret',
  )
  const link = await screen.findByText('Open in a new tab')
  expect(link.getAttribute('href')).not.toContain(item)
  expect(visits).toEqual([
    { locale: 'en', section: 'profile', page: where, selectors, operation_id: expect.any(String) },
  ])
})
it('keeps the upload task, excluding the remote application from the conversation field', async () => {
  await visit('workbench?from=knowbase&ref=' + item)
  await screen.findByText('Open in a new tab')
  expect(visits).toMatchObject([{ selectors: { ref: item } }])
})
it.each(['interaction=x&interaction=y', 'commission=', 'interaction=x%2Fy'])(
  'never guesses a step for %s',
  async (query) => {
    await visit(page + '?' + query)
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save your place')
    expect(visits).toEqual([])
  },
)

it('does not register a position when the browser owner is unavailable', async () => {
  await visit(page, null)
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save your place')
  expect(visits).toEqual([])
})
