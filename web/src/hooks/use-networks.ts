// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import type {
  AccountKey,
  Availability,
  NetworkAccount,
  NetworksData,
} from '@/types/networks'
import { requestHelpers } from '@mochi/web'
import endpoints from '@/api/endpoints'
import { fresh } from '@/lib/fresh'

const NO_GLOBAL_ERROR_TOAST_CONFIG = {
  mochi: { showGlobalErrorToast: false },
} as const

// Shared by the hook and the Networks page's loader.
export function networksQuery() {
  return queryOptions({
    queryKey: ['networks'],
    queryFn: () => requestHelpers.get<NetworksData>(endpoints.networks.data),
    staleTime: fresh.page,
  })
}

export function useNetworksData() {
  return useQuery(networksQuery())
}

// Whether the server offers networks, for the sidebar's Networks entry, which
// every page shows: its own small action rather than the whole page's data.
// Under the page's key, so each change the page makes refetches it too.
export function networksOfferedQuery() {
  return queryOptions({
    queryKey: ['networks', 'offered'],
    queryFn: () =>
      requestHelpers.get<{ offered: boolean }>(endpoints.networks.offered),
    staleTime: fresh.layout,
  })
}

export function useNetworksOffered() {
  return useQuery(networksOfferedQuery())
}

// Each change refetches the page's data: a handle reserved, an account made or
// removed, all show up in several places at once.
function useNetworksMutation<T, V>(call: (variables: V) => Promise<T>) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: call,
    // A refusal can change what the page shows too: a move refused for the
    // account now going elsewhere records where it would go.
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['networks'] })
    },
  })
}

export function useHandleAvailable() {
  return (name: string, domain: string) =>
    requestHelpers.post<Availability>(
      endpoints.networks.handleAvailable,
      { name, domain },
      NO_GLOBAL_ERROR_TOAST_CONFIG
    )
}

export function useHandleReserve() {
  return useNetworksMutation((data: { name: string; domain: string }) =>
    requestHelpers.post(
      endpoints.networks.handleReserve,
      data,
      NO_GLOBAL_ERROR_TOAST_CONFIG
    )
  )
}

// Step-up gated, since the handle's accounts go with it: token is the proof,
// spent by this one call.
export function useHandleRelease() {
  return useNetworksMutation(
    (data: { name: string; domain: string; token: string }) =>
      requestHelpers.post(
        endpoints.networks.handleRelease,
        data,
        NO_GLOBAL_ERROR_TOAST_CONFIG
      )
  )
}

export function useAccountCreate() {
  return useNetworksMutation(
    (data: {
      network: string
      handle: string
      domain: string
      arriving?: string
    }) =>
      requestHelpers.post<NetworkAccount>(
        endpoints.networks.accountCreate,
        data,
        NO_GLOBAL_ERROR_TOAST_CONFIG
      )
  )
}

export function useAccountLink() {
  return useNetworksMutation((data: Record<string, string>) =>
    requestHelpers.post<NetworkAccount & { url?: string }>(
      endpoints.networks.accountLink,
      data,
      NO_GLOBAL_ERROR_TOAST_CONFIG
    )
  )
}

// A hosted account's removal is step-up gated: token is the proof, spent by
// this one call. Unlinking a linked account takes none.
export function useAccountRemove() {
  return useNetworksMutation((data: { id: string; token?: string }) =>
    requestHelpers.post(
      endpoints.networks.accountRemove,
      data.token ? { id: data.id, token: data.token } : { id: data.id },
      NO_GLOBAL_ERROR_TOAST_CONFIG
    )
  )
}

export function useAccountUpdate() {
  return useNetworksMutation(
    (data: {
      id: string
      label?: string
      profile?: boolean
      automated?: boolean
      handle?: string
      domain?: string
    }) =>
      requestHelpers.post<NetworkAccount>(
        endpoints.networks.accountUpdate,
        data,
        NO_GLOBAL_ERROR_TOAST_CONFIG
      )
  )
}

// The aliases of a hosted fediverse account, as one list; an empty list
// clears them.
export function useAccountAliases() {
  return useNetworksMutation((data: { id: string; aliases: string[] }) =>
    requestHelpers.post<NetworkAccount>(
      endpoints.networks.accountAliases,
      { id: data.id, aliases: JSON.stringify(data.aliases) },
      NO_GLOBAL_ERROR_TOAST_CONFIG
    )
  )
}

// A hosted account's home feed. With create, a new feed replaces previous,
// the home the page last saw ('' for none); a home the account has been given
// since is kept, so a retry makes no second feed.
export function useAccountHome() {
  return useNetworksMutation(
    (data: { id: string; feed: string; create?: string; previous?: string }) =>
      requestHelpers.post<NetworkAccount>(
        endpoints.networks.accountHome,
        data,
        NO_GLOBAL_ERROR_TOAST_CONFIG
      )
  )
}

// The labellers a hosted Bluesky account reads, by identifier (phase 19).
export function useAccountLabelers() {
  return useNetworksMutation((data: { id: string; labelers: string[] }) =>
    requestHelpers.post<NetworkAccount>(
      endpoints.networks.accountUpdate,
      { id: data.id, labelers: JSON.stringify(data.labelers) },
      NO_GLOBAL_ERROR_TOAST_CONFIG
    )
  )
}

// Step-up gated, since the followers are moved for good: token is the proof,
// spent by this one call.
export function useAccountMove() {
  return useNetworksMutation(
    (data: { id: string; address: string; token: string }) =>
      requestHelpers.post<NetworkAccount>(
        endpoints.networks.accountMove,
        data,
        NO_GLOBAL_ERROR_TOAST_CONFIG
      )
  )
}

export function useAccountTest() {
  return (id: string) =>
    requestHelpers.post<{ success: boolean; message: string }>(
      endpoints.networks.accountTest,
      { id },
      NO_GLOBAL_ERROR_TOAST_CONFIG
    )
}

export function useAccountKeys(id: string | null) {
  return useQuery({
    queryKey: ['networks', 'keys', id],
    queryFn: () =>
      requestHelpers.post<AccountKey[]>(endpoints.networks.accountKeys, { id }),
    enabled: !!id,
  })
}

// Step-up gated, as the recovery key is: token is the proof, spent by this
// one call.
export function useAccountKeysReplace() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (data: { id: string; token: string }) =>
      requestHelpers.post(
        endpoints.networks.accountKeysReplace,
        data,
        NO_GLOBAL_ERROR_TOAST_CONFIG
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['networks', 'keys'] })
    },
  })
}

// Step-up gated, since the key can move the account away: token is the
// proof, spent by this one call.
export function useAccountKeysRecovery() {
  const queryClient = useQueryClient()
  return useMutation({
    // confirmed is false where the identity directory may have taken the key
    // but neither its answer nor a second look arrived: the key may be in
    // use, so the user keeps it all the same.
    mutationFn: (data: { id: string; token: string }) =>
      requestHelpers.post<{
        public: string
        private: string
        confirmed?: boolean
      }>(
        endpoints.networks.accountKeysRecovery,
        data,
        NO_GLOBAL_ERROR_TOAST_CONFIG
      ),
    // The private half is shown once and never kept, so the result is not
    // retained past the call either.
    gcTime: 0,
    // The whole list, not only the keys: each account's recovery flag is
    // there, and its "No recovery key" warning stayed until a reload.
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['networks'] })
    },
  })
}

// A password for signing in to a hosted account from another app, shown once.
// Step-up gated, since it does not expire: token is the proof, spent by this
// one call.
export function useAccountPassword() {
  return useMutation({
    mutationFn: (data: { id: string; name: string; token: string }) =>
      requestHelpers.post<{ password: string }>(
        endpoints.networks.accountPassword,
        data,
        NO_GLOBAL_ERROR_TOAST_CONFIG
      ),
    gcTime: 0,
  })
}

// The user's moderation on other networks: a domain or a person blocked, a
// block or a mute lifted. Each refetches the page's data, which carries them.
export function useBlockAdd() {
  return useNetworksMutation((target: string) =>
    requestHelpers.post(
      endpoints.networks.blockAdd,
      { target },
      NO_GLOBAL_ERROR_TOAST_CONFIG
    )
  )
}

export function useBlockRemove() {
  return useNetworksMutation((target: string) =>
    requestHelpers.post(
      endpoints.networks.blockRemove,
      { target },
      NO_GLOBAL_ERROR_TOAST_CONFIG
    )
  )
}

export function useMuteRemove() {
  return useNetworksMutation((actor: string) =>
    requestHelpers.post(
      endpoints.networks.muteRemove,
      { actor },
      NO_GLOBAL_ERROR_TOAST_CONFIG
    )
  )
}
