// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type {
  NetworkAccount,
  NetworkFailure,
  NetworksData,
} from '@/types/networks'
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { useFormat } from '@mochi/web'
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { suggestHandle } from '@/lib/handles'
import { networkSwitchId } from '@/lib/networks'
import {
  AliasesDialog,
  HandleChooser,
  HandleDialog,
  HomeDialog,
  LabelersDialog,
  MoveDialog,
  Networks,
  PasswordDialog,
} from './networks'

const state = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  navigate: vi.fn(),
  external: vi.fn(),
  stepUp: vi.fn((run: (token: string) => void) => run('proof')),
  copy: vi.fn(async (_value: string) => true),
}))

// The page header's back button asks the router whether there is history to
// go back through; a page opened from another app has none.
vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  useRouter: () => ({ history: { canGoBack: () => false, back: () => {} } }),
}))

vi.mock('@/lib/use-step-up', () => ({
  useStepUp: () => ({ request: state.stepUp, dialog: null }),
}))

vi.mock('@mochi/web', async (original) => {
  const actual = await original<typeof import('@mochi/web')>()
  return {
    ...actual,
    toast: { success: state.success, error: state.error },
    shellClipboardWrite: state.copy,
    shellNavigateTop: state.navigate,
    shellNavigateExternal: state.external,
    requestHelpers: {
      ...actual.requestHelpers,
      get: state.get,
      post: state.post,
    },
    usePageTitle: () => {},
  }
})

const alice = {
  domain: 'example.com',
  name: 'alice',
  parent: '',
  kind: 'handle',
  created: 1,
  addresses: {
    fediverse: '@alice@example.com',
    bluesky: 'alice.example.com',
  },
}

// A name under the handle: free, and listed in the handle's card.
const news = {
  domain: 'example.com',
  name: 'alice_news',
  parent: 'alice',
  kind: 'handle',
  created: 2,
  addresses: {
    fediverse: '@alice_news@example.com',
    bluesky: 'alice-news.example.com',
  },
}

const data: NetworksData = {
  offered: true,
  networks: ['fediverse', 'bluesky'],
  domains: ['example.com'],
  handles: { handles: [alice, news], limit: 1, counted: 1, unlimited: false },
  accounts: [
    {
      id: 'f1',
      type: 'fediverse',
      label: '',
      identifier: '@alice@example.com',
      created: 1,
      verified: 1,
      enabled: 1,
      default: '',
      hosted: true,
      server: 'example.com',
    },
    {
      id: 'm1',
      type: 'mastodon',
      label: 'Alice',
      identifier: '@alice@mastodon.social',
      created: 2,
      verified: 1,
      enabled: 1,
      default: '',
      hosted: false,
      server: 'mastodon.social',
    },
  ],
  providers: [
    {
      type: 'mastodon',
      capabilities: ['social'],
      link: {
        flow: 'oauth',
        fields: [
          {
            name: 'server',
            label: 'Server',
            type: 'text',
            required: true,
            placeholder: 'mastodon.social',
          },
        ],
      },
    },
  ],
  name: 'Alice Example',
  blocks: [
    { domain: 'spam.example', created: 3 },
    {
      actor: 'https://remote.example/u/troll',
      name: 'Troll',
      address: '@troll@remote.example',
      created: 4,
    },
  ],
  mutes: [{ actor: 'https://remote.example/u/loud', name: 'Loud', created: 5 }],
}

// The row of the page showing an address: a handle's network or an account.
function rowOf(address: string) {
  return screen
    .getAllByText(address)
    .map((node) => node.closest<HTMLElement>('[data-slot="network-row"]'))
    .find((row) => !!row)!
}

function show(answer: NetworksData = data) {
  state.get.mockResolvedValue(answer)
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={client}>
      <I18nProvider i18n={i18n}>
        <Networks />
      </I18nProvider>
    </QueryClientProvider>
  )
}

describe('Networks', () => {
  beforeEach(() => {
    i18n.load('en', {})
    i18n.activate('en')
    state.get.mockReset()
    state.post.mockReset()
    state.success.mockReset()
    state.error.mockReset()
    state.navigate.mockReset()
    state.external.mockReset()
    // A step-up a test dismisses with a one-off is not carried into the next.
    state.stepUp.mockReset()
    state.stepUp.mockImplementation((run: (token: string) => void) =>
      run('proof')
    )
  })

  it('offers Keys only on the hosted accounts that have keys of their own', async () => {
    const hosted = (id: string, type: string, identifier: string) => ({
      ...data.accounts[0],
      id,
      type,
      identifier,
    })
    show({
      ...data,
      networks: ['fediverse', 'bluesky', 'matrix', 'xmpp'],
      accounts: [
        hosted('f1', 'fediverse', '@alice@example.com'),
        hosted('b1', 'bluesky', 'alice.example.com'),
        hosted('x1', 'matrix', '@alice:example.com'),
        hosted('j1', 'xmpp', 'alice@example.com'),
        data.accounts[1],
      ],
    })
    await screen.findByText('Handle on example.com')
    // Each account's menu, found by its row's identifier; it opens on
    // pointer down, as Radix listens for it.
    const keys = async (identifier: string) => {
      const row = rowOf(identifier)
      const trigger = row.querySelector<HTMLElement>(
        'button[aria-label="Account actions"]'
      )!
      await act(async () => {
        fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false })
      })
      await screen.findByRole('menuitem', { name: 'Profile' })
      const offered = !!screen.queryByRole('menuitem', { name: 'Keys' })
      await act(async () => {
        fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
      })
      await waitFor(() =>
        expect(screen.queryByRole('menuitem', { name: 'Profile' })).toBeNull()
      )
      return offered
    }
    expect(await keys('@alice@example.com')).toBe(true)
    expect(await keys('alice.example.com')).toBe(true)
    expect(await keys('@alice:example.com')).toBe(false)
    expect(await keys('alice@example.com')).toBe(false)
    expect(await keys('@alice@mastodon.social')).toBe(false)
  })

  it('words why a linked account is not working, and when it tries again', async () => {
    const failing = (failure?: NetworkFailure, error?: string) => ({
      ...data,
      accounts: [{ ...data.accounts[1], failure, error }],
    })
    const retry = Date.UTC(2026, 9, 28, 14, 5) / 1000
    const { result } = renderHook(() => useFormat())
    const time = result.current.formatTime(new Date(retry * 1000))
    let view = show(
      failing(
        { reason: 'status', status: 504, retry },
        'the server answered 504: failed to WebSocket dial'
      )
    )
    expect(
      await screen.findByText('The server answered with error 504')
    ).toBeTruthy()
    expect(screen.getByText(`Trying again at ${time}`)).toBeTruthy()
    expect(screen.queryByText(/WebSocket/)).toBeNull()
    view.unmount()
    const worded: [string, string][] = [
      ['unreachable', "The server can't be reached"],
      ['closed', 'The server ended the connection'],
      ['blocked', 'Connections to the server are blocked'],
      [
        'signed_out',
        "The server no longer accepts this account's sign-in; link it again",
      ],
      [
        'encryption',
        "Encrypted messages can't be read until this account is linked again",
      ],
      ['failed', 'The connection to the server failed'],
      ['unknown', 'The connection to the server failed'],
    ]
    for (const [reason, text] of worded) {
      view = show(failing({ reason }, 'the raw error'))
      expect(await screen.findByText(text)).toBeTruthy()
      expect(screen.queryByText(/Trying again/)).toBeNull()
      expect(screen.queryByText('the raw error')).toBeNull()
      view.unmount()
    }
    // A session that ended with no error has no text at all.
    view = show(failing({ reason: 'closed' }))
    expect(
      await screen.findByText('The server ended the connection')
    ).toBeTruthy()
    view.unmount()
    // A server too old to say why answers only the text.
    show(failing(undefined, 'the stream ended'))
    expect(await screen.findByText('the stream ended')).toBeTruthy()
  })

  it('suggests a handle from the name within the rule', () => {
    expect(suggestHandle('Alice Example')).toBe('aliceexample')
    expect(suggestHandle('Zoë 99')).toBe('zoe99')
    expect(suggestHandle('123')).toBe('')
    expect(suggestHandle('a')).toBe('')
    expect(suggestHandle('x'.repeat(30))).toBe('x'.repeat(20))
  })

  it('lists every account once, with Remove only where there is no switch', async () => {
    show({
      ...data,
      accounts: [
        data.accounts[0],
        data.accounts[1],
        // A forum's community, whose handle has no card.
        {
          ...data.accounts[0],
          id: 'g1',
          kind: 'group',
          name: 'Books',
          identifier: '@books@example.com',
        },
        // The handle's account on a network the server no longer offers.
        {
          ...data.accounts[0],
          id: 'x1',
          type: 'xmpp',
          identifier: 'alice@example.com',
        },
      ],
      handles: {
        ...data.handles,
        handles: [
          {
            ...alice,
            addresses: { ...alice.addresses, xmpp: 'alice@example.com' },
          },
          news,
        ],
      },
    })
    await screen.findByText('Handle on example.com')
    // The menu a row offers, opened on pointer down as Radix listens for it.
    const items = async (address: string) => {
      const trigger = within(rowOf(address)).getByRole('button', {
        name: 'Account actions',
      })
      await act(async () => {
        fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false })
      })
      await screen.findByRole('menuitem', { name: 'Profile' })
      const names = screen
        .getAllByRole('menuitem')
        .map((item) => item.textContent)
      await act(async () => {
        fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
      })
      await waitFor(() =>
        expect(screen.queryByRole('menuitem', { name: 'Profile' })).toBeNull()
      )
      return names
    }
    // A hosted account in its handle's card is removed by its switch.
    expect(await items('@alice@example.com')).not.toContain('Remove')
    expect(await items('@alice@mastodon.social')).toContain('Remove')
    // The community under Communities, by its name, removed from its menu.
    expect(screen.getByText('Communities')).toBeTruthy()
    expect(screen.getByText('Books on ActivityPub')).toBeTruthy()
    expect(await items('@books@example.com')).toContain('Remove')
    // The account on a network no longer offered stays in its handle's card,
    // its switch on, so that it can still be removed.
    const xmpp = rowOf('alice@example.com')
    expect(within(xmpp).getByText('XMPP')).toBeTruthy()
    expect(within(xmpp).getByRole('switch')).toHaveAttribute(
      'aria-checked',
      'true'
    )
    // It says why nothing reaches it; an account on an offered network doesn't.
    expect(
      within(xmpp).getByText('Turned off by the server administrator')
    ).toBeTruthy()
    expect(
      within(rowOf('@alice@example.com')).queryByText(
        'Turned off by the server administrator'
      )
    ).toBeNull()
    expect(
      within(rowOf('@books@example.com')).queryByText(
        'Turned off by the server administrator'
      )
    ).toBeNull()
    // Each address once.
    for (const address of [
      '@alice@example.com',
      '@alice@mastodon.social',
      '@books@example.com',
      'alice@example.com',
    ]) {
      expect(screen.getAllByText(address)).toHaveLength(1)
    }
  })

  it('shows each handle with a switch per network and the accounts together', async () => {
    show()
    // The card is titled with the handle and says what it is; the name under
    // it has its own rows, labelled with the name.
    await screen.findByText('Handle on example.com')
    expect(screen.getByText('alice')).toBeTruthy()
    expect(screen.getByText('alice_news on ActivityPub')).toBeTruthy()
    expect(screen.getByText('@alice_news@example.com')).toBeTruthy()
    // Each account is listed once: the hosted one in its handle's row, with
    // its menu beside its switch, and no table of accounts repeating it.
    expect(screen.getAllByText('@alice@example.com')).toHaveLength(1)
    expect(screen.getByText('alice.example.com')).toBeTruthy()
    const switches = screen.getAllByRole('switch')
    expect(switches).toHaveLength(4)
    expect(switches[0]).toHaveAttribute('aria-checked', 'true')
    expect(switches[1]).toHaveAttribute('aria-checked', 'false')
    const hosted = rowOf('@alice@example.com')
    expect(within(hosted).getByRole('switch')).toBe(switches[0])
    // The menu comes last, after the switch.
    const menu = within(hosted).getByRole('button', { name: 'Account actions' })
    expect(switches[0].nextElementSibling).toBe(menu)
    expect(menu.nextElementSibling).toBeNull()
    // A network with no account yet has its switch and no menu, and keeps the
    // menu's place so its switch lines up with the others.
    const off = rowOf('alice.example.com')
    expect(
      within(off).queryByRole('button', { name: 'Account actions' })
    ).toBeNull()
    const place = within(off).getByRole('switch').nextElementSibling
    expect(place).toHaveAttribute('aria-hidden', 'true')
    expect(place?.className).toContain('w-9')
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.queryByText('Hosted')).toBeNull()
    // Each row gives its label the width, the controls at the row's end.
    expect(
      screen.getByText('alice_news on ActivityPub').parentElement?.className
    ).toContain('flex-1')
    // The linked account under Linked accounts, by its name on its network,
    // with the way to link another.
    expect(screen.getByText('Linked accounts')).toBeTruthy()
    expect(screen.getByText('Alice on Mastodon')).toBeTruthy()
    const linked = rowOf('@alice@mastodon.social')
    expect(
      within(linked).getByRole('button', { name: 'Account actions' })
    ).toBeTruthy()
    expect(within(linked).queryByRole('switch')).toBeNull()
    expect(screen.getByRole('button', { name: 'Link an account' })).toBeTruthy()
    // No forum community, so no Communities card.
    expect(screen.queryByText('Communities')).toBeNull()
    // The limit is reached, so no chooser.
    expect(screen.queryByText('Choose a handle')).toBeNull()
  })

  it('switching a network on creates the hosted account, and Bluesky offers the recovery key', async () => {
    state.post.mockResolvedValue({
      id: 'b1',
      type: 'bluesky',
      identifier: 'alice.example.com',
    })
    show()
    await screen.findByText('Handle on example.com')
    await act(async () => {
      fireEvent.click(screen.getAllByRole('switch')[1])
    })
    await waitFor(() => expect(state.post).toHaveBeenCalled())
    expect(state.post.mock.calls[0][0]).toBe('-/user/networks/account/create')
    expect(state.post.mock.calls[0][1]).toEqual({
      network: 'bluesky',
      handle: 'alice',
      domain: 'example.com',
    })
    expect(state.success).toHaveBeenCalledWith('Account created')
    // The keys dialog opens on the question, so the key is made at once or
    // declined knowingly.
    expect(await screen.findByText('Make a recovery key?')).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Make key' }))
    })
    // The dialog also lists the keys, so the recovery call is found by its
    // path rather than its place.
    await waitFor(() =>
      expect(
        state.post.mock.calls.find(
          (call) => call[0] === '-/user/networks/account/keys/recovery'
        )
      ).toBeTruthy()
    )
    const made = state.post.mock.calls.find(
      (call) => call[0] === '-/user/networks/account/keys/recovery'
    )
    // The key can move the account away, so it carries a step-up's proof.
    expect(state.stepUp).toHaveBeenCalled()
    expect(made?.[1]).toEqual({ id: 'b1', token: 'proof' })
  })

  // The keys dialog of a new Bluesky account, opened by its switch, with the
  // server answering each call by its path.
  async function keysOf(
    answers: Record<string, (body: Record<string, string>) => unknown>
  ) {
    state.post.mockImplementation(
      async (path: string, body: Record<string, string>) => {
        if (path === '-/user/networks/account/create') {
          return { id: 'b1', type: 'bluesky', identifier: 'alice.example.com' }
        }
        const answer = answers[path]
        return answer ? answer(body) : {}
      }
    )
    show()
    await screen.findByText('Handle on example.com')
    await act(async () => {
      fireEvent.click(screen.getAllByRole('switch')[1])
    })
    await screen.findByText('Make a recovery key?')
  }

  it("names each key's kind in the user's words, never as stored", async () => {
    await keysOf({
      '-/user/networks/account/keys': () => [
        { kind: 'signing', algorithm: 'p256', created: 1 },
        { kind: 'rotation', algorithm: 'p256', created: 1 },
        { kind: 'recovery', algorithm: 'p256', created: 1 },
        { kind: 'pending', algorithm: 'p256', created: 1 },
        { kind: 'unconfirmed', algorithm: 'p256', created: 1 },
        { kind: 'future', algorithm: 'ed25519', created: 1 },
      ],
    })
    expect(await screen.findByText('Signing key')).toBeTruthy()
    expect(screen.getByText('Rotation key')).toBeTruthy()
    expect(screen.getByText('Signing key (unconfirmed)')).toBeTruthy()
    expect(screen.getByText('Recovery key (unconfirmed)')).toBeTruthy()
    expect(screen.getByText('Key')).toBeTruthy()
    // "Recovery key" is also the button's name; the cell is the table's.
    expect(
      screen
        .getAllByRole('cell', { hidden: true })
        .map((cell) => cell.textContent)
    ).toContain('Recovery key')
    for (const raw of [
      'signing',
      'rotation',
      'recovery',
      'pending',
      'unconfirmed',
      'future',
    ]) {
      expect(screen.queryByText(raw)).toBeNull()
    }
  })

  it('says why the keys could not be read, instead of an empty list', async () => {
    await keysOf({
      '-/user/networks/account/keys': () => {
        throw new Error('No keys here')
      },
    })
    expect(await screen.findByText(/No keys here/)).toBeTruthy()
    expect(screen.queryByRole('table', { hidden: true })).toBeNull()
  })

  it('makes no recovery key without a step-up, and keeps one made on screen until Close', async () => {
    await keysOf({
      '-/user/networks/account/keys': () => [],
      '-/user/networks/account/keys/recovery': () => ({
        public: 'did:key:z',
        private: 'deadbeef',
      }),
    })
    const recoveries = () =>
      state.post.mock.calls.filter(
        (call) => call[0] === '-/user/networks/account/keys/recovery'
      )
    // A step-up dismissed sends nothing.
    state.stepUp.mockImplementationOnce(() => {})
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Make key' }))
    })
    expect(recoveries()).toHaveLength(0)
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Recovery key', hidden: true })
      )
    })
    await act(async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Make key' }))
    })
    expect(await screen.findByDisplayValue('deadbeef')).toBeTruthy()
    expect(recoveries()).toHaveLength(1)
    expect(screen.queryByText(/did not confirm this key/)).toBeNull()
    // THE POINT: shown once, so Escape does not close it; Close does.
    await act(async () => {
      fireEvent.keyDown(document.activeElement ?? document.body, {
        key: 'Escape',
      })
    })
    expect(screen.getByDisplayValue('deadbeef')).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    })
    await waitFor(() =>
      expect(screen.queryByDisplayValue('deadbeef')).toBeNull()
    )
  })

  it('says a recovery key the directory did not confirm may be in use, and shows it all the same', async () => {
    await keysOf({
      '-/user/networks/account/keys': () => [],
      '-/user/networks/account/keys/recovery': () => ({
        public: 'did:key:z',
        private: 'cafebabe',
        confirmed: false,
      }),
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Make key' }))
    })
    expect(await screen.findByDisplayValue('cafebabe')).toBeTruthy()
    // THE POINT: the key may be in use, so the user keeps it.
    expect(screen.getByText(/did not confirm this key/)).toBeTruthy()
  })

  it('keeps a network switch busy, not unavailable, while its account is made', async () => {
    let finish: (value: unknown) => void = () => {}
    state.post.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    show()
    await screen.findByText('Handle on example.com')
    await act(async () => {
      fireEvent.click(screen.getAllByRole('switch')[1])
    })
    const toggle = screen.getAllByRole('switch')[1]
    expect(toggle).toHaveAttribute('aria-busy', 'true')
    expect(toggle).not.toBeDisabled()
    // A second click while the first is saved sends nothing more.
    await act(async () => {
      fireEvent.click(toggle)
    })
    expect(state.post).toHaveBeenCalledTimes(1)
    await act(async () => {
      finish({ id: 'x1', type: 'xmpp', identifier: 'alice@example.com' })
    })
    // Bluesky's switch then opens the recovery key dialog over the page, so
    // the switch is checked as the element it was.
    await waitFor(() => expect(toggle).not.toHaveAttribute('aria-busy'))
  })

  // A network switch moves when clicked, not once the account is made and
  // the list read again, and goes back when the server refuses.
  it('moves a network switch on at once, and back when the account cannot be made', async () => {
    let refuse: (error: Error) => void = () => {}
    state.post.mockReturnValue(new Promise((_, reject) => (refuse = reject)))
    show()
    await screen.findByText('Handle on example.com')
    const toggle = screen.getAllByRole('switch')[1]
    expect(toggle).toHaveAttribute('aria-checked', 'false')
    await act(async () => {
      fireEvent.click(toggle)
    })
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    await act(async () => refuse(new Error('refused')))
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'))
  })

  // A name is reserved once per domain, so one held on two domains is two
  // switches: making the account on one leaves the other where it was.
  it('moves and holds only the switch clicked, not the same name on another domain', async () => {
    let finish: (value: unknown) => void = () => {}
    state.post.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    const elsewhere = {
      ...alice,
      domain: 'other.example',
      addresses: {
        fediverse: '@alice@other.example',
        bluesky: 'alice.other.example',
      },
    }
    show({
      ...data,
      domains: ['example.com', 'other.example'],
      handles: {
        handles: [alice, elsewhere],
        limit: 2,
        counted: 2,
        unlimited: false,
      },
      accounts: [],
    })
    await screen.findByText('Handle on other.example')
    const clicked = document.getElementById(
      'network-other.example-alice-fediverse'
    )!
    const twin = document.getElementById('network-example.com-alice-fediverse')!
    await act(async () => {
      fireEvent.click(clicked)
    })
    expect(clicked).toHaveAttribute('aria-checked', 'true')
    expect(clicked).toHaveAttribute('aria-busy', 'true')
    expect(twin).toHaveAttribute('aria-checked', 'false')
    expect(twin).not.toHaveAttribute('aria-busy')
    await act(async () => {
      finish({ id: 'f2', type: 'fediverse', identifier: '@alice@other.example' })
    })
  })

  it('moves a network switch off once its removal is confirmed', async () => {
    let finish: (value: unknown) => void = () => {}
    state.post.mockReturnValue(new Promise((resolve) => (finish = resolve)))
    show()
    await screen.findByText('Handle on example.com')
    const toggle = screen.getAllByRole('switch')[0]
    await act(async () => {
      fireEvent.click(toggle)
    })
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    })
    expect(toggle).toHaveAttribute('aria-checked', 'false')
    await act(async () => finish({ removed: true }))
  })

  it("says when a Bluesky account's recovery key has not been kept", async () => {
    show({
      ...data,
      accounts: [
        ...data.accounts,
        {
          id: 'b1',
          type: 'bluesky',
          label: '',
          identifier: 'alice.example.com',
          created: 3,
          verified: 1,
          enabled: 1,
          default: '',
          hosted: true,
          did: 'did:plc:abcdefghijklmnopqrstuvwx',
          url: 'https://bsky.app/profile/did:plc:abcdefghijklmnopqrstuvwx',
          recovery: false,
        },
      ],
    })
    await screen.findByText('Handle on example.com')
    expect(screen.getByText('No recovery key')).toBeTruthy()
  })

  it('switching a network off asks before removing the account, and takes a step-up', async () => {
    state.post.mockResolvedValue({ removed: true })
    show()
    await screen.findByText('Handle on example.com')
    await act(async () => {
      fireEvent.click(screen.getAllByRole('switch')[0])
    })
    expect(state.post).not.toHaveBeenCalled()
    expect(await screen.findByText('Remove this account?')).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    })
    await waitFor(() => expect(state.post).toHaveBeenCalled())
    // THE POINT: a hosted account goes with all it published, so its removal
    // carries a step-up's proof.
    expect(state.stepUp).toHaveBeenCalled()
    expect(state.post.mock.calls[0][0]).toBe('-/user/networks/account/remove')
    expect(state.post.mock.calls[0][1]).toEqual({ id: 'f1', token: 'proof' })
  })

  it('removes no hosted account without a step-up', async () => {
    state.post.mockResolvedValue({ removed: true })
    state.stepUp.mockImplementationOnce(() => {})
    show()
    await screen.findByText('Handle on example.com')
    await act(async () => {
      fireEvent.click(screen.getAllByRole('switch')[0])
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    })
    expect(state.stepUp).toHaveBeenCalled()
    expect(state.post).not.toHaveBeenCalled()
  })

  it('unlinks a linked account with no step-up: what it published stays on its server', async () => {
    state.post.mockResolvedValue({ removed: true })
    show()
    await screen.findByText('Handle on example.com')
    const trigger = within(rowOf('@alice@mastodon.social')).getByRole(
      'button',
      { name: 'Account actions' }
    )
    await act(async () => {
      fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false })
    })
    await act(async () => {
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove' }))
    })
    expect(await screen.findByText('Unlink this account?')).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Unlink' }))
    })
    await waitFor(() => expect(state.post).toHaveBeenCalled())
    expect(state.stepUp).not.toHaveBeenCalled()
    expect(state.post.mock.calls[0][0]).toBe('-/user/networks/account/remove')
    expect(state.post.mock.calls[0][1]).toEqual({ id: 'm1' })
  })

  it('releases a handle only with a step-up, whose proof the release carries', async () => {
    state.post.mockResolvedValue({ released: true })
    show()
    await screen.findByText('Handle on example.com')
    const release = async () => {
      await act(async () => {
        fireEvent.pointerDown(
          screen.getAllByRole('button', { name: 'Handle actions' })[0],
          { button: 0, ctrlKey: false }
        )
      })
      await act(async () => {
        fireEvent.click(
          await screen.findByRole('menuitem', { name: 'Release' })
        )
      })
      await act(async () => {
        fireEvent.click(await screen.findByRole('button', { name: 'Release' }))
      })
    }
    // A step-up dismissed releases nothing.
    state.stepUp.mockImplementationOnce(() => {})
    await release()
    expect(state.post).not.toHaveBeenCalled()
    await release()
    await waitFor(() =>
      expect(state.post).toHaveBeenCalledWith(
        '-/user/networks/handle/release',
        { name: 'alice', domain: 'example.com', token: 'proof' },
        expect.anything()
      )
    )
  })

  it('replaces the keys only with a step-up, whose proof the replacement carries', async () => {
    state.post.mockImplementation(async (path: string) =>
      path === '-/user/networks/account/keys'
        ? [{ kind: 'signing', algorithm: 'ed25519', created: 1 }]
        : { replaced: true }
    )
    show()
    await screen.findByText('Handle on example.com')
    await act(async () => {
      fireEvent.pointerDown(
        within(rowOf('@alice@example.com')).getByRole('button', {
          name: 'Account actions',
        }),
        { button: 0, ctrlKey: false }
      )
    })
    await act(async () => {
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Keys' }))
    })
    await act(async () => {
      fireEvent.click(
        await screen.findByRole('button', { name: 'Replace keys' })
      )
    })
    await act(async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Replace' }))
    })
    await waitFor(() =>
      expect(state.post).toHaveBeenCalledWith(
        '-/user/networks/account/keys/replace',
        { id: 'f1', token: 'proof' },
        expect.anything()
      )
    )
    expect(state.stepUp).toHaveBeenCalled()
  })

  it('says why a name could not be checked, and does not offer it', async () => {
    state.post.mockRejectedValue(new Error('Checks are paused'))
    render(
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider i18n={i18n}>
          <HandleChooser
            domains={['example.com']}
            suggestion='alice'
            onReserved={() => {}}
          />
        </I18nProvider>
      </QueryClientProvider>
    )
    // THE POINT: a check that failed is told apart from one still coming.
    expect(await screen.findByText('Checks are paused')).toBeTruthy()
    expect(screen.queryByText('Checking…')).toBeNull()
    expect(
      (screen.getByRole('button', { name: 'Reserve' }) as HTMLButtonElement)
        .disabled
    ).toBe(true)
  })

  it('offers the chooser with the suggestion while a handle may be reserved', async () => {
    state.post.mockResolvedValue({
      available: true,
      reason: '',
      domain: 'example.com',
      name: 'aliceexample',
    })
    show({
      ...data,
      handles: { handles: [], limit: 1, counted: 0, unlimited: false },
      accounts: [],
    })
    await screen.findByText('Choose a handle')
    const input = screen.getByLabelText('Handle') as HTMLInputElement
    expect(input.value).toBe('aliceexample')
    await waitFor(() =>
      expect(state.post).toHaveBeenCalledWith(
        '-/user/networks/handle/available',
        { name: 'aliceexample', domain: 'example.com' },
        expect.anything()
      )
    )
    expect(await screen.findByText('Available')).toBeTruthy()
  })

  // A server whose domains are all automatic or routed to an owner offers a
  // user none to reserve on, and there is no default one.
  it('offers no chooser where the user has no domain to reserve on', async () => {
    show({
      ...data,
      domains: [],
      handles: { handles: [], limit: 1, counted: 0, unlimited: false },
      accounts: [],
    })
    await screen.findByText('spam.example')
    expect(screen.queryByText('Choose a handle')).toBeNull()
    expect(state.post).not.toHaveBeenCalled()
  })

  // An app's Set up button opens the page at a network, with the app's page
  // to come back to.
  const arrive = (query: string) =>
    window.history.replaceState(null, '', `/settings/user/networks?${query}`)

  it('takes someone an app sent to set up a hosted network to its switch, and back', async () => {
    arrive('network=bluesky&back=%2Ffeeds%2Fabc%2Fsettings')
    try {
      show()
      await screen.findByText('Handle on example.com')
      await waitFor(() =>
        expect(document.activeElement?.id).toBe(
          networkSwitchId(alice, 'bluesky')
        )
      )
      // The network is acted on once; the way back stays for the page.
      expect(window.location.search).toBe('?back=%2Ffeeds%2Fabc%2Fsettings')
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Back' }))
      })
      expect(state.external).toHaveBeenCalledWith('/feeds/abc/settings')
    } finally {
      arrive('')
    }
  })

  it('takes someone with no handle yet to the handle field', async () => {
    arrive('network=fediverse&back=%2Ffeeds%2Fabc')
    state.post.mockResolvedValue({ available: true, reason: '' })
    try {
      show({
        ...data,
        handles: { handles: [], limit: 1, counted: 0, unlimited: false },
        accounts: [],
      })
      await screen.findByText('Choose a handle')
      await waitFor(() =>
        expect(document.activeElement?.id).toBe('handle-name')
      )
    } finally {
      arrive('')
    }
  })

  it('opens the link form for a network the server only links, keeping the way back through the consent', async () => {
    arrive('network=fediverse&back=%2Ffeeds%2Fabc')
    state.post.mockResolvedValue({
      url: '/_/auth/oauth/mastodon/start?state=x',
    })
    try {
      show({ ...data, networks: ['bluesky'] })
      const server = await screen.findByLabelText('Server')
      await act(async () => {
        fireEvent.change(server, { target: { value: 'mastodon.social' } })
      })
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
      })
      await waitFor(() => expect(state.navigate).toHaveBeenCalled())
      expect(state.post.mock.calls[0][1]).toEqual({
        type: 'mastodon',
        server: 'mastodon.social',
        target: '/settings/user/networks?back=%2Ffeeds%2Fabc',
      })
    } finally {
      arrive('')
    }
  })

  it('ignores a way back that would leave the server', async () => {
    arrive('network=bluesky&back=%2F%2Fevil.example')
    try {
      show()
      await screen.findByText('Handle on example.com')
      expect(screen.queryByRole('button', { name: 'Back' })).toBeNull()
    } finally {
      arrive('')
    }
  })

  it('links an account at the remote server when its provider says oauth', async () => {
    state.post.mockResolvedValue({
      url: '/_/auth/oauth/mastodon/start?state=x',
    })
    // The app mounted at another path than its name: the consent returns
    // there, not to a path the server assumed.
    window.history.replaceState(null, '', '/configuration/user/networks')
    show()
    await screen.findByText('Handle on example.com')
    await act(async () => {
      // The page header renders its actions for both layouts.
      fireEvent.click(
        screen.getAllByRole('button', { name: 'Link an account' })[0]
      )
    })
    const server = await screen.findByLabelText('Server')
    await act(async () => {
      fireEvent.change(server, { target: { value: 'mastodon.social' } })
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    })
    await waitFor(() => expect(state.navigate).toHaveBeenCalled())
    // A link is no way to sign in, so it asks for no step-up.
    expect(state.stepUp).not.toHaveBeenCalled()
    expect(state.post.mock.calls[0][0]).toBe('-/user/networks/account/link')
    expect(state.post.mock.calls[0][1]).toEqual({
      type: 'mastodon',
      server: 'mastodon.social',
      target: '/configuration/user/networks',
    })
    expect(state.navigate).toHaveBeenCalledWith(
      '/_/auth/oauth/mastodon/start?state=x'
    )
    window.history.replaceState(null, '', '/settings/user/networks')
  })

  it('closes the dialog when a form link answers the account and its profile', async () => {
    state.post.mockResolvedValue({
      id: 'b2',
      type: 'bluesky',
      label: '',
      identifier: 'alice.bsky.social',
      created: 4,
      verified: 1,
      enabled: 1,
      default: '',
      hosted: false,
      url: 'https://bsky.app/profile/did:plc:abcdefghijklmnopqrstuvwx',
    })
    show({
      ...data,
      providers: [
        {
          type: 'bluesky',
          capabilities: ['social'],
          link: {
            flow: 'form',
            fields: [
              {
                name: 'handle',
                label: 'Handle',
                type: 'text',
                required: true,
                placeholder: 'alice.bsky.social',
              },
              {
                name: 'password',
                label: 'App password',
                type: 'password',
                required: true,
                placeholder: 'xxxx-xxxx-xxxx-xxxx',
              },
            ],
          },
        },
      ],
    })
    await screen.findByText('Handle on example.com')
    await act(async () => {
      fireEvent.click(
        screen.getAllByRole('button', { name: 'Link an account' })[0]
      )
    })
    const password = await screen.findByLabelText('App password')
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Handle'), {
        target: { value: 'alice.bsky.social' },
      })
      fireEvent.change(password, { target: { value: 'abcd-efgh-ijkl-mnop' } })
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Link' }))
    })
    await waitFor(() =>
      expect(state.success).toHaveBeenCalledWith('Account linked')
    )
    expect(state.post).toHaveBeenCalledWith(
      '-/user/networks/account/link',
      {
        type: 'bluesky',
        handle: 'alice.bsky.social',
        password: 'abcd-efgh-ijkl-mnop',
      },
      expect.anything()
    )
    expect(state.stepUp).not.toHaveBeenCalled()
    expect(state.navigate).not.toHaveBeenCalled()
    await waitFor(() =>
      expect(screen.queryByLabelText('App password')).toBeNull()
    )
  })

  it('links a Lemmy account with no step-up', async () => {
    state.post.mockResolvedValue({
      id: 'l2',
      type: 'lemmy',
      label: '',
      identifier: '@bob@lemmy.world',
      created: 4,
      verified: 1,
      enabled: 1,
      default: '',
      hosted: false,
    })
    show({
      ...data,
      providers: [
        {
          type: 'lemmy',
          capabilities: ['social'],
          link: {
            flow: 'form',
            fields: [
              {
                name: 'server',
                label: 'Server',
                type: 'text',
                required: true,
                placeholder: '',
              },
              {
                name: 'password',
                label: 'Password',
                type: 'password',
                required: true,
                placeholder: '',
              },
            ],
          },
        },
      ],
    })
    await screen.findByText('Handle on example.com')
    await act(async () => {
      fireEvent.click(
        screen.getAllByRole('button', { name: 'Link an account' })[0]
      )
    })
    const password = await screen.findByLabelText('Password')
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Server'), {
        target: { value: 'lemmy.world' },
      })
      fireEvent.change(password, { target: { value: 'pw' } })
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Link' }))
    })
    await waitFor(() =>
      expect(state.success).toHaveBeenCalledWith('Account linked')
    )
    expect(state.stepUp).not.toHaveBeenCalled()
    expect(state.post).toHaveBeenCalledWith(
      '-/user/networks/account/link',
      { type: 'lemmy', server: 'lemmy.world', password: 'pw' },
      expect.anything()
    )
  })

  it('says so where the server offers no networks', async () => {
    show({ ...data, offered: false, networks: [], providers: [] })
    expect(
      await screen.findByText('This server does not offer other networks.')
    ).toBeTruthy()
  })

  it('mints a password for signing in from another app and shows it once', async () => {
    state.post.mockResolvedValue({ password: 'mochi-secret' })
    const client = new QueryClient()
    render(
      <QueryClientProvider client={client}>
        <I18nProvider i18n={i18n}>
          <PasswordDialog
            account={{ ...data.accounts[0], domain: 'example.com' }}
            feeds={[{ id: 'feed1', name: 'notes', privacy: 'public' }]}
            onOpenChange={() => {}}
          />
        </I18nProvider>
      </QueryClientProvider>
    )
    expect((screen.getByLabelText('Server') as HTMLInputElement).value).toBe(
      'https://example.com'
    )
    expect((screen.getByLabelText('Address') as HTMLInputElement).value).toBe(
      '@alice@example.com'
    )
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Device'), {
        target: { value: 'Laptop' },
      })
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Make password' }))
    })
    // The password does not expire, so it carries a step-up's proof.
    await waitFor(() =>
      expect(state.post).toHaveBeenCalledWith(
        '-/user/networks/account/password',
        { id: 'f1', name: 'Laptop', token: 'proof' },
        expect.anything()
      )
    )
    expect(
      ((await screen.findByLabelText('Password')) as HTMLInputElement).value
    ).toBe('mochi-secret')
    expect(screen.queryByRole('button', { name: 'Make password' })).toBeNull()
  })

  it('makes no password without a step-up, and keeps one made on screen until Close', async () => {
    state.post.mockResolvedValue({ password: 'mochi-secret' })
    const onOpenChange = vi.fn()
    render(
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider i18n={i18n}>
          <PasswordDialog
            account={{ ...data.accounts[0], domain: 'example.com' }}
            feeds={[]}
            onOpenChange={onOpenChange}
          />
        </I18nProvider>
      </QueryClientProvider>
    )
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Device'), {
        target: { value: 'Laptop' },
      })
    })
    // A step-up dismissed sends nothing.
    state.stepUp.mockImplementationOnce(() => {})
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Make password' }))
    })
    expect(state.post).not.toHaveBeenCalled()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Make password' }))
    })
    await screen.findByDisplayValue('mochi-secret')
    // THE POINT: shown once, so Escape does not close it; Close does.
    await act(async () => {
      fireEvent.keyDown(document.activeElement ?? document.body, {
        key: 'Escape',
      })
    })
    expect(onOpenChange).not.toHaveBeenCalled()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    })
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('asks no second home feed of a password retried after a failed mint', async () => {
    let refuse = true
    state.post.mockImplementation(async (path: string) => {
      if (path === '-/user/networks/account/home') {
        return { ...data.accounts[0], id: 'b1', home: 'made' }
      }
      if (refuse) throw new Error('Not now')
      return { password: 'mochi-secret' }
    })
    render(
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider i18n={i18n}>
          <PasswordDialog
            account={{
              ...data.accounts[0],
              id: 'b1',
              type: 'bluesky',
              identifier: 'alice.example.com',
              domain: 'example.com',
            }}
            feeds={[]}
            onOpenChange={() => {}}
          />
        </I18nProvider>
      </QueryClientProvider>
    )
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Device'), {
        target: { value: 'Phone' },
      })
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Make password' }))
    })
    await waitFor(() => expect(state.error).toHaveBeenCalledWith('Not now'))
    // A new feed names the home it replaces, none, so the server keeps one
    // an earlier attempt made rather than making another.
    expect(state.post.mock.calls[0].slice(0, 2)).toEqual([
      '-/user/networks/account/home',
      { id: 'b1', feed: '', create: 'true', previous: '' },
    ])
    // THE POINT: the home feed the first attempt saved stands: the retry
    // is not asked for one, and saves none.
    expect(screen.queryByLabelText('Home feed')).toBeNull()
    refuse = false
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Make password' }))
    })
    await screen.findByDisplayValue('mochi-secret')
    expect(
      state.post.mock.calls.filter(
        (call) => call[0] === '-/user/networks/account/home'
      )
    ).toHaveLength(1)
  })

  it("asks for a hosted Bluesky account's home feed with its first password, and saves it first", async () => {
    state.post.mockResolvedValue({ password: 'mochi-secret' })
    const feeds = [
      { id: 'feed2', name: 'Travel', privacy: 'public' },
      { id: 'feed1', name: 'notes', privacy: 'public' },
      { id: 'feed3', name: 'Diary', privacy: 'private' },
    ]
    const bluesky = {
      ...data.accounts[0],
      id: 'b1',
      type: 'bluesky',
      identifier: 'alice.example.com',
      domain: 'example.com',
    }
    const dialog = (account: typeof bluesky & { home?: string }) =>
      render(
        <QueryClientProvider client={new QueryClient()}>
          <I18nProvider i18n={i18n}>
            <PasswordDialog
              account={account}
              feeds={feeds}
              onOpenChange={() => {}}
            />
          </I18nProvider>
        </QueryClientProvider>
      )
    const first = dialog(bluesky)
    // THE POINT: the public feeds are offered by name, or a new one.
    fireEvent.click(screen.getByLabelText('Home feed'))
    await screen.findByRole('option', { name: 'notes' })
    expect(
      screen.getAllByRole('option').map((option) => option.textContent)
    ).toEqual(['notes', 'Travel', 'A new feed'])
    fireEvent.click(screen.getByRole('option', { name: 'Travel' }))
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Device'), {
        target: { value: 'Phone' },
      })
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Make password' }))
    })
    await screen.findByLabelText('Password')
    // THE POINT: the home feed is saved, then the password made.
    expect(state.post.mock.calls.map((call) => [call[0], call[1]])).toEqual([
      ['-/user/networks/account/home', { id: 'b1', feed: 'feed2' }],
      [
        '-/user/networks/account/password',
        { id: 'b1', name: 'Phone', token: 'proof' },
      ],
    ])
    first.unmount()

    // An account with a home feed, or a fediverse account, is not asked.
    dialog({ ...bluesky, home: 'feed1' })
    expect(screen.queryByLabelText('Home feed')).toBeNull()
  })

  it('lists what is blocked and muted, lifts one, and blocks a domain', async () => {
    state.post.mockResolvedValue({})
    show()
    await screen.findByText('spam.example')
    // People by their names, with their addresses beneath, never their ids.
    expect(screen.getByText('Troll')).toBeTruthy()
    expect(screen.getByText('@troll@remote.example · Blocked')).toBeTruthy()
    expect(screen.getByText('Loud')).toBeTruthy()
    expect(screen.queryByText('https://remote.example/u/troll')).toBeNull()
    expect(screen.queryByText('https://remote.example/u/loud')).toBeNull()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Unmute Loud' }))
    })
    await waitFor(() =>
      expect(state.post).toHaveBeenCalledWith(
        '-/user/networks/mute/remove',
        { actor: 'https://remote.example/u/loud' },
        expect.anything()
      )
    )
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Unblock spam.example' })
      )
    })
    await waitFor(() =>
      expect(state.post).toHaveBeenCalledWith(
        '-/user/networks/block/remove',
        { target: 'spam.example' },
        expect.anything()
      )
    )
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Domain to block'), {
        target: { value: 'worse.example' },
      })
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Block' }))
    })
    await waitFor(() =>
      expect(state.post).toHaveBeenCalledWith(
        '-/user/networks/block/add',
        { target: 'worse.example' },
        expect.anything()
      )
    )
  })

  // A refused block keeps what was typed; one the server takes clears it.
  it.each([
    ['refused', true],
    ['taken', false],
  ])('a block %s keeps the domain typed: %s', async (outcome, kept) => {
    state.post.mockImplementation((path: string) =>
      path === '-/user/networks/block/add' && outcome === 'refused'
        ? Promise.reject(new Error('Not a domain or a person'))
        : Promise.resolve({})
    )
    show()
    await screen.findByText('spam.example')
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Domain to block'), {
        target: { value: 'foo' },
      })
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Block' }))
    })
    await waitFor(() =>
      expect(state.post).toHaveBeenCalledWith(
        '-/user/networks/block/add',
        { target: 'foo' },
        expect.anything()
      )
    )
    await waitFor(() =>
      expect(
        (screen.getByLabelText('Domain to block') as HTMLInputElement).value
      ).toBe(kept ? 'foo' : '')
    )
  })

  it("sets a hosted account's aliases, one added and one removed", async () => {
    state.post.mockResolvedValue({})
    const client = new QueryClient()
    render(
      <QueryClientProvider client={client}>
        <I18nProvider i18n={i18n}>
          <AliasesDialog
            account={{ ...data.accounts[0], aliases: ['@alice@old.example'] }}
            onOpenChange={() => {}}
          />
        </I18nProvider>
      </QueryClientProvider>
    )
    expect(screen.getByText('@alice@old.example')).toBeTruthy()
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Account elsewhere'), {
        target: { value: '@alice@older.example' },
      })
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    })
    await waitFor(() =>
      expect(state.post).toHaveBeenCalledWith(
        '-/user/networks/account/aliases',
        {
          id: 'f1',
          aliases: JSON.stringify([
            '@alice@old.example',
            '@alice@older.example',
          ]),
        },
        expect.anything()
      )
    )
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Remove @alice@old.example' })
      )
    })
    await waitFor(() =>
      expect(state.post).toHaveBeenLastCalledWith(
        '-/user/networks/account/aliases',
        { id: 'f1', aliases: JSON.stringify(['@alice@older.example']) },
        expect.anything()
      )
    )
  })

  it("sets a hosted Bluesky account's labellers, one added and one removed", async () => {
    state.post.mockResolvedValue({})
    const client = new QueryClient()
    render(
      <QueryClientProvider client={client}>
        <I18nProvider i18n={i18n}>
          <LabelersDialog
            account={{
              ...data.accounts[0],
              id: 'b1',
              type: 'bluesky',
              identifier: 'alice.example.com',
              labelers: ['did:plc:aaaaaaaaaaaaaaaaaaaaaaaa'],
            }}
            onOpenChange={() => {}}
          />
        </I18nProvider>
      </QueryClientProvider>
    )
    expect(screen.getByText('did:plc:aaaaaaaaaaaaaaaaaaaaaaaa')).toBeTruthy()
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Labeller'), {
        target: { value: 'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb' },
      })
    })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add' }))
    })
    await waitFor(() =>
      expect(state.post).toHaveBeenCalledWith(
        '-/user/networks/account/update',
        {
          id: 'b1',
          labelers: JSON.stringify([
            'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa',
            'did:plc:bbbbbbbbbbbbbbbbbbbbbbbb',
          ]),
        },
        expect.anything()
      )
    )
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Remove did:plc:aaaaaaaaaaaaaaaaaaaaaaaa',
        })
      )
    })
    await waitFor(() =>
      expect(state.post).toHaveBeenLastCalledWith(
        '-/user/networks/account/update',
        {
          id: 'b1',
          labelers: JSON.stringify(['did:plc:bbbbbbbbbbbbbbbbbbbbbbbb']),
        },
        expect.anything()
      )
    )
  })

  it("flags a hosted account's home feed once it is deleted or private", async () => {
    const homed = (home: string, privacy: string) => ({
      ...data,
      accounts: [{ ...data.accounts[0], home }],
      feeds: [{ id: 'feed1', name: 'Notes', privacy }],
    })
    const { unmount } = show(homed('gone', 'public'))
    expect(
      await screen.findByText('The home feed has been deleted')
    ).toBeTruthy()
    unmount()
    const again = show(homed('feed1', 'private'))
    expect(await screen.findByText('The home feed is private')).toBeTruthy()
    again.unmount()
    show(homed('feed1', 'public'))
    await screen.findByText('Handle on example.com')
    expect(screen.queryByText(/The home feed/)).toBeNull()
  })

  it("chooses a hosted account's home feed among the public feeds, or a new one", async () => {
    state.post.mockResolvedValue({})
    const client = new QueryClient()
    const feeds = [
      { id: 'feed2', name: 'Travel', privacy: 'public' },
      { id: 'feed1', name: 'notes', privacy: 'public' },
      { id: 'feed3', name: 'Diary', privacy: 'private' },
    ]
    const onOpenChange = vi.fn()
    render(
      <QueryClientProvider client={client}>
        <I18nProvider i18n={i18n}>
          <HomeDialog
            account={{ ...data.accounts[0], home: 'feed2' }}
            feeds={feeds}
            onOpenChange={onOpenChange}
          />
        </I18nProvider>
      </QueryClientProvider>
    )
    // The chosen feed is shown, and only public feeds are offered, by name.
    expect(screen.getByRole('combobox').textContent).toBe('Travel')
    fireEvent.click(screen.getByRole('combobox'))
    await screen.findByRole('option', { name: 'notes' })
    expect(
      screen.getAllByRole('option').map((option) => option.textContent)
    ).toEqual(['None', 'notes', 'Travel', 'A new feed'])
    fireEvent.click(screen.getByRole('option', { name: 'notes' }))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    })
    await waitFor(() =>
      expect(state.post).toHaveBeenCalledWith(
        '-/user/networks/account/home',
        { id: 'f1', feed: 'feed1' },
        expect.anything()
      )
    )
    expect(onOpenChange).toHaveBeenCalledWith(false)

    fireEvent.click(screen.getByRole('combobox'))
    fireEvent.click(await screen.findByRole('option', { name: 'A new feed' }))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    })
    // A new feed names the home it replaces, so a retry keeps the one an
    // earlier attempt made.
    await waitFor(() =>
      expect(state.post).toHaveBeenLastCalledWith(
        '-/user/networks/account/home',
        { id: 'f1', feed: '', create: 'true', previous: 'feed2' },
        expect.anything()
      )
    )

    fireEvent.click(screen.getByRole('combobox'))
    fireEvent.click(await screen.findByRole('option', { name: 'None' }))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    })
    await waitFor(() =>
      expect(state.post).toHaveBeenLastCalledWith(
        '-/user/networks/account/home',
        { id: 'f1', feed: '' },
        expect.anything()
      )
    )
  })

  it('says each restored Bluesky account is not moved here yet, and its menu moves it from the handle it would take', async () => {
    const restoring = (id: string, name: string) => ({
      ...data.accounts[0],
      id,
      type: 'bluesky',
      identifier: `@${name}.old.example`,
      recovery: true,
      restoring: { name, domain: 'example.com' },
    })
    // One already here, on its handle's card.
    const here = {
      ...data.accounts[0],
      id: 'b3',
      type: 'bluesky',
      identifier: 'alice.example.com',
      recovery: true,
    }
    state.post.mockImplementation((url: string, body: { name?: string }) =>
      Promise.resolve(
        url === '-/user/networks/handle/available'
          ? {
              available: false,
              reason: 'taken',
              domain: 'example.com',
              name: body.name,
            }
          : {}
      )
    )
    let view = show({ ...data, accounts: [here] })
    await screen.findAllByText('alice.example.com')
    expect(screen.queryByText('Not moved here yet')).toBeNull()
    fireEvent.pointerDown(
      within(rowOf('alice.example.com')).getByRole('button', {
        name: 'Account actions',
      }),
      { button: 0, ctrlKey: false }
    )
    await screen.findByText('Labellers')
    expect(screen.queryByText('Move here')).toBeNull()
    view.unmount()
    view = show({
      ...data,
      accounts: [here, restoring('b1', 'carol'), restoring('b2', 'dave')],
    })
    // Every one, whatever its handle, until it is moved.
    expect(await screen.findAllByText('Not moved here yet')).toHaveLength(2)
    for (const address of ['@carol.old.example', '@dave.old.example']) {
      expect(
        within(rowOf(address)).getByText('Not moved here yet')
      ).toBeTruthy()
    }
    // In a section of its own, not among a forum's communities.
    expect(screen.getByText('Moving here')).toBeTruthy()
    expect(screen.queryByText('Communities')).toBeNull()
    fireEvent.pointerDown(
      within(rowOf('@dave.old.example')).getByRole('button', {
        name: 'Account actions',
      }),
      { button: 0, ctrlKey: false }
    )
    fireEvent.click(await screen.findByText('Move here'))
    const dialog = await screen.findByRole('dialog', { name: 'Move here' })
    expect(within(dialog).getByLabelText('Handle')).toHaveValue('dave')
    view.unmount()
  })

  it('asks again for the domain a refused move records, not the one the dialog opened on', async () => {
    const waiting = (domain: string) => ({
      ...data.accounts[0],
      id: 'b1',
      type: 'bluesky',
      identifier: '@alice.old.example',
      recovery: true,
      restoring: { name: 'alice', domain },
    })
    let refused = true
    state.post.mockImplementation((url: string, body: { name?: string }) => {
      if (url === '-/user/networks/handle/available') {
        return Promise.resolve({
          available: false,
          reason: 'taken',
          domain: 'example.com',
          name: body.name,
        })
      }
      if (url === '-/user/networks/account/update' && refused) {
        refused = false
        return Promise.reject(new Error('Where it would go has changed'))
      }
      return Promise.resolve({})
    })
    show({ ...data, accounts: [waiting('example.com')] })
    await screen.findByText('@alice.old.example')
    fireEvent.pointerDown(
      within(rowOf('@alice.old.example')).getByRole('button', {
        name: 'Account actions',
      }),
      { button: 0, ctrlKey: false }
    )
    fireEvent.click(await screen.findByText('Move here'))
    const dialog = await screen.findByRole('dialog', { name: 'Move here' })
    // The dialog says where the account would go.
    expect(within(dialog).getByText('@example.com')).toBeTruthy()
    // The server records where the account would go now as it refuses.
    state.get.mockResolvedValue({
      ...data,
      handles: {
        ...data.handles,
        handles: [
          ...data.handles.handles,
          { ...alice, domain: 'own.example', addresses: {} },
        ],
      },
      accounts: [waiting('own.example')],
    })
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Move here' }))
    })
    await waitFor(() =>
      expect(state.post).toHaveBeenCalledWith(
        '-/user/networks/account/update',
        { id: 'b1', handle: 'alice', domain: 'example.com' },
        expect.anything()
      )
    )
    // The dialog follows the page: it checks the handle on the new domain.
    await waitFor(() =>
      expect(state.post).toHaveBeenCalledWith(
        '-/user/networks/handle/available',
        { name: 'alice', domain: 'own.example' },
        expect.anything()
      )
    )
    // THE POINT: the dialog shows the domain it now moves onto.
    expect(await within(dialog).findByText('@own.example')).toBeTruthy()
    expect(within(dialog).queryByText('@example.com')).toBeNull()
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Move here' }))
    })
    // THE POINT: the second ask names the domain the page now shows.
    await waitFor(() =>
      expect(state.post).toHaveBeenLastCalledWith(
        '-/user/networks/account/update',
        { id: 'b1', handle: 'alice', domain: 'own.example' },
        expect.anything()
      )
    )
  })

  it('closes the Move here dialog once the list no longer has the account waiting', async () => {
    const waiting = {
      ...data.accounts[0],
      id: 'b1',
      type: 'bluesky',
      identifier: '@alice.old.example',
      recovery: true,
      restoring: { name: 'alice', domain: 'example.com' },
    }
    const moved = { ...waiting, restoring: undefined }
    for (const after of [[moved], []]) {
      state.post.mockImplementation((url: string, body: { name?: string }) => {
        if (url === '-/user/networks/handle/available') {
          return Promise.resolve({
            available: false,
            reason: 'taken',
            domain: 'example.com',
            name: body.name,
          })
        }
        return Promise.reject(new Error('Not waiting to be moved'))
      })
      const view = show({ ...data, accounts: [waiting] })
      await screen.findByText('@alice.old.example')
      fireEvent.pointerDown(
        within(rowOf('@alice.old.example')).getByRole('button', {
          name: 'Account actions',
        }),
        { button: 0, ctrlKey: false }
      )
      fireEvent.click(await screen.findByText('Move here'))
      const dialog = await screen.findByRole('dialog', { name: 'Move here' })
      // Moved here from another tab, or removed: the list read after the
      // refusal shows it so.
      state.get.mockResolvedValue({ ...data, accounts: after })
      await act(async () => {
        fireEvent.click(
          within(dialog).getByRole('button', { name: 'Move here' })
        )
      })
      // THE POINT: the dialog goes with the account it was open on.
      await waitFor(() =>
        expect(screen.queryByRole('dialog', { name: 'Move here' })).toBeNull()
      )
      view.unmount()
    }
  })

  // A restored account moving here, opened from its row's menu: the dialog.
  const openMove = async (
    waiting: NetworkAccount,
    domains: string[]
  ): Promise<HTMLElement> => {
    state.post.mockImplementation(
      (url: string, body: { name?: string; domain?: string }) =>
        Promise.resolve(
          url === '-/user/networks/handle/available'
            ? {
                available: true,
                reason: '',
                domain: body.domain,
                name: body.name,
              }
            : {}
        )
    )
    show({ ...data, domains, accounts: [waiting] })
    await screen.findByText(waiting.identifier)
    fireEvent.pointerDown(
      within(rowOf(waiting.identifier)).getByRole('button', {
        name: 'Account actions',
      }),
      { button: 0, ctrlKey: false }
    )
    fireEvent.click(await screen.findByText('Move here'))
    return screen.findByRole('dialog', { name: 'Move here' })
  }

  // Moves the account onto the handle the dialog shows, a free one reserved
  // once confirmed.
  const confirmMove = async (dialog: HTMLElement) => {
    const move = () => within(dialog).getByRole('button', { name: 'Move here' })
    await waitFor(() => expect(move()).not.toBeDisabled())
    await act(async () => {
      fireEvent.click(move())
    })
    await act(async () => {
      fireEvent.click(await screen.findByRole('button', { name: 'Reserve' }))
    })
  }

  it('asks the user for the domain where the server names none, as for a fediverse account, and moves it there', async () => {
    // The domain is a Radix select, which jsdom lacks the pointer and scroll
    // calls for.
    Element.prototype.hasPointerCapture ??= () => false
    Element.prototype.releasePointerCapture ??= () => {}
    Element.prototype.scrollIntoView ??= () => {}
    const dialog = await openMove(
      {
        ...data.accounts[0],
        id: 'f2',
        type: 'fediverse',
        identifier: '@alice@old.example',
        restoring: { name: 'alice', domain: '' },
      },
      ['a.example', 'b.example']
    )
    // The first the user may reserve on, until they choose another.
    await waitFor(() =>
      expect(state.post).toHaveBeenCalledWith(
        '-/user/networks/handle/available',
        { name: 'alice', domain: 'a.example' },
        expect.anything()
      )
    )
    await act(async () => {
      fireEvent.keyDown(within(dialog).getByRole('combobox'), { key: 'Enter' })
    })
    await act(async () => {
      fireEvent.click(await screen.findByRole('option', { name: 'b.example' }))
    })
    await waitFor(() =>
      expect(state.post).toHaveBeenCalledWith(
        '-/user/networks/handle/available',
        { name: 'alice', domain: 'b.example' },
        expect.anything()
      )
    )
    await confirmMove(dialog)
    // THE POINT: the move names the domain the user chose.
    await waitFor(() =>
      expect(state.post).toHaveBeenCalledWith(
        '-/user/networks/account/update',
        { id: 'f2', handle: 'alice', domain: 'b.example' },
        expect.anything()
      )
    )
  })

  it('shows the domain the server names for a move and offers no other, though the user may reserve on several', async () => {
    const dialog = await openMove(
      {
        ...data.accounts[0],
        id: 'b1',
        type: 'bluesky',
        identifier: '@alice.old.example',
        recovery: true,
        restoring: { name: 'alice', domain: 'own.example' },
      },
      ['a.example', 'b.example']
    )
    expect(within(dialog).getByText('@own.example')).toBeTruthy()
    expect(within(dialog).queryByRole('combobox')).toBeNull()
    await waitFor(() =>
      expect(state.post).toHaveBeenCalledWith(
        '-/user/networks/handle/available',
        { name: 'alice', domain: 'own.example' },
        expect.anything()
      )
    )
    await confirmMove(dialog)
    // THE POINT: the move names the domain the server named.
    await waitFor(() =>
      expect(state.post).toHaveBeenCalledWith(
        '-/user/networks/account/update',
        { id: 'b1', handle: 'alice', domain: 'own.example' },
        expect.anything()
      )
    )
  })

  it('moves a restored account here onto a free handle only once reserving it is confirmed, and says why where refused', async () => {
    const moving = {
      ...data.accounts[0],
      id: 'b1',
      type: 'bluesky',
      recovery: true,
      restoring: { name: 'alice', domain: 'example.com' },
    }
    let refusal: Error | null = null
    state.post.mockImplementation((url: string, body: { name?: string }) => {
      if (url === '-/user/networks/handle/available') {
        const name = (body.name ?? '').replace(/-/g, '_')
        return Promise.resolve({
          available: name === 'alicia_y',
          reason: name === 'alicia_y' ? '' : 'taken',
          domain: 'example.com',
          name,
        })
      }
      return refusal ? Promise.reject(refusal) : Promise.resolve({})
    })
    const opened = vi.fn()
    const client = new QueryClient()
    render(
      <QueryClientProvider client={client}>
        <I18nProvider i18n={i18n}>
          <HandleDialog
            account={moving}
            accounts={[moving]}
            handles={[]}
            domains={['example.com']}
            onOpenChange={opened}
          />
        </I18nProvider>
      </QueryClientProvider>
    )
    const move = () => screen.getByRole('button', { name: 'Move here' })
    const confirm = async () => {
      await act(async () => {
        fireEvent.click(move())
      })
      expect(await screen.findByText('Reserve this handle?')).toBeTruthy()
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Reserve' }))
      })
    }
    // The handle it would take is checked as any other: taken, so not offered.
    expect(screen.getByLabelText('Handle')).toHaveValue('alice')
    expect(await screen.findByText('That name is taken')).toBeTruthy()
    expect(move()).toBeDisabled()
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Handle'), {
        target: { value: 'Alicia-Y' },
      })
    })
    expect(await screen.findByText('Available')).toBeTruthy()
    await waitFor(() => expect(move()).not.toBeDisabled())
    await act(async () => {
      fireEvent.click(move())
    })
    expect(await screen.findByText('Reserve this handle?')).toBeTruthy()
    // THE POINT: a handle is permanent, so nothing moves until the question is answered.
    expect(state.post).not.toHaveBeenCalledWith(
      '-/user/networks/account/update',
      expect.anything(),
      expect.anything()
    )
    // Refused: the server's words, and the dialog stays open.
    refusal = new Error('That handle is no longer free')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Reserve' }))
    })
    await waitFor(() =>
      expect(state.post).toHaveBeenCalledWith(
        '-/user/networks/account/update',
        { id: 'b1', handle: 'alicia_y', domain: 'example.com' },
        expect.anything()
      )
    )
    await waitFor(() =>
      expect(state.error).toHaveBeenCalledWith('That handle is no longer free')
    )
    expect(opened).not.toHaveBeenCalledWith(false)
    expect(screen.getByRole('dialog', { name: 'Move here' })).toBeTruthy()
    // A refusal with no words of its own says the move failed.
    refusal = new Error('')
    await confirm()
    await waitFor(() =>
      expect(state.error).toHaveBeenLastCalledWith('Could not move the account')
    )
    expect(opened).not.toHaveBeenCalledWith(false)
    // Moved: said, and closed.
    refusal = null
    await confirm()
    await waitFor(() =>
      expect(state.success).toHaveBeenCalledWith('Account moved')
    )
    expect(opened).toHaveBeenCalledWith(false)
  })

  it('moves a restored account here at once onto a handle the user already holds, with no Bluesky account on it', async () => {
    const held = (name: string, extra = {}) => ({
      domain: 'example.com',
      name,
      parent: '',
      kind: 'handle',
      created: 1700000000,
      addresses: { bluesky: `@${name.replace(/_/g, '-')}.example.com` },
      ...extra,
    })
    const waiting = {
      ...data.accounts[0],
      id: 'b1',
      type: 'bluesky',
      identifier: '@alice.old.example',
      restoring: { name: 'alice', domain: 'example.com' },
    }
    const other = {
      ...waiting,
      id: 'b2',
      identifier: '@carol.old.example',
      restoring: { name: 'dave', domain: 'example.com' },
    }
    const busy = {
      ...data.accounts[0],
      id: 'b3',
      type: 'bluesky',
      identifier: '@bob.example.com',
    }
    state.post.mockImplementation((url: string, body: { name?: string }) =>
      Promise.resolve(
        url === '-/user/networks/handle/available'
          ? {
              available: false,
              reason: 'taken',
              domain: 'example.com',
              name: (body.name ?? '').replace(/-/g, '_'),
            }
          : {}
      )
    )
    const client = new QueryClient()
    render(
      <QueryClientProvider client={client}>
        <I18nProvider i18n={i18n}>
          <HandleDialog
            account={waiting}
            accounts={[waiting, other, busy]}
            handles={[
              held('zoe'),
              held('alice'),
              held('alice_x', { parent: 'alice' }),
              held('bob'),
              held('dave'),
              held('group', { kind: 'community' }),
              held('eve', { domain: 'own.example' }),
            ]}
            domains={['example.com']}
            onOpenChange={() => {}}
          />
        </I18nProvider>
      </QueryClientProvider>
    )
    const move = () => screen.getByRole('button', { name: 'Move here' })
    // Those free for it, in order: the one it would take among them, but not
    // one with a Bluesky account, nor one another account would take, nor a
    // community's, nor another domain's.
    expect(
      screen
        .getAllByRole('button')
        .map((b) => b.textContent)
        .filter(
          (name) => name && !['Cancel', 'Close', 'Move here'].includes(name)
        )
    ).toEqual(['alice', 'alice_x', 'zoe'])
    for (const name of ['bob', 'dave', 'group', 'eve']) {
      expect(screen.queryByRole('button', { name })).toBeNull()
    }
    // The one it would take is theirs already: offered as it opens.
    expect(screen.getByLabelText('Handle')).toHaveValue('alice')
    expect(screen.getByText('Available')).toBeTruthy()
    expect(move()).not.toBeDisabled()
    // One with an account on it is still taken.
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Handle'), {
        target: { value: 'bob' },
      })
    })
    expect(await screen.findByText('That name is taken')).toBeTruthy()
    expect(move()).toBeDisabled()
    // A name a hyphen is typed in is the one an underscore writes.
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Handle'), {
        target: { value: 'alice-x' },
      })
    })
    expect(await screen.findByText('Available')).toBeTruthy()
    expect(screen.queryByText('That name is taken')).toBeNull()
    // Theirs already, so nothing is reserved and nothing is asked.
    await act(async () => {
      fireEvent.click(move())
    })
    await waitFor(() =>
      expect(state.post).toHaveBeenCalledWith(
        '-/user/networks/account/update',
        { id: 'b1', handle: 'alice_x', domain: 'example.com' },
        expect.anything()
      )
    )
    expect(screen.queryByText('Reserve this handle?')).toBeNull()
    // Picking one fills the field.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'zoe' }))
    })
    expect(screen.getByLabelText('Handle')).toHaveValue('zoe')
  })

  it('moves a restored account back onto its own handle, on its own domain, though the handle names the account itself', async () => {
    const waiting = {
      ...data.accounts[0],
      id: 'b1',
      type: 'bluesky',
      identifier: 'alice.own.example',
      restoring: { name: 'alice', domain: 'own.example' },
    }
    state.post.mockImplementation((url: string, body: { name?: string }) =>
      Promise.resolve(
        url === '-/user/networks/handle/available'
          ? {
              available: false,
              reason: 'taken',
              domain: 'own.example',
              name: body.name ?? '',
            }
          : {}
      )
    )
    const client = new QueryClient()
    render(
      <QueryClientProvider client={client}>
        <I18nProvider i18n={i18n}>
          <HandleDialog
            account={waiting}
            accounts={[waiting]}
            handles={[
              {
                domain: 'own.example',
                name: 'alice',
                parent: '',
                kind: 'handle',
                created: 1700000000,
                addresses: { bluesky: 'alice.own.example' },
              },
            ]}
            domains={['example.com']}
            onOpenChange={() => {}}
          />
        </I18nProvider>
      </QueryClientProvider>
    )
    const move = () => screen.getByRole('button', { name: 'Move here' })
    // THE POINT: its own handle is offered and is theirs, not taken.
    expect(screen.getByRole('button', { name: 'alice' })).toBeTruthy()
    expect(screen.getByText('Available')).toBeTruthy()
    expect(move()).not.toBeDisabled()
    await act(async () => {
      fireEvent.click(move())
    })
    await waitFor(() =>
      expect(state.post).toHaveBeenCalledWith(
        '-/user/networks/account/update',
        // THE POINT: the move names the domain the dialog showed, so the
        // server can refuse it if the account would now go elsewhere.
        { id: 'b1', handle: 'alice', domain: 'own.example' },
        expect.anything()
      )
    )
    expect(screen.queryByText('Reserve this handle?')).toBeNull()
  })

  it('does not offer its own handle while another hosted Bluesky account is on it, whichever is listed first', async () => {
    const waiting = {
      ...data.accounts[0],
      id: 'b1',
      type: 'bluesky',
      identifier: 'alice.own.example',
      restoring: { name: 'alice', domain: 'own.example' },
    }
    const other = {
      ...data.accounts[0],
      id: 'b2',
      type: 'bluesky',
      identifier: 'alice.own.example',
    }
    state.post.mockImplementation((url: string, body: { name?: string }) =>
      Promise.resolve(
        url === '-/user/networks/handle/available'
          ? {
              available: false,
              reason: 'taken',
              domain: 'own.example',
              name: body.name ?? '',
            }
          : {}
      )
    )
    for (const accounts of [
      [waiting, other],
      [other, waiting],
    ]) {
      const client = new QueryClient()
      const view = render(
        <QueryClientProvider client={client}>
          <I18nProvider i18n={i18n}>
            <HandleDialog
              account={waiting}
              accounts={accounts}
              handles={[
                {
                  domain: 'own.example',
                  name: 'alice',
                  parent: '',
                  kind: 'handle',
                  created: 1700000000,
                  addresses: { bluesky: 'alice.own.example' },
                },
              ]}
              domains={['example.com']}
              onOpenChange={() => {}}
            />
          </I18nProvider>
        </QueryClientProvider>
      )
      // THE POINT: the handle is the other account's, so it is neither
      // offered nor theirs, whichever account the list names first.
      expect(screen.queryByRole('button', { name: 'alice' })).toBeNull()
      expect(await screen.findByText('That name is taken')).toBeTruthy()
      expect(screen.queryByText('Available')).toBeNull()
      expect(screen.getByRole('button', { name: 'Move here' })).toBeDisabled()
      view.unmount()
    }
  })

  it('does not offer a handle another restored account waits for under another spelling', async () => {
    const waiting = {
      ...data.accounts[0],
      id: 'b1',
      type: 'bluesky',
      identifier: 'alice.old.example',
      restoring: { name: 'alice', domain: 'own.example' },
    }
    const other = {
      ...data.accounts[0],
      id: 'b2',
      type: 'bluesky',
      identifier: 'bob.old.example',
      restoring: { name: 'Bob-x', domain: 'own.example' },
    }
    state.post.mockResolvedValue({
      available: false,
      reason: 'taken',
      domain: 'own.example',
      name: 'alice',
    })
    const client = new QueryClient()
    render(
      <QueryClientProvider client={client}>
        <I18nProvider i18n={i18n}>
          <HandleDialog
            account={waiting}
            accounts={[waiting, other]}
            handles={[
              {
                domain: 'own.example',
                name: 'bob_x',
                parent: '',
                kind: 'handle',
                created: 1700000000,
                addresses: {},
              },
              {
                domain: 'own.example',
                name: 'carol',
                parent: '',
                kind: 'handle',
                created: 1700000000,
                addresses: {},
              },
            ]}
            domains={['example.com']}
            onOpenChange={() => {}}
          />
        </I18nProvider>
      </QueryClientProvider>
    )
    // A free handle of the user's is offered...
    expect(await screen.findByRole('button', { name: 'carol' })).toBeTruthy()
    // THE POINT: ...but not the one the other account waits for, though it
    // spelt the name with a capital and a hyphen.
    expect(screen.queryByRole('button', { name: 'bob_x' })).toBeNull()
  })

  it('says what is free of a name typed with a hyphen', async () => {
    state.post.mockImplementation((url: string, body: { name?: string }) => {
      const name = (body.name ?? '').replace(/-/g, '_')
      return Promise.resolve(
        url === '-/user/networks/handle/available'
          ? {
              available: name === 'alice_y',
              reason: name === 'alice_y' ? '' : 'taken',
              domain: 'example.com',
              name,
            }
          : {}
      )
    })
    const client = new QueryClient()
    render(
      <QueryClientProvider client={client}>
        <I18nProvider i18n={i18n}>
          <HandleDialog
            account={{
              ...data.accounts[0],
              restoring: { name: 'alice', domain: 'example.com' },
            }}
            accounts={[]}
            handles={[]}
            domains={['example.com']}
            onOpenChange={() => {}}
          />
        </I18nProvider>
      </QueryClientProvider>
    )
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Handle'), {
        target: { value: 'alice-y' },
      })
    })
    expect(await screen.findByText('Available')).toBeTruthy()
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Move here' })
      ).not.toBeDisabled()
    )
  })

  it('offers the domain of a handle the user holds where they may not reserve, once and in order, and moves the account onto it', async () => {
    // The domain is a Radix select, which jsdom lacks the pointer and scroll
    // calls for.
    Element.prototype.hasPointerCapture ??= () => false
    Element.prototype.releasePointerCapture ??= () => {}
    Element.prototype.scrollIntoView ??= () => {}
    const held = (name: string, domain: string, extra = {}) => ({
      domain,
      name,
      parent: '',
      kind: 'handle',
      created: 1700000000,
      addresses: {},
      ...extra,
    })
    const waiting = {
      ...data.accounts[0],
      id: 'f2',
      type: 'fediverse',
      identifier: '@alice@old.example',
      restoring: { name: 'alice', domain: '' },
    }
    // Another account of its network waits for carol, so carol's domain is
    // not offered for her.
    const other = {
      ...waiting,
      id: 'f3',
      identifier: '@carol@old.example',
      restoring: { name: 'carol', domain: '' },
    }
    const handles = [
      held('alice', 'given10.example'),
      held('zoe', 'b.example'),
      held('sam', 'given2.example'),
      held('carol', 'taken.example'),
      held('club', 'club.example', { kind: 'community' }),
    ]
    state.post.mockImplementation((url: string, body: { name?: string }) =>
      Promise.resolve(
        url === '-/user/networks/handle/available'
          ? { available: false, reason: 'domain', domain: '', name: body.name }
          : {}
      )
    )
    const dialog = (account: NetworkAccount) => (
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider i18n={i18n}>
          <HandleDialog
            account={account}
            accounts={[waiting, other]}
            handles={handles}
            domains={['b.example']}
            onOpenChange={() => {}}
          />
        </I18nProvider>
      </QueryClientProvider>
    )
    const view = render(dialog(waiting))
    await act(async () => {
      fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' })
    })
    // THE POINT: the domains of the handles it may take are offered beside
    // the one the user may reserve on, each once, in the page's order.
    expect(
      (await screen.findAllByRole('option')).map((o) => o.textContent)
    ).toEqual(['b.example', 'given2.example', 'given10.example'])
    await act(async () => {
      fireEvent.click(screen.getByRole('option', { name: 'given10.example' }))
    })
    // The handle held there is theirs: offered, and moved onto at once.
    expect(screen.getByRole('button', { name: 'alice' })).toBeTruthy()
    expect(screen.getByText('Available')).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Move here' }))
    })
    await waitFor(() =>
      expect(state.post).toHaveBeenCalledWith(
        '-/user/networks/account/update',
        { id: 'f2', handle: 'alice', domain: 'given10.example' },
        expect.anything()
      )
    )
    expect(screen.queryByText('Reserve this handle?')).toBeNull()
    view.unmount()
    // A domain the server names stays the only one, whatever the user holds.
    render(
      dialog({ ...waiting, restoring: { name: 'alice', domain: 'b.example' } })
    )
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.getByText('@b.example')).toBeTruthy()
  })

  it('moves a hosted account to the address given', async () => {
    state.post.mockResolvedValue({})
    const client = new QueryClient()
    render(
      <QueryClientProvider client={client}>
        <I18nProvider i18n={i18n}>
          <MoveDialog account={data.accounts[0]} onOpenChange={() => {}} />
        </I18nProvider>
      </QueryClientProvider>
    )
    expect(screen.getByRole('button', { name: 'Move' })).toBeDisabled()
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Account to move to'), {
        target: { value: '@alice@new.example' },
      })
    })
    // A step-up dismissed moves nothing.
    state.stepUp.mockImplementationOnce(() => {})
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Move' }))
    })
    expect(state.post).not.toHaveBeenCalled()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Move' }))
    })
    // THE POINT: the followers are moved for good, so the move carries a
    // step-up's proof.
    await waitFor(() =>
      expect(state.post).toHaveBeenCalledWith(
        '-/user/networks/account/move',
        { id: 'f1', address: '@alice@new.example', token: 'proof' },
        expect.anything()
      )
    )
  })

  it('copies the server, the address and the password inside the click, as the shell allows', async () => {
    state.post.mockResolvedValue({ password: 'mochi-secret' })
    render(
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider i18n={i18n}>
          <PasswordDialog
            account={{ ...data.accounts[0], domain: 'example.com' }}
            feeds={[]}
            onOpenChange={() => {}}
          />
        </I18nProvider>
      </QueryClientProvider>
    )
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Copy' })[0])
    })
    expect(state.copy).toHaveBeenCalledWith('https://example.com')
    expect(state.success).toHaveBeenCalledWith('Copied')
    // A copy the shell could not make says so.
    state.copy.mockResolvedValueOnce(false)
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: 'Copy' })[1])
    })
    expect(state.copy).toHaveBeenCalledWith('@alice@example.com')
    expect(state.error).toHaveBeenCalledWith('Could not copy')
  })

  it("takes no more of a device's name than the server does, counted in bytes", async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider i18n={i18n}>
          <PasswordDialog
            account={{ ...data.accounts[0], domain: 'example.com' }}
            feeds={[]}
            onOpenChange={() => {}}
          />
        </I18nProvider>
      </QueryClientProvider>
    )
    const device = screen.getByLabelText('Device') as HTMLInputElement
    // Sixty Cyrillic letters are 120 bytes; the server takes 100.
    await act(async () => {
      fireEvent.change(device, { target: { value: 'я'.repeat(60) } })
    })
    expect(device.value).toBe('я'.repeat(50))
    await act(async () => {
      fireEvent.change(device, { target: { value: 'Laptop' } })
    })
    expect(device.value).toBe('Laptop')
  })
})
