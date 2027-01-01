// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { i18n } from '@lingui/core'
import { I18nProvider } from '@lingui/react'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SystemDocuments } from './documents'

type Block = (locations: {
  current: { pathname: string }
  next: { pathname: string }
}) => boolean

const state = vi.hoisted(() => ({
  navigate: vi.fn(),
  proceed: vi.fn(),
  reset: vi.fn(),
  blocked: false,
  block: null as Block | null,
  indexError: null as Error | null,
  document: undefined as object | undefined,
  documentError: null as Error | null,
  refetchDocument: vi.fn(),
}))

const rules = {
  name: 'rules',
  language: 'en',
  body: 'Be kind.',
  default: 'Be kind.',
  updated: 0,
}

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => state.navigate,
  useBlocker: (options: { shouldBlockFn: Block }) => {
    state.block = options.shouldBlockFn
    return state.blocked
      ? { status: 'blocked', proceed: state.proceed, reset: state.reset }
      : { status: 'idle' }
  },
}))

vi.mock('@/routes/_authenticated/system/documents', () => ({
  Route: { useSearch: () => ({ tab: 'rules', language: 'en' }) },
}))

vi.mock('@/lib/use-step-up', () => ({
  useStepUp: () => ({ request: vi.fn(), dialog: null }),
}))

vi.mock('@/hooks/use-system-documents', () => ({
  useSystemDocumentsData: () => ({
    data: {
      documents: ['rules', 'terms', 'privacy'].map((name) => ({
        name,
        language: 'en',
      })),
    },
    isLoading: false,
    error: state.indexError,
    refetch: vi.fn(),
  }),
  useSystemDocument: () => ({
    data: state.document,
    isLoading: false,
    error: state.documentError,
    refetch: state.refetchDocument,
  }),
  useSetSystemDocument: () => ({ mutate: vi.fn(), isPending: false }),
}))

function show() {
  const page = () => (
    <I18nProvider i18n={i18n}>
      <SystemDocuments />
    </I18nProvider>
  )
  const { rerender } = render(page())
  return () => rerender(page())
}

// Radix tabs switch on mouse down, not click.
function openTab(name: string) {
  const tab = screen.getByRole('tab', { name })
  fireEvent.mouseDown(tab, { button: 0 })
  fireEvent.click(tab)
}

const away = {
  current: { pathname: '/system/documents' },
  next: { pathname: '/user/account' },
}

beforeEach(() => {
  state.navigate.mockReset()
  state.proceed.mockReset()
  state.refetchDocument.mockReset()
  state.blocked = false
  state.indexError = null
  state.document = rules
  state.documentError = null
})

describe('Document editor', () => {
  it('switches document at once when nothing is edited', () => {
    show()
    openTab('Terms and conditions')
    expect(state.navigate).toHaveBeenCalledTimes(1)
    expect(state.navigate.mock.lastCall?.[0].search.tab).toBe('terms')
  })

  it('asks before an unsaved edit is dropped', () => {
    show()
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Be kind. Be brief.' },
    })
    openTab('Terms and conditions')
    expect(state.navigate).not.toHaveBeenCalled()
    expect(screen.getByText('Discard changes?')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
    expect(state.navigate.mock.lastCall?.[0].search.tab).toBe('terms')
  })

  it('holds a link away while an edit is unsaved', () => {
    show()
    expect(state.block!(away)).toBe(false)
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Be kind. Be brief.' },
    })
    expect(state.block!(away)).toBe(true)
    // Switching tab or language changes the search only, and asks itself.
    expect(state.block!({ current: away.current, next: away.current })).toBe(
      false
    )
  })

  it('leaves once the edit is discarded', () => {
    state.blocked = true
    show()
    expect(screen.getByText('Discard changes?')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }))
    expect(state.proceed).toHaveBeenCalledTimes(1)
  })
})

describe('Documents after a failed load', () => {
  it('says a document failed to load and offers to try again, rather than that there is none', () => {
    state.document = undefined
    state.documentError = new Error('documents are down')
    show()
    expect(screen.getByText('documents are down')).toBeInTheDocument()
    expect(
      screen.queryByText('No document available for this language.')
    ).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(state.refetchDocument).toHaveBeenCalledTimes(1)
  })

  it('still says there is none where the load worked', () => {
    state.document = undefined
    show()
    expect(
      screen.getByText('No document available for this language.')
    ).toBeInTheDocument()
  })

  // The editor holds the text, so an error in its place threw it away.
  it('keeps an unsaved edit when a refresh fails', () => {
    const redraw = show()
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Be kind. Be brief.' },
    })
    state.indexError = new Error('list is down')
    state.documentError = new Error('documents are down')
    redraw()
    expect(screen.getByRole('textbox')).toHaveValue('Be kind. Be brief.')
  })
})
