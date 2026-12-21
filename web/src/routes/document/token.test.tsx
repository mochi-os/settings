// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
// The server's documents are drawn outside the signed-in layout, whose
// beforeLoad was once the only place the token was put in the store; every
// page, those too, now waits for it at the root, so a signed-in user's
// request for one carries it and is answered in their own language.
import { useAuthStore } from '@mochi/web'
import { describe, expect, it, vi } from 'vitest'
import { Route } from '../__root'

const beforeLoad = () =>
  (Route.options.beforeLoad as unknown as () => Promise<void>)()

describe('the root route', () => {
  it('puts the token in the store before any page loads', async () => {
    let done = false
    const initialize = vi.fn(async () => {
      await Promise.resolve()
      done = true
    })
    useAuthStore.setState({ isInitialized: false, initialize })
    await beforeLoad()
    expect(initialize).toHaveBeenCalledTimes(1)
    expect(done).toBe(true)
  })

  it('does not ask again once the store has it', async () => {
    const initialize = vi.fn(async () => {})
    useAuthStore.setState({ isInitialized: true, initialize })
    await beforeLoad()
    expect(initialize).not.toHaveBeenCalled()
  })
})
