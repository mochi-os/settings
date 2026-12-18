// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ConnectedAccounts } from './connected-accounts'

type Add = (
  type: string,
  fields: Record<string, string>,
  existing: boolean,
  initial?: boolean
) => Promise<void>

const state = vi.hoisted(() => ({
  add: vi.fn(),
  update: vi.fn(),
  post: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  // The promise the add form's submit handler awaits.
  added: null as Promise<void> | null,
  providers: null as unknown[] | null,
  accounts: null as unknown[] | null,
  remove: vi.fn(),
  stepUp: vi.fn(),
}))

const claude = {
  id: 'a1',
  type: 'claude',
  label: 'Work Claude',
  identifier: '',
  created: 0,
  verified: 1,
  enabled: 1,
  default: '',
}

vi.mock('@mochi/web', async (original) => {
  const actual = await original<typeof import('@mochi/web')>()
  return {
    ...actual,
    toast: { success: state.success, error: state.error },
    requestHelpers: {
      ...actual.requestHelpers,
      get: vi.fn().mockResolvedValue([]),
      post: state.post,
    },
    useAccounts: () => ({
      providers: state.providers ?? [
        { type: 'claude', label: 'Claude', fields: [] },
      ],
      accounts: state.accounts ?? [claude],
      isLoading: false,
      providersError: null,
      accountsError: null,
      add: state.add,
      remove: state.remove,
      update: state.update,
      verify: vi.fn(),
      test: vi.fn(),
      isAdding: false,
      isVerifying: false,
      refetch: vi.fn(),
    }),
    // The real form is lib/web's; this stands in for its submit.
    AccountAdd: ({ open, onAdd }: { open: boolean; onAdd: Add }) =>
      open ? (
        <button
          onClick={() => {
            state.added = onAdd('claude', { key: 'k' }, true, true)
          }}
        >
          Submit add
        </button>
      ) : null,
  }
})

vi.mock('@/hooks/use-account', () => ({
  useOauthLink: () => ({ mutate: vi.fn(), isPending: false }),
}))

vi.mock('@/lib/use-step-up', () => ({
  useStepUp: () => ({ request: state.stepUp, dialog: null }),
}))

function show() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <I18nProvider i18n={i18n}>
        <ConnectedAccounts />
      </I18nProvider>
    </QueryClientProvider>
  )
}

async function addAsDefault() {
  show()
  fireEvent.click(screen.getAllByRole('button', { name: /Add account/ })[0])
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Submit add' }))
  })
}

const messages = (spy: ReturnType<typeof vi.fn>) =>
  spy.mock.calls.map((call) => String(call[0]))

describe('Adding an account', () => {
  beforeEach(() => {
    for (const spy of [
      state.add,
      state.update,
      state.post,
      state.success,
      state.error,
    ])
      spy.mockReset()
    state.added = null
  })

  it('closes and reports only the default when setting it as default fails', async () => {
    state.add.mockResolvedValue({ ...claude, id: 'a2' })
    state.post.mockRejectedValue(new Error('refused'))
    await addAsDefault()
    await expect(state.added).resolves.toBeUndefined()
    expect(messages(state.success)).toEqual(['Account added'])
    expect(messages(state.error)).toEqual(['refused'])
    // The account exists, so the form is gone rather than inviting a second Add.
    expect(screen.queryByRole('button', { name: 'Submit add' })).toBeNull()
  })

  it('reports a failed add without leaving a rejection behind', async () => {
    state.add.mockRejectedValue(new Error('bad key'))
    await addAsDefault()
    await expect(state.added).resolves.toBeUndefined()
    expect(messages(state.error)).toEqual(['bad key'])
    expect(state.post).not.toHaveBeenCalled()
    // Nothing was added, so the form stays for another try.
    expect(
      screen.getByRole('button', { name: 'Submit add' })
    ).toBeInTheDocument()
  })
})

describe('Devices', () => {
  it('links to the Android client even before any device is connected', async () => {
    show()
    const link = await screen.findByRole('link', { name: 'Android client' })
    expect(link).toHaveAttribute(
      'href',
      'https://packages.mochi-os.org/android/mochi.apk'
    )
    expect(link).toHaveAttribute('target', '_blank')
    expect(screen.getByRole('heading', { name: 'Devices' })).toBeInTheDocument()
    // No device yet, so no empty table of them.
    expect(screen.queryByRole('columnheader', { name: 'Last seen' })).toBeNull()
  })
})

describe('Account settings', () => {
  beforeEach(() => {
    state.update.mockReset()
    state.success.mockReset()
  })

  it('can be saved only once while the save runs', async () => {
    let finish: () => void = () => {}
    state.update.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve
      })
    )
    show()
    fireEvent.keyDown(screen.getByRole('button', { name: 'Actions' }), {
      key: 'Enter',
    })
    fireEvent.click(screen.getByRole('menuitem', { name: /Settings/ }))
    fireEvent.change(screen.getByLabelText('Name'), {
      target: { value: 'Home Claude' },
    })
    const save = screen.getByRole('button', { name: /Save/ })
    await act(async () => {
      fireEvent.click(save)
    })
    expect(save).toBeDisabled()
    await act(async () => {
      fireEvent.click(save)
    })
    expect(state.update).toHaveBeenCalledTimes(1)
    await act(async () => finish())
  })
})

// Test and Settings used to be offered on an account that only signs the user
// in: core has no test for GitHub's ("Unknown account type"), a Google one with
// no calendar answered "No calendar access has been granted", and its name was
// the provider's address.
describe('Sign-in accounts', () => {
  it('offer no actions, and one holding a calendar keeps them', () => {
    state.providers = [
      { type: 'github', capabilities: ['login'], flow: 'oauth', fields: [] },
      {
        type: 'google',
        capabilities: ['login', 'calendar'],
        flow: 'oauth',
        fields: [],
      },
    ]
    state.accounts = [
      {
        ...claude,
        id: 'g1',
        type: 'github',
        label: 'Code sign-in',
        granted: ['login'],
      },
      {
        ...claude,
        id: 'o1',
        type: 'google',
        label: 'Google calendar',
        granted: ['login', 'calendar'],
      },
    ]
    show()
    const row = (name: string) => screen.getByText(name).closest('tr')!
    expect(
      within(row('Code sign-in')).queryByRole('button', { name: 'Actions' })
    ).toBeNull()
    fireEvent.keyDown(
      within(row('Google calendar')).getByRole('button', { name: 'Actions' }),
      { key: 'Enter' }
    )
    expect(
      screen.getAllByRole('menuitem').map((item) => item.textContent)
    ).toEqual(['Test', 'Settings', 'Revoke access'])
    state.providers = null
    state.accounts = null
  })

  // The server lists no provider whose sign-in the administrator has turned
  // off, yet the account it linked still signs the user in.
  it('offer no actions when the server no longer lists their provider', () => {
    state.providers = []
    state.accounts = [
      {
        ...claude,
        id: 'g1',
        type: 'github',
        label: 'Code sign-in',
        granted: ['login'],
      },
    ]
    show()
    expect(screen.getByText('Code sign-in')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Actions' })).toBeNull()
    state.providers = null
    state.accounts = null
  })

  // Such an account read "Connected", and one holding a calendar offered a
  // plain removal, though removing it only revokes the calendar.
  it('say what they were granted and are revoked when the server no longer lists their provider', () => {
    state.providers = []
    state.accounts = [
      {
        ...claude,
        id: 'o1',
        type: 'google',
        label: 'Google calendar',
        granted: ['login', 'calendar'],
      },
    ]
    show()
    const row = screen.getByText('Google calendar').closest('tr')!
    expect(within(row).getByText('Sign-in and Calendar')).toBeInTheDocument()
    fireEvent.keyDown(within(row).getByRole('button', { name: 'Actions' }), {
      key: 'Enter',
    })
    fireEvent.click(screen.getByRole('menuitem', { name: 'Revoke access' }))
    expect(screen.getByText('Revoke access?')).toBeInTheDocument()
    state.providers = null
    state.accounts = null
  })
})

describe('Notify by default', () => {
  it("is never offered on a network's account, whose switch turns it off", () => {
    state.providers = [
      { type: 'email', capabilities: ['notify'], fields: [] },
      {
        type: 'matrix',
        capabilities: ['network', 'chat', 'notify'],
        fields: [],
      },
    ]
    state.accounts = [
      {
        ...claude,
        id: 'e1',
        type: 'email',
        label: '',
        identifier: 'a@example.com',
      },
      {
        ...claude,
        id: 'm1',
        type: 'matrix',
        label: '',
        identifier: '@a:example.org',
      },
    ]
    show()
    expect(
      screen.getAllByRole('switch', { name: 'Notify by default' })
    ).toHaveLength(1)
    state.providers = null
    state.accounts = null
  })
})

// Removing an account on another network says what it does, as the Networks
// page does: a hosted one goes with everything it published, a linked one is
// only unlinked; any other account keeps the plain wording.
describe('Removing an account', () => {
  const remove = (account: Record<string, unknown>) => {
    state.accounts = [account]
    state.providers = [{ type: String(account.type), label: 'Provider', fields: [] }]
    show()
    fireEvent.keyDown(screen.getByRole('button', { name: 'Actions' }), {
      key: 'Enter',
    })
    fireEvent.click(screen.getByRole('menuitem', { name: /Remove/ }))
  }

  beforeEach(() => {
    state.accounts = null
    state.providers = null
  })

  it('warns that a hosted account goes with everything it published', () => {
    remove({ ...claude, id: 'h1', type: 'fediverse', identifier: '@me@here.example', hosted: true })
    expect(
      screen.getByText('"@me@here.example" will be removed with everything it published and its followers.')
    ).toBeTruthy()
    expect(screen.getByText('Remove this account?')).toBeTruthy()
  })

  it('says a linked account is only unlinked, and where its posts stay', () => {
    remove({ ...claude, id: 'l1', type: 'mastodon', identifier: '@me@mastodon.social', hosted: false, server: 'mastodon.social' })
    expect(
      screen.getByText('"@me@mastodon.social" will be unlinked. What was published through it stays on mastodon.social.')
    ).toBeTruthy()
    expect(screen.getByRole('button', { name: /Unlink/ })).toBeTruthy()
  })

  it('keeps the plain wording for any other account', () => {
    remove(claude)
    expect(screen.getByText('This will remove the connected account "Work Claude".')).toBeTruthy()
  })

  // A hosted account goes for good, so its removal asks for the step-up, as
  // the Networks page's does, and carries the proof.
  it('asks for the step-up before removing a hosted account, and sends its proof', async () => {
    state.post.mockReset()
    state.post.mockResolvedValue(true)
    state.remove.mockReset()
    state.stepUp.mockReset()
    state.stepUp.mockImplementation((run: (token: string) => void) => run('proof'))
    remove({ ...claude, id: 'h1', type: 'fediverse', identifier: '@me@here.example', hosted: true })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Remove$/ }))
    })
    expect(state.stepUp).toHaveBeenCalled()
    expect(state.remove).not.toHaveBeenCalled()
    const call = state.post.mock.calls.find(([url]) => String(url).endsWith('/-/accounts/remove'))
    expect(call?.[1]).toBe('id=h1&token=proof')
  })

  it('removes any other account with no step-up', async () => {
    state.remove.mockReset()
    state.remove.mockResolvedValue(true)
    state.stepUp.mockReset()
    remove(claude)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /^Remove$/ }))
    })
    expect(state.stepUp).not.toHaveBeenCalled()
    expect(state.remove).toHaveBeenCalledWith('a1')
  })
})
