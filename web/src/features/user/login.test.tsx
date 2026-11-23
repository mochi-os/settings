// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { UserLogin } from './login'

const state = vi.hoisted(() => ({
  rename: vi.fn(),
  finish: vi.fn(),
  request: vi.fn(),
  methods: {} as Record<string, unknown>,
  identities: [] as unknown[],
}))

vi.mock('@mochi/web', async (original) => ({
  ...(await original<typeof import('@mochi/web')>()),
  shellWebauthnCreate: vi.fn().mockResolvedValue({ id: 'credential' }),
}))

const idle = { mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }
const loaded = (data: unknown) => ({
  data,
  isLoading: false,
  error: null,
  refetch: vi.fn(),
})

vi.mock('@/hooks/use-account', () => ({
  useAuthMethods: () => loaded({}),
  useMethods: () => loaded({ methods: state.methods }),
  useOauthLink: () => idle,
  useOauthIdentities: () => loaded({ identities: state.identities }),
  useOauthUnlink: () => idle,
  usePasskeyDelete: () => idle,
  usePasskeyRegisterBegin: () => ({
    ...idle,
    mutateAsync: vi.fn().mockResolvedValue({ ceremony: 'c', options: {} }),
  }),
  usePasskeyRegisterFinish: () => ({ ...idle, mutateAsync: state.finish }),
  usePasskeyRename: () => ({ ...idle, mutate: state.rename }),
  usePasskeys: () =>
    loaded({
      passkeys: [{ id: 'p1', name: 'Laptop', created: 1, last_used: 0 }],
    }),
  useRecoveryGenerate: () => ({ run: vi.fn(), isPending: false }),
  useRecoveryStatus: () => loaded({ count: 0 }),
  useSetMethod: () => idle,
  useTotpDisable: () => idle,
  useTotpSetup: () => ({ run: vi.fn(), isPending: false }),
  useTotpStatus: () => loaded({ enabled: false }),
  useTotpVerify: () => idle,
}))

vi.mock('@/lib/use-step-up', () => ({
  useStepUp: () => ({ request: state.request, dialog: null }),
}))

function show() {
  render(
    <I18nProvider i18n={i18n}>
      <UserLogin />
    </I18nProvider>
  )
}

const row = () => screen.getByText('Laptop').closest('tr') as HTMLElement

describe('Passkeys', () => {
  beforeEach(() => {
    for (const spy of [state.rename, state.finish, state.request])
      spy.mockReset()
  })

  it('starts each rename from the current name', () => {
    show()
    const passkey = row()
    const rename = () =>
      fireEvent.click(
        within(passkey).getByRole('button', { name: 'Rename passkey' })
      )
    rename()
    const field = within(passkey).getByRole('textbox')
    fireEvent.change(field, { target: { value: 'Scratch' } })
    fireEvent.keyDown(field, { key: 'Escape' })
    rename()
    expect(within(passkey).getByRole('textbox')).toHaveValue('Laptop')
  })

  it('sends no rename when only spaces were added', () => {
    show()
    const passkey = row()
    fireEvent.click(
      within(passkey).getByRole('button', { name: 'Rename passkey' })
    )
    const field = within(passkey).getByRole('textbox')
    fireEvent.change(field, { target: { value: 'Laptop  ' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(state.rename).not.toHaveBeenCalled()
  })

  it('registers a new passkey under its trimmed name', async () => {
    show()
    fireEvent.click(screen.getByRole('button', { name: /Add passkey/ }))
    fireEvent.change(screen.getByLabelText('Passkey name'), {
      target: { value: '  Work key  ' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Register/ }))
    const run = state.request.mock.calls[0][0] as (token: string) => Promise<void>
    await act(async () => run('proof'))
    expect(state.finish.mock.lastCall?.[0].name).toBe('Work key')
  })
})

describe('methods the server administrator turned off', () => {
  const off = { state: 'disabled', system: 'disabled', available: false }

  beforeEach(() => {
    state.request.mockReset()
    state.methods = {}
    state.identities = []
  })

  it('offers no new passkey, authenticator or recovery codes', () => {
    state.methods = { passkey: off, totp: off, recovery: off }
    show()
    for (const name of [/Add passkey/, /Set up/, /^Generate$/]) {
      const button = screen.getByRole('button', { name })
      expect(button).toBeDisabled()
      fireEvent.click(button)
    }
    expect(state.request).not.toHaveBeenCalled()
    for (const note of [
      'Passkeys are turned off by the server administrator.',
      'The authenticator app is turned off by the server administrator.',
      'Recovery codes are turned off by the server administrator.',
    ])
      expect(screen.getByText(note)).toBeInTheDocument()
  })

  it('offers them while they are allowed', () => {
    const on = { state: 'allowed', system: 'allowed', available: true }
    state.methods = { passkey: on, totp: on, recovery: on }
    show()
    for (const name of [/Add passkey/, /Set up/, /^Generate$/])
      expect(screen.getByRole('button', { name })).toBeEnabled()
    expect(
      screen.queryByText(/turned off by the server administrator/)
    ).toBeNull()
  })
})

describe('unlinking a sign-in', () => {
  beforeEach(() => {
    state.methods = {}
  })

  // The confirmation's text, once Unlink is pressed.
  const confirmation = (provider: string, account?: string) => {
    state.identities = [
      { provider, email: 'net@example.com', used: 0, account },
    ]
    show()
    fireEvent.click(screen.getByRole('button', { name: 'Unlink provider' }))
    return screen.getByText(/You won't be able to sign in with/).textContent
  }

  it('names a network sign-in by its account and says the account stays', () => {
    const text = confirmation('mastodon', '@alice@mastodon.example')
    expect(text).toContain(
      "You won't be able to sign in with @alice@mastodon.example anymore. The account stays linked."
    )
  })

  it('shows a network sign-in as its account, not the stored email', () => {
    state.identities = [
      {
        provider: 'bluesky',
        email: 'net@example.com',
        used: 0,
        account: 'alice.bsky.social',
      },
    ]
    show()
    expect(screen.getByText('alice.bsky.social')).toBeInTheDocument()
    expect(screen.queryByText('net@example.com')).toBeNull()
  })

  it('says only the sign-in goes for any other provider', () => {
    const text = confirmation('github')
    expect(text).toContain("You won't be able to sign in with GitHub")
    expect(text).not.toContain('stays linked')
  })
})
