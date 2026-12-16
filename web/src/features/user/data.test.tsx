// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { exportStatusQuery } from '@/hooks/use-account'
import { DataSection } from './data'

const state = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  navigate: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  copied: vi.fn(),
}))

vi.mock('@mochi/web', async (original) => ({
  ...(await original<typeof import('@mochi/web')>()),
  requestHelpers: {
    get: (...args: unknown[]) => state.get(...args),
    post: (...args: unknown[]) => state.post(...args),
  },
  shellNavigateTop: (url: string) => state.navigate(url),
  toast: { success: state.success, error: state.error },
  // What the copy would put on the clipboard.
  CopyButton: ({ value, disabled }: { value: string; disabled?: boolean }) => (
    <button disabled={disabled} onClick={() => state.copied(value)}>
      Copy
    </button>
  ),
  // The step-up ceremony is the library's; here it is a button that hands
  // back a proof.
  StepUpDialog: ({
    open,
    onVerified,
    children,
  }: {
    open: boolean
    onVerified: (token: string) => void
    children: ReactNode
  }) =>
    open ? (
      <div>
        {children}
        <button onClick={() => onVerified('proof')}>Verify</button>
      </div>
    ) : null,
}))

let client = new QueryClient()

function show() {
  render(
    <QueryClientProvider client={client}>
      <I18nProvider i18n={i18n}>
        <DataSection />
      </I18nProvider>
    </QueryClientProvider>
  )
}

const BUNDLE = 'mochi-export-20261122-120000-abc-1a2b3c.zip'

// React Query tells its observers of a cache write on the next tick.
const settle = () => act(() => new Promise((done) => setTimeout(done, 10)))

async function submit() {
  fireEvent.click(await screen.findByRole('button', { name: /Download/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Verify' }))
}

describe('the data export', () => {
  beforeEach(() => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    for (const spy of Object.values(state)) spy.mockReset()
  })

  it('downloads a bundle that is ready at once', async () => {
    state.get.mockResolvedValue({ state: 'none', file: '' })
    state.post.mockResolvedValue({ state: 'ready', file: BUNDLE })
    show()
    await submit()
    await waitFor(() => expect(state.navigate).toHaveBeenCalledTimes(1))
    expect(state.navigate.mock.calls[0][0]).toContain(
      'user/account/export/download?file=' + BUNDLE
    )
    expect(state.success).toHaveBeenCalledWith('Your data is downloading')
    // The download does not use the bundle up: it stays offered, with a new
    // export beside it.
    await settle()
    expect(client.getQueryData(exportStatusQuery().queryKey)).toEqual({
      state: 'ready',
      file: BUNDLE,
    })
    expect(
      screen.getByRole('button', { name: /New export/ })
    ).toBeInTheDocument()
  })

  it('shows a build in progress, and offers the bundle once it is ready', async () => {
    state.get.mockResolvedValue({ state: 'none', file: '' })
    state.post.mockResolvedValue({ state: 'building', file: '' })
    show()
    await submit()
    const preparing = await screen.findByRole('button', {
      name: /Preparing your data/,
    })
    expect(preparing).toBeDisabled()
    expect(state.navigate).not.toHaveBeenCalled()

    // The poll finds it built.
    state.get.mockResolvedValue({ state: 'ready', file: BUNDLE })
    await act(() =>
      client.refetchQueries({ queryKey: exportStatusQuery().queryKey })
    )
    await waitFor(() =>
      expect(state.success).toHaveBeenCalledWith(
        'Your data is ready to download'
      )
    )
    fireEvent.click(screen.getByRole('button', { name: /Download/ }))
    expect(state.navigate.mock.calls[0][0]).toContain('file=' + BUNDLE)
    // The server keeps the bundle for its day: read again, it is still
    // offered, and so is a new export beside it.
    await act(() =>
      client.refetchQueries({ queryKey: exportStatusQuery().queryKey })
    )
    await settle()
    fireEvent.click(screen.getByRole('button', { name: /Download/ }))
    expect(state.navigate).toHaveBeenCalledTimes(2)
    expect(state.navigate.mock.calls[1][0]).toContain('file=' + BUNDLE)
    fireEvent.click(screen.getByRole('button', { name: /New export/ }))
    expect(screen.getByRole('button', { name: 'Verify' })).toBeInTheDocument()
  })

  it('says why a build it was watching failed', async () => {
    state.get.mockResolvedValue({ state: 'building', file: '' })
    show()
    await screen.findByRole('button', { name: /Preparing your data/ })
    state.get.mockResolvedValue({
      state: 'failed',
      file: '',
      error: 'The export failed: the disk is full',
    })
    await act(() =>
      client.refetchQueries({ queryKey: exportStatusQuery().queryKey })
    )
    await waitFor(() =>
      expect(state.error).toHaveBeenCalledWith(
        'The export failed: the disk is full'
      )
    )
  })

  it('offers a bundle built while the page was closed', async () => {
    state.get.mockResolvedValue({ state: 'ready', file: BUNDLE })
    show()
    await waitFor(() =>
      expect(client.getQueryData(exportStatusQuery().queryKey)).toEqual({
        state: 'ready',
        file: BUNDLE,
      })
    )
    expect(state.get).toHaveBeenCalledWith('-/user/account/export/status')
    await settle()
    fireEvent.click(screen.getByRole('button', { name: /Download/ }))
    expect(state.navigate.mock.calls[0][0]).toContain('file=' + BUNDLE)
    expect(screen.queryByRole('button', { name: 'Verify' })).toBeNull()
    expect(state.success).not.toHaveBeenCalled()
  })

  it('does not repeat a failure from an earlier visit', async () => {
    const failed = {
      state: 'failed',
      file: '',
      error: 'The export failed: the disk is full',
    }
    state.get.mockResolvedValue(failed)
    show()
    await waitFor(() =>
      expect(client.getQueryData(exportStatusQuery().queryKey)).toEqual(failed)
    )
    await settle()
    fireEvent.click(await screen.findByRole('button', { name: /Download/ }))
    expect(screen.getByRole('button', { name: 'Verify' })).toBeInTheDocument()
    expect(state.error).not.toHaveBeenCalled()
  })

  it('copies the phrase the bundle is sealed with', async () => {
    state.get.mockResolvedValue({ state: 'none', file: '' })
    state.post.mockResolvedValue({ state: 'ready', file: BUNDLE })
    show()
    fireEvent.click(await screen.findByRole('button', { name: /Download/ }))
    fireEvent.change(screen.getByLabelText('Passphrase'), {
      target: { value: '  correct horse battery staple \n' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }))
    await waitFor(() => expect(state.post).toHaveBeenCalledTimes(1))
    const sent = (state.post.mock.calls[0][1] as { passphrase: string })
      .passphrase
    expect(sent).toBe('correct horse battery staple')
    expect(state.copied).toHaveBeenCalledWith(sent)
  })

  it('keeps line breaks and tabs out of the phrase, which the restore form cannot take', async () => {
    state.get.mockResolvedValue({ state: 'none', file: '' })
    state.post.mockResolvedValue({ state: 'ready', file: BUNDLE })
    show()
    fireEvent.click(await screen.findByRole('button', { name: /Download/ }))
    const field = screen.getByLabelText('Passphrase')
    expect(fireEvent.keyDown(field, { key: 'Enter' })).toBe(false)
    // The Enter that confirms an IME's composition is the IME's.
    expect(
      fireEvent.keyDown(field, { key: 'Enter', isComposing: true })
    ).toBe(true)
    // Spelling and correction are off, as in the restore form.
    expect(field).toHaveAttribute('spellcheck', 'false')
    expect(field).toHaveAttribute('autocorrect', 'off')
    expect(field).toHaveAttribute('autocapitalize', 'off')
    expect(field).toHaveAttribute('data-gramm', 'false')
    // Every character drawn as a line break becomes a space; a no-break space
    // stays as typed, since the restore takes it as given.
    fireEvent.change(field, {
      target: {
        value: 'correct horse\nbattery\tstaple\u2028brown\u0085quick\u00a0fox',
      },
    })
    expect(field).toHaveValue(
      'correct horse battery staple brown quick\u00a0fox'
    )
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }))
    await waitFor(() => expect(state.post).toHaveBeenCalledTimes(1))
    expect(
      (state.post.mock.calls[0][1] as { passphrase: string }).passphrase
    ).toBe('correct horse battery staple brown quick\u00a0fox')
  })

  it('keeps the caret where it was when a pasted line break becomes a space', async () => {
    state.get.mockResolvedValue({ state: 'none', file: '' })
    show()
    fireEvent.click(await screen.findByRole('button', { name: /Download/ }))
    const field = screen.getByLabelText('Passphrase') as HTMLTextAreaElement
    // As a paste leaves it: the new value set past React, the caret mid-text.
    const setter = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value'
    )!.set!
    setter.call(field, 'correct\nhorse battery')
    field.setSelectionRange(8, 8)
    fireEvent.input(field)
    expect(field).toHaveValue('correct horse battery')
    expect(field.selectionStart).toBe(8)
  })

  it('offers nothing to copy for a blank phrase', async () => {
    state.get.mockResolvedValue({ state: 'none', file: '' })
    show()
    fireEvent.click(await screen.findByRole('button', { name: /Download/ }))
    fireEvent.change(screen.getByLabelText('Passphrase'), {
      target: { value: '   ' },
    })
    expect(screen.getByRole('button', { name: 'Copy' })).toBeDisabled()
  })

  it("shows the server's reason when the export is refused", async () => {
    state.get.mockResolvedValue({ state: 'none', file: '' })
    state.post.mockRejectedValue(new Error('Passphrase must be at least 12'))
    show()
    await submit()
    await waitFor(() =>
      expect(state.error).toHaveBeenCalledWith('Passphrase must be at least 12')
    )
  })
})

describe('the export status query', () => {
  it('asks again every few seconds only while the bundle is built', () => {
    const interval = exportStatusQuery().refetchInterval as (query: {
      state: { data?: { state: string } }
    }) => number | false
    expect(interval({ state: { data: { state: 'building' } } })).toBe(3000)
    for (const other of ['ready', 'failed', 'none'])
      expect(interval({ state: { data: { state: other } } })).toBe(false)
    expect(interval({ state: {} })).toBe(false)
  })
})
