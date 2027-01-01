// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { SystemUsers } from './users'

const create = vi.fn()
const request = vi.fn()
const idle = { mutate: vi.fn(), isPending: false }
const listed = vi.hoisted(() => ({ count: 0, users: [] as object[] }))
const sessions = vi.hoisted(() => ({
  data: undefined as { sessions: [] } | undefined,
  error: null as Error | null,
  refetch: vi.fn(),
}))

vi.mock('@/hooks/use-system-users', () => ({
  systemUsersOpening: {
    limit: 25,
    offset: 0,
    search: '',
    sort: 'username',
    order: 'asc',
  },
  useSystemUsersData: () => ({
    data: { users: listed.users, count: listed.count },
    isLoading: false,
    ErrorComponent: null,
    refetch: vi.fn(),
  }),
  useCreateUser: () => ({ mutate: create, isPending: false }),
  useUpdateUser: () => idle,
  useDeleteUser: () => idle,
  useSuspendUser: () => idle,
  useActivateUser: () => idle,
  useUnlockUser: () => idle,
  useUserSessions: () => ({ ...sessions, isLoading: false }),
  useRevokeUserSessions: () => idle,
}))

vi.mock('@/hooks/use-account', () => ({
  useAccountData: () => ({
    data: { identity: { username: 'admin@example.com' } },
  }),
  useAgentName: () => () => '',
}))

vi.mock('@/lib/use-step-up', () => ({
  useStepUp: () => ({ request, dialog: null }),
}))

// Opens the create dialog, fills it in and submits it.
function submit(role: string) {
  render(
    <I18nProvider i18n={i18n}>
      <SystemUsers />
    </I18nProvider>
  )
  // The header and the empty list each offer it; either opens the dialog.
  fireEvent.click(screen.getAllByRole('button', { name: 'Add user' })[0])
  fireEvent.change(screen.getByLabelText('Email'), {
    target: { value: 'new@example.com' },
  })
  // The select's hidden native element carries the form value.
  const select = document.querySelector('select') as HTMLSelectElement
  fireEvent.change(select, { target: { value: role } })
  fireEvent.click(screen.getByRole('button', { name: 'Create user' }))
}

describe('Create user', () => {
  beforeEach(() => {
    i18n.load('en', {})
    i18n.activate('en')
    create.mockReset()
    request.mockReset()
  })

  it('creates an administrator only after a step-up, sending its proof', () => {
    submit('administrator')
    expect(request).toHaveBeenCalledTimes(1)
    expect(create).not.toHaveBeenCalled()

    const verified = request.mock.calls[0][0] as (token: string) => void
    verified('proof')
    expect(create).toHaveBeenCalledWith(
      { username: 'new@example.com', role: 'administrator', token: 'proof' },
      expect.anything()
    )
  })

  it('creates an ordinary user with no step-up', () => {
    submit('user')
    expect(request).not.toHaveBeenCalled()
    expect(create).toHaveBeenCalledWith(
      { username: 'new@example.com', role: 'user', token: undefined },
      expect.anything()
    )
  })
})

describe('Users header', () => {
  it('counts the users in the reader’s number format', () => {
    i18n.load('en', {})
    i18n.activate('en')
    listed.count = 1234
    try {
      render(
        <I18nProvider i18n={i18n}>
          <SystemUsers />
        </I18nProvider>
      )
      expect(screen.getByText('(1,234)')).toBeTruthy()
    } finally {
      listed.count = 0
    }
  })
})

describe('Sessions of a user', () => {
  beforeEach(() => {
    i18n.load('en', {})
    i18n.activate('en')
    listed.users = [
      {
        uid: 'u1',
        username: 'ann@example.com',
        role: 'user',
        status: 'active',
      },
    ]
    listed.count = 1
    sessions.data = undefined
    sessions.error = null
    sessions.refetch.mockReset()
    return () => {
      listed.users = []
      listed.count = 0
      sessions.data = undefined
      sessions.error = null
    }
  })

  function manage() {
    render(
      <I18nProvider i18n={i18n}>
        <SystemUsers />
      </I18nProvider>
    )
    fireEvent.keyDown(
      screen.getByRole('button', { name: 'Open user actions' }),
      { key: 'Enter' }
    )
    fireEvent.click(screen.getByRole('menuitem', { name: 'Manage sessions' }))
  }

  it('says a load failed and offers to try again, rather than that there are none', () => {
    sessions.error = new Error('sessions are down')
    manage()
    expect(screen.getByText('sessions are down')).toBeTruthy()
    expect(screen.queryByText('No active sessions')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(sessions.refetch).toHaveBeenCalled()
  })

  it('says there are none once the list says so', () => {
    sessions.data = { sessions: [] }
    manage()
    expect(screen.getByText('No active sessions')).toBeTruthy()
  })
})
