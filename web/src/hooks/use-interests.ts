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
import { optimistic, requestHelpers } from '@mochi/web'
import endpoints from '@/api/endpoints'
import { fresh } from '@/lib/fresh'

const NO_TOAST = { mochi: { showGlobalErrorToast: false } } as const

interface Interest {
  qid: string
  label: string
  weight: number
  updated: number
}

interface InterestsResponse {
  interests: Interest[]
  summary: string
  // The language the labels were resolved in.
  language: string
}

interface SearchResult {
  qid: string
  label: string
  description: string
}

interface SearchResponse {
  results: SearchResult[]
}

export type { Interest, SearchResult }

// Shared by the hook and the interests page's loader.
export function interestsQuery() {
  return queryOptions({
    queryKey: ['interests'],
    queryFn: () =>
      requestHelpers.get<InterestsResponse>(endpoints.user.interests),
    staleTime: fresh.page,
  })
}

export function useInterests() {
  return useQuery(interestsQuery())
}

export function useInterestSet() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (data: { qid: string; weight: number }) =>
      requestHelpers.post<{ ok: boolean }>(endpoints.user.interestsSet, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['interests'] })
    },
  })
}

// The row goes on the click and comes back if the server refuses. The caller
// says so from the promise: the row it would say it from is gone by then.
export function useInterestRemove() {
  const queryClient = useQueryClient()
  const patch = optimistic(queryClient, (qid: string) => [
    {
      filters: { queryKey: ['interests'], exact: true },
      update: (old: InterestsResponse) => ({
        ...old,
        interests: old.interests.filter((interest) => interest.qid !== qid),
      }),
    },
  ])
  return useMutation({
    mutationFn: (qid: string) =>
      requestHelpers.post<{ ok: boolean }>(endpoints.user.interestsRemove, {
        qid,
      }),
    onMutate: patch.onMutate,
    onError: (_error, _qid, context) => patch.rollback(context),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['interests'] })
    },
  })
}

// The search box says when a search is refused, once and only for the query
// it still holds, so the request does not toast as well.
export function useInterestSearch() {
  return useMutation({
    mutationFn: (query: string) =>
      requestHelpers.post<SearchResponse>(
        endpoints.user.interestsSearch,
        { query },
        NO_TOAST
      ),
  })
}

export function useInterestSummary() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () =>
      requestHelpers.post<{ summary: string }>(
        endpoints.user.interestsSummary,
        {}
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['interests'] })
    },
  })
}
