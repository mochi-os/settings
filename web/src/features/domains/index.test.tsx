// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Domains } from './index'

const route = {
  domain: 'example.com',
  path: '/blog',
  method: 'entity',
  target: 'e1',
  target_name: 'Blog',
  context: '',
  priority: 0,
  enabled: 1,
  created: 0,
  updated: 0,
  manageable: true,
}

const state = vi.hoisted(() => ({
  count: 1,
  admin: true,
  // What the domain's row adds to or changes from the one listed.
  row: {} as Record<string, unknown>,
  routes: [] as Record<string, unknown>[],
  entities: [] as { id: string; name: string }[],
  change: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  delegate: vi.fn(),
  stepUp: vi.fn((run: (token: string) => void) => run('proof')),
}))

vi.mock('@/lib/use-step-up', () => ({
  useStepUp: () => ({ request: state.stepUp, dialog: null }),
}))

const idle = { mutate: vi.fn(), isPending: false }
const query = (data: unknown) => ({
  data,
  isLoading: false,
  error: null,
  refetch: vi.fn(),
})

vi.mock('@/hooks/use-domains', () => ({
  useDomainsData: () =>
    query({
      domains: [
        {
          domain: 'example.com',
          verified: 1,
          token: 'secret',
          tls: 1,
          certificate: false,
          https: true,
          created: 0,
          updated: 0,
          ...state.row,
        },
      ],
      delegations: [],
      count: state.count,
      admin: state.admin,
    }),
  useDomainDetails: (domain: string) =>
    query(
      domain
        ? {
            domain: { domain },
            routes: state.routes,
            delegations: [],
            admin: state.admin,
          }
        : undefined
    ),
  useCreateDomain: () => idle,
  useUpdateDomain: () => ({ mutate: state.change, isPending: false }),
  useDeleteDomain: () => ({ mutate: state.remove, isPending: false }),
  useVerifyDomain: () => idle,
  useCreateRoute: () => idle,
  useUpdateRoute: () => ({ mutate: state.update, isPending: false }),
  useDeleteRoute: () => idle,
  useCreateDelegation: () => ({ mutate: state.delegate, isPending: false }),
  useDeleteDelegation: () => idle,
  useUserSearch: (search: string) =>
    query(
      search.length >= 2
        ? [
            { uid: 'u1', username: 'ada@example.com', role: 'administrator' },
            { uid: 'u2', username: 'bob@example.com', role: 'user' },
          ]
        : undefined
    ),
  useApps: () => query([]),
  useEntities: () => query(state.entities),
}))

function show() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <I18nProvider i18n={i18n}>
        <Domains />
      </I18nProvider>
    </QueryClientProvider>
  )
}

function expand() {
  const header = screen.getByRole('button', { name: /example\.com/ })
  fireEvent.click(header)
  return header
}

describe('Domains', () => {
  beforeEach(() => {
    i18n.load('en', {})
    i18n.activate('en')
    state.count = 1
    state.admin = true
    state.row = {}
    state.routes = [route]
    state.entities = []
    state.change.mockReset()
    state.update.mockReset()
    state.remove.mockReset()
    state.delegate.mockReset()
    state.stepUp.mockReset()
    state.stepUp.mockImplementation((run: (token: string) => void) =>
      run('proof')
    )
  })

  it('expands a domain from a real button, so the keyboard reaches it', () => {
    show()
    const header = screen.getByRole('button', { name: /example\.com/ })
    expect(header.tagName).toBe('BUTTON')
    expect(header).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(header)
    expect(header).toHaveAttribute('aria-expanded', 'true')
  })

  it("shows a route's method by its label, not its raw value", () => {
    show()
    expand()
    const row = screen.getByText('/blog').closest('tr') as HTMLElement
    expect(within(row).getByText('Entity')).toBeInTheDocument()
    expect(within(row).queryByText('entity')).toBeNull()
  })

  it("names a found user's role in words", () => {
    show()
    expand()
    fireEvent.click(screen.getByRole('button', { name: 'Add delegation' }))
    const field = screen.getByPlaceholderText('Search for a user')
    fireEvent.focus(field)
    fireEvent.change(field, { target: { value: 'ad' } })
    const ada = screen.getByText('ada@example.com').closest('button')!
    expect(within(ada).getByText('Administrator')).toBeInTheDocument()
    const bob = screen.getByText('bob@example.com').closest('button')!
    expect(within(bob).getByText('User')).toBeInTheDocument()
    expect(screen.queryByText('administrator')).toBeNull()
  })

  it('counts the domains in the reader’s number format', () => {
    state.count = 1234
    show()
    expect(screen.getByText('(1,234)')).toBeInTheDocument()
  })

  it('offers Edit and Delete only on the routes the viewer may change', () => {
    state.admin = false
    state.routes = [route, { ...route, path: '/blog/admin', manageable: false }]
    show()
    expand()
    const own = screen.getByText('/blog').closest('tr') as HTMLElement
    expect(within(own).getByRole('button', { name: 'Edit route' })).toBeTruthy()
    expect(
      within(own).getByRole('button', { name: 'Delete route' })
    ).toBeTruthy()
    const theirs = screen.getByText('/blog/admin').closest('tr') as HTMLElement
    expect(
      within(theirs).queryByRole('button', { name: 'Edit route' })
    ).toBeNull()
    expect(
      within(theirs).queryByRole('button', { name: 'Delete route' })
    ).toBeNull()
  })

  it("keeps a route's own target as the choice where the list lacks it, and leaves it out of the save", async () => {
    // A delegate's entity, which is not among the administrator's own.
    state.entities = [{ id: 'mine', name: 'Mine' }]
    show()
    expand()
    fireEvent.click(screen.getByRole('button', { name: 'Edit route' }))
    const target = (await screen.findByLabelText('Target')) as HTMLSelectElement
    expect(target.value).toBe('e1')
    expect(within(target).getByRole('option', { name: 'Blog' })).toBeTruthy()
    // The form submits, its required target being selected.
    expect(target.checkValidity()).toBe(true)
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Priority'), {
        target: { value: '5' },
      })
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    })
    expect(state.update).toHaveBeenCalledTimes(1)
    expect(state.update.mock.calls[0][0]).toEqual({
      domain: 'example.com',
      path: '/blog',
      priority: 5,
      enabled: true,
    })
  })

  it('deletes a domain only with a step-up, whose proof the request carries', async () => {
    show()
    expand()
    const remove = async () => {
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
      })
      await act(async () => {
        fireEvent.click(
          await screen.findByRole('button', { name: 'Delete domain' })
        )
      })
    }
    // A step-up dismissed deletes nothing.
    state.stepUp.mockImplementationOnce(() => {})
    await remove()
    expect(state.remove).not.toHaveBeenCalled()
    await remove()
    expect(state.stepUp).toHaveBeenCalledTimes(2)
    expect(state.remove.mock.calls[0][0]).toEqual({
      domain: 'example.com',
      token: 'proof',
    })
  })

  it('delegates a path only with a step-up, whose proof the request carries', async () => {
    show()
    expand()
    fireEvent.click(screen.getByRole('button', { name: 'Add delegation' }))
    fireEvent.change(screen.getByLabelText('Path'), {
      target: { value: '/blog' },
    })
    const field = screen.getByPlaceholderText('Search for a user')
    fireEvent.focus(field)
    fireEvent.change(field, { target: { value: 'bo' } })
    fireEvent.click(screen.getByText('bob@example.com'))
    const submit = screen
      .getAllByRole('button', { name: 'Add delegation' })
      .find((button) => button.getAttribute('type') === 'submit')!
    // A step-up dismissed delegates nothing.
    state.stepUp.mockImplementationOnce(() => {})
    await act(async () => {
      fireEvent.click(submit)
    })
    expect(state.delegate).not.toHaveBeenCalled()
    await act(async () => {
      fireEvent.click(submit)
    })
    expect(state.delegate.mock.calls[0][0]).toEqual({
      domain: 'example.com',
      path: '/blog',
      owner: 'u2',
      token: 'proof',
    })
  })

  it('opens a domain the server set up automatically to everyone’s handles', () => {
    state.row = { automatic: true }
    show()
    expand()
    fireEvent.click(screen.getByRole('button', { name: 'Open to everyone' }))
    expect(state.change).toHaveBeenCalledTimes(1)
    expect(state.change.mock.calls[0][0]).toEqual({
      domain: 'example.com',
      automatic: false,
    })
  })

  it('offers no opening for a domain set up by hand, one routed to an owner, or to a delegate', () => {
    const offered = () => {
      const view = render(
        <QueryClientProvider client={new QueryClient()}>
          <I18nProvider i18n={i18n}>
            <Domains />
          </I18nProvider>
        </QueryClientProvider>
      )
      fireEvent.click(
        within(view.container).getByRole('button', { name: /example\.com/ })
      )
      const found = within(view.container).queryByRole('button', {
        name: 'Open to everyone',
      })
      view.unmount()
      return found !== null
    }
    // Set up by hand, or by an older core, which sends no field.
    state.row = { automatic: false }
    expect(offered()).toBe(false)
    state.row = {}
    expect(offered()).toBe(false)
    // A route over the whole domain, as stored now and in an older row.
    state.row = { automatic: true }
    for (const path of ['/', '']) {
      state.routes = [route, { ...route, path }]
      expect(offered()).toBe(false)
    }
    // A route under it alone leaves it unowned.
    state.routes = [route]
    expect(offered()).toBe(true)
    state.admin = false
    expect(offered()).toBe(false)
    expect(state.change).not.toHaveBeenCalled()
  })
})
