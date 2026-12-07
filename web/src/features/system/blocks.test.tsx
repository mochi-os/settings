// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import type { SystemBlocks as SystemBlocksData } from '@/types/moderation'
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SystemBlocks } from './blocks'

const state = vi.hoisted(() => ({
  data: null as SystemBlocksData | null,
  add: vi.fn(),
  remove: vi.fn(),
}))

vi.mock('@mochi/web', async (original) => ({
  ...(await original<typeof import('@mochi/web')>()),
  toast: { success: vi.fn(), error: vi.fn() },
  usePageTitle: () => {},
}))

vi.mock('@/hooks/use-system-moderation', () => ({
  useSystemBlocks: () => ({
    data: state.data,
    isLoading: false,
    error: null,
    refetch: vi.fn(),
  }),
  useSystemBlockChange: (action: 'add' | 'remove') => ({
    mutateAsync: action === 'add' ? state.add : state.remove,
    isPending: false,
  }),
}))

function show(data: SystemBlocksData) {
  state.data = data
  render(
    <I18nProvider i18n={i18n}>
      <SystemBlocks />
    </I18nProvider>
  )
}

describe('System blocks', () => {
  beforeEach(() => {
    i18n.load('en', {})
    i18n.activate('en')
    state.add.mockReset()
    state.remove.mockReset()
  })

  it('lists servers and people, an XMPP address without its scheme', () => {
    show({
      domains: [{ domain: 'spam.example', created: 1700000000 }],
      people: [
        {
          actor: 'xmpp:troll@chat.example',
          name: '',
          address: '',
          created: 1700000000,
        },
        {
          actor: '@bot:matrix.example',
          name: '',
          address: '',
          created: 1700000000,
        },
      ],
    })
    expect(screen.getByText('spam.example')).toBeTruthy()
    expect(screen.getByText('troll@chat.example')).toBeTruthy()
    expect(screen.getByText('@bot:matrix.example')).toBeTruthy()
    expect(screen.getByText('Server')).toBeTruthy()
    expect(screen.getAllByText('Person')).toHaveLength(2)
  })

  it('names a blocked person, their address beneath, never their id where either is kept', () => {
    show({
      domains: [],
      people: [
        {
          actor: 'did:plc:abcdefghijklmnopqrstuvwx',
          name: 'Troll',
          address: '@troll.example.com',
          created: 1700000000,
        },
        {
          actor: 'https://remote.example/users/loud',
          name: '',
          address: '@loud@remote.example',
          created: 1700000000,
        },
      ],
    })
    expect(screen.getByText('Troll')).toBeTruthy()
    expect(screen.getByText('@troll.example.com')).toBeTruthy()
    expect(screen.getByText('@loud@remote.example')).toBeTruthy()
    expect(screen.queryByText('did:plc:abcdefghijklmnopqrstuvwx')).toBeNull()
    expect(screen.queryByText('https://remote.example/users/loud')).toBeNull()
    expect(screen.getByRole('button', { name: 'Unblock Troll' })).toBeTruthy()
  })

  it('blocks what is typed and lifts a block by its full address', async () => {
    state.add.mockResolvedValue({ domains: [], people: [] })
    state.remove.mockResolvedValue({ domains: [], people: [] })
    show({
      domains: [],
      people: [
        {
          actor: 'xmpp:troll@chat.example',
          name: '',
          address: '',
          created: 1700000000,
        },
      ],
    })
    fireEvent.change(
      screen.getByRole('textbox', { name: 'Domain or person to block' }),
      {
        target: { value: ' spam.example ' },
      }
    )
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Block' }))
    })
    await waitFor(() => expect(state.add).toHaveBeenCalledWith('spam.example'))
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Unblock troll@chat.example' })
      )
    })
    await waitFor(() =>
      expect(state.remove).toHaveBeenCalledWith('xmpp:troll@chat.example')
    )
  })

  it('says when nothing is blocked', () => {
    show({ domains: [], people: [] })
    expect(screen.getByText('Nothing is blocked.')).toBeTruthy()
  })
})
