// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CloseAccountSection } from './close-account'

const state = vi.hoisted(() => ({
  navigate: vi.fn(),
}))

vi.mock('@mochi/web', async (original) => ({
  ...(await original<typeof import('@mochi/web')>()),
  shellNavigateTop: state.navigate,
}))

// The step-up passes at once and the closure succeeds; the page's own
// dialogs are real.
vi.mock('@/lib/use-step-up', () => ({
  useStepUp: () => ({
    request: (run: (token: string) => void) => run('token'),
    dialog: null,
  }),
}))
vi.mock('@/hooks/use-account', async (original) => ({
  ...(await original<typeof import('@/hooks/use-account')>()),
  useCloseAccount: () => ({
    mutate: (
      _variables: { token: string },
      options: { onSuccess: (result: { purge: number }) => void }
    ) => options.onSuccess({ purge: 2000000000 }),
    isPending: false,
  }),
}))

describe('Closing the account', () => {
  beforeEach(() => {
    i18n.load('en', {})
    i18n.activate('en')
    state.navigate.mockReset()
    render(
      <I18nProvider i18n={i18n}>
        <CloseAccountSection />
      </I18nProvider>
    )
  })

  it('leaves for the sign-in page marked as a deliberate sign-out', () => {
    fireEvent.click(screen.getByRole('button', { name: /Close account/ }))
    const buttons = screen.getAllByRole('button', { name: /Close account/ })
    fireEvent.click(buttons[buttons.length - 1])
    expect(screen.getByText('Account scheduled for deletion')).toBeTruthy()
    expect(state.navigate).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: /Go to login/ }))
    // Every session is gone, so the sign-in page forgets the network
    // sign-ins this browser remembers, which this frame cannot reach.
    expect(state.navigate).toHaveBeenCalledWith('/?signedout=1')
  })
})
