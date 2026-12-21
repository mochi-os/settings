// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { UserSessions } from './sessions'

const state = vi.hoisted(() => ({
  navigate: vi.fn(),
  success: vi.fn(),
  revoked: [] as string[],
  data: null as unknown,
}))

vi.mock('@mochi/web', async (original) => ({
  ...(await original<typeof import('@mochi/web')>()),
  shellNavigateTop: state.navigate,
  toast: { success: state.success, error: vi.fn() },
}))

const token = (
  hash: string,
  kind: 'signin' | 'password',
  name: string,
  device = ''
) => ({
  hash,
  name,
  created: 1,
  used: 2,
  expires: 0,
  kind,
  client: { id: 'c1', name: kind === 'signin' ? name : '', website: '' },
  account: 'f1',
  address: 'alice@example.com',
  network: 'fediverse',
  device,
})

const session = (
  id: string,
  agent: string,
  current = false,
  address = '127.0.0.1'
) => ({
  id,
  address,
  agent,
  created: 1,
  accessed: current ? 3 : 2,
  expires: 9,
  current,
})

const sessions = {
  sessions: [session('a', 'Firefox', true), session('b', 'Chrome')],
  signins: [token('s1', 'signin', 'Ivory', 'phone')],
  passwords: [token('p1', 'password', 'Laptop')],
}

// The page's own naming of agents, as it ships; only the data is stood in.
vi.mock('@/hooks/use-account', async (original) => ({
  ...(await original<typeof import('@/hooks/use-account')>()),
  useSessions: () => ({
    data: state.data,
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  }),
  useRevokeSession: () => ({
    mutate: (_id: string, options: { onSuccess: () => void }) =>
      options.onSuccess(),
    isPending: false,
  }),
  useRevokeToken: () => ({
    mutate: (hash: string, options: { onSuccess: () => void }) => {
      state.revoked.push(hash)
      options.onSuccess()
    },
    isPending: false,
  }),
}))

function revoke(agent: string) {
  const row = screen.getByText(agent).closest('tr') as HTMLElement
  fireEvent.click(within(row).getByRole('button', { name: /Revoke session/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Revoke' }))
}

describe('Revoking a session', () => {
  beforeEach(() => {
    i18n.load('en', {})
    i18n.activate('en')
    state.navigate.mockReset()
    state.success.mockReset()
    state.revoked.length = 0
    state.data = sessions
    render(
      <I18nProvider i18n={i18n}>
        <UserSessions />
      </I18nProvider>
    )
  })

  it('leaves for the sign-in page when the session is this one', () => {
    revoke('Firefox')
    // Every request after this is refused, so staying would strand the page.
    expect(state.navigate).toHaveBeenCalledWith('/?signedout=1')
  })

  it('stays when another session is revoked', () => {
    revoke('Chrome')
    expect(state.navigate).not.toHaveBeenCalled()
    expect(state.success).toHaveBeenCalled()
  })

  it('lists the apps signed in and the minted passwords with their accounts', () => {
    expect(screen.getByText('Apps signed in')).toBeTruthy()
    expect(screen.getByText('Ivory')).toBeTruthy()
    expect(screen.getByText('phone')).toBeTruthy()
    expect(screen.getByText('Passwords')).toBeTruthy()
    expect(screen.getByText('Laptop')).toBeTruthy()
    expect(screen.getAllByText('alice@example.com')).toHaveLength(2)
  })

  it('revokes a sign-in by its hash and stays on the page', () => {
    const row = screen.getByText('Ivory').closest('tr') as HTMLElement
    fireEvent.click(within(row).getByRole('button', { name: /Revoke/ }))
    expect(screen.getByText('Revoke this sign-in?')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }))
    expect(state.revoked).toEqual(['s1'])
    expect(state.navigate).not.toHaveBeenCalled()
    expect(state.success).toHaveBeenCalledWith('Sign-in revoked')
  })

  it('lists no app tokens where the server cannot', () => {
    expect(screen.queryByText('Tokens')).toBeNull()
  })
})

const chrome =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36'
const mac =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_1) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36'
const phone =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.1 Mobile/15E148 Safari/604.1'

const minted = (hash: string, name: string, app: string, used: number) => ({
  hash,
  name,
  created: 1,
  used,
  expires: 0,
  app: { id: app.toLowerCase(), name: app },
})

describe('Where each session is from, and every app token', () => {
  beforeEach(() => {
    i18n.load('en', {})
    i18n.activate('en')
    state.success.mockReset()
    state.revoked.length = 0
    state.data = {
      sessions: [
        session('a', chrome, true, '198.51.100.7'),
        session('b', mac, false, '203.0.113.4'),
        session('c', phone, false, '192.0.2.1'),
        session('d', 'okhttp/4.12.0', false, '192.0.2.9'),
      ],
      signins: [],
      passwords: [],
      tokens: [
        minted('t1', 'Git on laptop', 'Repositories', 5),
        minted('t2', 'Thunderbird', 'Calendars', 1),
        minted('t3', 'Git on desktop', 'Repositories', 9),
      ],
    }
    render(
      <I18nProvider i18n={i18n}>
        <UserSessions />
      </I18nProvider>
    )
  })

  it('tells two sessions of one browser apart by their system and address', () => {
    expect(screen.getByText('Windows · 198.51.100.7')).toBeTruthy()
    expect(screen.getByText('macOS · 203.0.113.4')).toBeTruthy()
    expect(screen.getByText('iOS · 192.0.2.1')).toBeTruthy()
  })

  it('names the Android client, not an unknown browser', () => {
    expect(screen.getByText('Android client')).toBeTruthy()
    expect(screen.getByText('192.0.2.9')).toBeTruthy()
    expect(screen.queryByText('Unknown browser')).toBeNull()
  })

  it('lists every app token grouped under its app, the apps by name', () => {
    expect(screen.getByText('Tokens')).toBeTruthy()
    const rows = screen
      .getAllByRole('row')
      .filter((row) =>
        ['Git on laptop', 'Thunderbird', 'Git on desktop'].some((name) =>
          within(row).queryByText(name)
        )
      )
    // Calendars before Repositories; within Repositories the latest used
    // first, the app named once across its rows.
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringContaining('Calendars'),
      expect.stringContaining('Git on desktop'),
      expect.stringContaining('Git on laptop'),
    ])
    expect(within(rows[1]).getByText('Repositories')).toBeTruthy()
    expect(within(rows[2]).queryByText('Repositories')).toBeNull()
    expect(
      within(rows[1]).getByText('Repositories').closest('td')
    ).toHaveAttribute('rowspan', '2')
  })

  it('revokes an app token by its hash', () => {
    const row = screen.getByText('Thunderbird').closest('tr') as HTMLElement
    fireEvent.click(within(row).getByRole('button', { name: /Revoke/ }))
    expect(screen.getByText('Revoke this token?')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }))
    expect(state.revoked).toEqual(['t2'])
    expect(state.success).toHaveBeenCalledWith('Token revoked')
  })
})
