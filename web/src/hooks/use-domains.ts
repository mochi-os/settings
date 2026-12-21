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
  Domain,
  DomainsData,
  DomainDetails,
  UserSearchResult,
  App,
  Entity,
} from '@/types/domains'
import {
  naturalCompare,
  optimistic,
  requestHelpers,
  useDebounce,
} from '@mochi/web'
import endpoints from '@/api/endpoints'
import { fresh } from '@/lib/fresh'

const NO_GLOBAL_ERROR_TOAST_CONFIG = {
  mochi: { showGlobalErrorToast: false },
} as const

// Shared by the hook and the loaders that start it: the layout's, for the
// sidebar's Domains entry, and the domains page's.
export function domainsQuery() {
  return queryOptions({
    queryKey: ['domains'],
    queryFn: () => requestHelpers.get<DomainsData>(endpoints.domains.data),
    staleTime: fresh.layout,
  })
}

export function useDomainsData() {
  return useQuery(domainsQuery())
}

// Step-up gated: token is the proof, spent by this one call.
export function useCreateDomain() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (data: { domain: string; token: string }) =>
      requestHelpers.post(
        endpoints.domains.create,
        data,
        NO_GLOBAL_ERROR_TOAST_CONFIG
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['domains'] })
    },
  })
}

export function useDomainDetails(domain: string) {
  return useQuery({
    queryKey: ['domains', domain],
    queryFn: () =>
      requestHelpers.get<DomainDetails>(endpoints.domains.get, {
        params: { domain },
      }),
    enabled: !!domain,
  })
}

// Step-up gated: token is the proof, spent by this one call.
interface DomainUpdate {
  domain: string
  verified?: boolean
  tls?: boolean
  automatic?: boolean
  token: string
}

// A domain shows the change on the click, so its Verified and TLS switches
// move at once, an automatic domain opened to everyone loses its button, and
// each goes back if the server refuses.
export function useUpdateDomain() {
  const queryClient = useQueryClient()
  const patch = optimistic(queryClient, (data: DomainUpdate) => {
    const changed = (old: Domain): Domain => ({
      ...old,
      ...(data.verified === undefined
        ? {}
        : { verified: data.verified ? 1 : 0 }),
      ...(data.tls === undefined ? {} : { tls: data.tls ? 1 : 0 }),
      ...(data.automatic === undefined ? {} : { automatic: data.automatic }),
    })
    return [
      {
        filters: { queryKey: ['domains'], exact: true },
        update: (old: DomainsData) => ({
          ...old,
          domains: old.domains.map((row) =>
            row.domain === data.domain ? changed(row) : row
          ),
        }),
      },
      {
        filters: { queryKey: ['domains', data.domain], exact: true },
        update: (old: DomainDetails) => ({
          ...old,
          domain: changed(old.domain),
        }),
      },
    ]
  })
  return useMutation({
    mutationFn: (data: DomainUpdate) =>
      requestHelpers.post(
        endpoints.domains.update,
        data,
        NO_GLOBAL_ERROR_TOAST_CONFIG
      ),
    onMutate: patch.onMutate,
    onError: (_error, _data, context) => patch.rollback(context),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['domains'] })
      queryClient.invalidateQueries({ queryKey: ['domains', variables.domain] })
    },
  })
}

// Step-up gated: token is the proof, spent by this one call.
export function useDeleteDomain() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (data: { domain: string; token: string }) =>
      requestHelpers.post(
        endpoints.domains.delete,
        data,
        NO_GLOBAL_ERROR_TOAST_CONFIG
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['domains'] })
    },
  })
}

export function useVerifyDomain() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (domain: string) =>
      requestHelpers.post<{ verified: boolean }>(
        endpoints.domains.verify,
        { domain },
        NO_GLOBAL_ERROR_TOAST_CONFIG
      ),
    onSuccess: (_, domain) => {
      queryClient.invalidateQueries({ queryKey: ['domains'] })
      queryClient.invalidateQueries({ queryKey: ['domains', domain] })
    },
  })
}

// An administrator's route changes are step-up gated, outside a path
// delegated to them: token is the proof, spent by this one call. A
// delegate's changes to their own routes send none.
export function useCreateRoute() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (data: {
      domain: string
      path: string
      method: string
      target: string
      priority?: number
      token?: string
    }) =>
      requestHelpers.post(
        endpoints.domains.routeCreate,
        data,
        NO_GLOBAL_ERROR_TOAST_CONFIG
      ),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['domains', variables.domain] })
    },
  })
}

export function useUpdateRoute() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (data: {
      domain: string
      path: string
      method?: string
      target?: string
      priority?: number
      enabled?: boolean
      token?: string
    }) =>
      requestHelpers.post(
        endpoints.domains.routeUpdate,
        data,
        NO_GLOBAL_ERROR_TOAST_CONFIG
      ),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['domains', variables.domain] })
    },
  })
}

export function useDeleteRoute() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (data: { domain: string; path: string; token?: string }) =>
      requestHelpers.post(
        endpoints.domains.routeDelete,
        data,
        NO_GLOBAL_ERROR_TOAST_CONFIG
      ),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['domains', variables.domain] })
    },
  })
}

// Step-up gated: token is the proof, spent by this one call.
export function useCreateDelegation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (data: {
      domain: string
      path: string
      owner: string
      token: string
    }) =>
      requestHelpers.post(
        endpoints.domains.delegationCreate,
        data,
        NO_GLOBAL_ERROR_TOAST_CONFIG
      ),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['domains', variables.domain] })
    },
  })
}

// Step-up gated: token is the proof, spent by this one call.
export function useDeleteDelegation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (data: {
      domain: string
      path: string
      owner: string
      token: string
    }) =>
      requestHelpers.post(
        endpoints.domains.delegationDelete,
        data,
        NO_GLOBAL_ERROR_TOAST_CONFIG
      ),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: ['domains', variables.domain] })
    },
  })
}

// Debounced inside the hook rather than at the call site: this drives an
// autocomplete, so an undebounced query searches the whole user table on every
// keystroke, and a caller that forgot would reintroduce that silently.
export function useUserSearch(query: string) {
  const debounced = useDebounce(query, 300)
  return useQuery({
    queryKey: ['users', 'search', debounced],
    queryFn: async () => {
      const result = await requestHelpers.get<{ users: UserSearchResult[] }>(
        endpoints.domains.userSearch,
        { params: { query: debounced } }
      )
      return result.users
    },
    enabled: debounced.length >= 2,
  })
}

export function useApps() {
  return useQuery({
    queryKey: ['apps'],
    queryFn: async () => {
      const result = await requestHelpers.get<{ apps: App[] }>(
        endpoints.domains.apps
      )
      return [...result.apps].sort((a, b) => naturalCompare(a.name, b.name))
    },
  })
}

export function useEntities() {
  return useQuery({
    queryKey: ['entities'],
    queryFn: async () => {
      const result = await requestHelpers.get<{ entities: Entity[] }>(
        endpoints.domains.entities
      )
      return [...result.entities].sort((a, b) => naturalCompare(a.name, b.name))
    },
  })
}
