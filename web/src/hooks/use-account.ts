// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { useCallback } from 'react'
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import type {
  AccountData,
  AuthMethodsResponse,
  OAuthBeginResponse,
  OAuthIdentitiesResponse,
  OAuthProvider,
  SessionsResponse,
  MethodsResponse,
  PasskeysResponse,
  PasskeyRegisterBeginResponse,
  PasskeyRegisterFinishResponse,
  TotpStatusResponse,
  TotpSetupResponse,
  TotpVerifyResponse,
  RecoveryStatusResponse,
  RecoveryGenerateResponse,
} from '@/types/account'
import { useLingui } from '@lingui/react/macro'
import { optimistic, requestHelpers } from '@mochi/web'
import endpoints from '@/api/endpoints'
import { fresh } from '@/lib/fresh'

const NO_GLOBAL_ERROR_TOAST_CONFIG = {
  mochi: { showGlobalErrorToast: false },
} as const

// A mutation whose input or answer is secret: an export passphrase, a TOTP
// secret, recovery codes. React Query keeps a settled mutation's variables and
// data for its gcTime, five minutes by default, and for as long as a mounted
// observer holds it. `run` resets the observer once the call settles and the
// mutation is collected at once, so the only copy left is whatever the caller
// keeps to show.
function useSecretMutation<T, V>(
  call: (variables: V) => Promise<T>,
  onSuccess?: () => void
) {
  const mutation = useMutation({ mutationFn: call, onSuccess, gcTime: 0 })
  const { mutateAsync, reset } = mutation
  const run = useCallback(
    async (variables: V) => {
      try {
        return await mutateAsync(variables)
      } finally {
        reset()
      }
    },
    [mutateAsync, reset]
  )
  return { run, isPending: mutation.isPending }
}

// Name the browser a session's user-agent belongs to. The raw string is a
// hundred characters of version soup, so both session views show the family
// instead; keeping it here stops the two of them drifting apart.
export function useAgentName(): (agent: string | undefined) => string {
  const { t } = useLingui()
  return (agent) => {
    const value = agent || ''
    // The Android client signs in through its HTTP library, which names
    // itself and nothing else.
    if (value.startsWith('okhttp/')) return t`Android client`
    if (value.includes('Chrome')) return 'Chrome'
    if (value.includes('Firefox')) return 'Firefox'
    if (value.includes('Safari')) return 'Safari'
    return t`Unknown browser`
  }
}

// The operating system a session's user-agent names, '' where it names none
// known here; each is a proper name, the same in every language. Checked in
// this order since Android's agent also names Linux, and an iPhone's names
// Mac OS X.
/* eslint-disable lingui/no-unlocalized-strings -- operating systems' own names, kept in every language */
export function agentPlatform(agent: string | undefined): string {
  const value = agent || ''
  if (value.includes('Android')) return 'Android'
  if (/iPhone|iPad|iPod/.test(value)) return 'iOS'
  if (value.includes('CrOS')) return 'ChromeOS'
  if (value.includes('Windows')) return 'Windows'
  if (value.includes('Macintosh') || value.includes('Mac OS X')) return 'macOS'
  if (value.includes('Linux')) return 'Linux'
  return ''
}
/* eslint-enable lingui/no-unlocalized-strings */

// Each query's options are shared by its hook and the route loaders that start
// it, so a loader's answer is the one the hook mounts on.
export function accountDataQuery() {
  return queryOptions({
    queryKey: ['account', 'data'],
    queryFn: () => requestHelpers.get<AccountData>(endpoints.user.account),
    staleTime: fresh.layout,
  })
}

export function useAccountData() {
  return useQuery(accountDataQuery())
}

// The identity shows the change on the click, so the privacy switch moves at
// once, and goes back if the server refuses.
export function useUpdateIdentity() {
  const queryClient = useQueryClient()
  const patch = optimistic(
    queryClient,
    (data: { name?: string; privacy?: 'public' | 'private' }) => [
      {
        filters: { queryKey: ['account', 'data'], exact: true },
        update: (old: AccountData) => ({
          ...old,
          identity: { ...old.identity, ...data },
        }),
      },
    ]
  )
  return useMutation({
    mutationFn: (data: { name?: string; privacy?: 'public' | 'private' }) =>
      requestHelpers.post<{ ok: boolean }>(
        endpoints.user.accountIdentityUpdate,
        data,
        NO_GLOBAL_ERROR_TOAST_CONFIG
      ),
    onMutate: patch.onMutate,
    onError: (_error, _data, context) => patch.rollback(context),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['account', 'data'] })
    },
  })
}

export function sessionsQuery() {
  return queryOptions({
    queryKey: ['account', 'sessions'],
    queryFn: () =>
      requestHelpers.get<SessionsResponse>(endpoints.user.accountSessions),
    staleTime: fresh.page,
  })
}

export function useSessions() {
  return useQuery(sessionsQuery())
}

export function useRevokeToken() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (hash: string) =>
      requestHelpers.post<{ ok: boolean }>(
        endpoints.user.accountTokenRevoke,
        { hash },
        NO_GLOBAL_ERROR_TOAST_CONFIG
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['account', 'sessions'] })
    },
  })
}

export function useRevokeSession() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) =>
      requestHelpers.post<{ ok: boolean }>(
        endpoints.user.accountSessionRevoke,
        {
          id,
        },
        NO_GLOBAL_ERROR_TOAST_CONFIG
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['account'] })
    },
  })
}

// ============================================================================
// Login methods
// ============================================================================

export function methodsQuery() {
  return queryOptions({
    queryKey: ['account', 'methods'],
    queryFn: () =>
      requestHelpers.get<MethodsResponse>(endpoints.user.accountMethods),
    staleTime: fresh.page,
  })
}

export function useMethods() {
  return useQuery(methodsQuery())
}

export function useSetMethod() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      method,
      state,
      token,
    }: {
      method: string
      state: string
      token: string
    }) =>
      requestHelpers.post<{ ok: boolean }>(
        endpoints.user.accountMethodsSet,
        { method, state, token },
        NO_GLOBAL_ERROR_TOAST_CONFIG
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['account', 'methods'] })
    },
  })
}

// ============================================================================
// Passkeys
// ============================================================================

export function passkeysQuery() {
  return queryOptions({
    queryKey: ['account', 'passkeys'],
    queryFn: () =>
      requestHelpers.get<PasskeysResponse>(endpoints.user.accountPasskeys),
    staleTime: fresh.page,
  })
}

export function usePasskeys() {
  return useQuery(passkeysQuery())
}

export function usePasskeyRegisterBegin() {
  return useMutation({
    mutationFn: () =>
      requestHelpers.post<PasskeyRegisterBeginResponse>(
        endpoints.user.accountPasskeyRegisterBegin,
        {},
        NO_GLOBAL_ERROR_TOAST_CONFIG
      ),
  })
}

export function usePasskeyRegisterFinish() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (data: {
      ceremony: string
      credential: unknown
      name?: string
      token: string
    }) =>
      requestHelpers.post<PasskeyRegisterFinishResponse>(
        endpoints.user.accountPasskeyRegisterFinish,
        data,
        NO_GLOBAL_ERROR_TOAST_CONFIG
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['account', 'passkeys'] })
      // Adding or removing a credential changes which factors are available,
      // which is what the login-methods grid renders.
      queryClient.invalidateQueries({ queryKey: ['account', 'methods'] })
    },
  })
}

export function usePasskeyRename() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (data: { id: string; name: string }) =>
      requestHelpers.post<{ ok: boolean }>(
        endpoints.user.accountPasskeyRename,
        data,
        NO_GLOBAL_ERROR_TOAST_CONFIG
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['account', 'passkeys'] })
    },
  })
}

export function usePasskeyDelete() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (data: { id: string; token: string }) =>
      requestHelpers.post<{ ok: boolean }>(
        endpoints.user.accountPasskeyDelete,
        data,
        NO_GLOBAL_ERROR_TOAST_CONFIG
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['account', 'passkeys'] })
      // Adding or removing a credential changes which factors are available,
      // which is what the login-methods grid renders.
      queryClient.invalidateQueries({ queryKey: ['account', 'methods'] })
    },
  })
}

// ============================================================================
// TOTP
// ============================================================================

export function totpQuery() {
  return queryOptions({
    queryKey: ['account', 'totp'],
    queryFn: () =>
      requestHelpers.get<TotpStatusResponse>(endpoints.user.accountTotp),
    staleTime: fresh.page,
  })
}

export function useTotpStatus() {
  return useQuery(totpQuery())
}

// Answers the new TOTP secret, so it runs as a secret mutation.
export function useTotpSetup() {
  return useSecretMutation((token: string) =>
    requestHelpers.post<TotpSetupResponse>(
      endpoints.user.accountTotpSetup,
      { token },
      NO_GLOBAL_ERROR_TOAST_CONFIG
    )
  )
}

export function useTotpVerify() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (code: string) =>
      requestHelpers.post<TotpVerifyResponse>(
        endpoints.user.accountTotpVerify,
        { code },
        NO_GLOBAL_ERROR_TOAST_CONFIG
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['account', 'totp'] })
      // Adding or removing a credential changes which factors are available,
      // which is what the login-methods grid renders.
      queryClient.invalidateQueries({ queryKey: ['account', 'methods'] })
      // An enrolment can make recovery codes too.
      queryClient.invalidateQueries({ queryKey: ['account', 'recovery'] })
    },
  })
}

export function useTotpDisable() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (token: string) =>
      requestHelpers.post<{ ok: boolean }>(
        endpoints.user.accountTotpDisable,
        { token },
        NO_GLOBAL_ERROR_TOAST_CONFIG
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['account', 'totp'] })
      // Adding or removing a credential changes which factors are available,
      // which is what the login-methods grid renders.
      queryClient.invalidateQueries({ queryKey: ['account', 'methods'] })
    },
  })
}

// ============================================================================
// Recovery codes
// ============================================================================

export function recoveryQuery() {
  return queryOptions({
    queryKey: ['account', 'recovery'],
    queryFn: () =>
      requestHelpers.get<RecoveryStatusResponse>(
        endpoints.user.accountRecovery
      ),
    staleTime: fresh.page,
  })
}

export function useRecoveryStatus() {
  return useQuery(recoveryQuery())
}

// Answers the new recovery codes, so it runs as a secret mutation.
export function useRecoveryGenerate() {
  const queryClient = useQueryClient()
  return useSecretMutation(
    (token: string) =>
      requestHelpers.post<RecoveryGenerateResponse>(
        endpoints.user.accountRecoveryGenerate,
        { token },
        NO_GLOBAL_ERROR_TOAST_CONFIG
      ),
    () => {
      queryClient.invalidateQueries({ queryKey: ['account', 'recovery'] })
      // Adding or removing a credential changes which factors are available,
      // which is what the login-methods grid renders.
      queryClient.invalidateQueries({ queryKey: ['account', 'methods'] })
    }
  )
}

// ============================================================================
// OAuth (third-party sign-in linking)
// ============================================================================

export function oauthQuery() {
  return queryOptions({
    queryKey: ['account', 'oauth'],
    queryFn: () =>
      requestHelpers.get<OAuthIdentitiesResponse>(endpoints.user.accountOauth),
    staleTime: fresh.page,
  })
}

export function useOauthIdentities() {
  return useQuery(oauthQuery())
}

export function authMethodsQuery() {
  return queryOptions({
    queryKey: ['auth', 'methods'],
    queryFn: () =>
      requestHelpers.get<AuthMethodsResponse>(endpoints.user.authMethods),
    staleTime: fresh.page,
  })
}

export function useAuthMethods() {
  return useQuery(authMethodsQuery())
}

// Starts linking a provider's sign-in through this app's own action: the
// shell's sandboxed frame reaches core's begin route as a cross-site request,
// which that route refuses.
export function useOauthLink() {
  return useMutation({
    mutationFn: ({
      provider,
      token,
    }: {
      provider: OAuthProvider
      // Step-up proof: linking adds a way to sign in.
      token: string
    }) =>
      requestHelpers.post<OAuthBeginResponse>(
        endpoints.user.accountOauthLink,
        { provider, token, target: window.location.pathname },
        NO_GLOBAL_ERROR_TOAST_CONFIG
      ),
  })
}

export function useOauthUnlink() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (data: { provider: OAuthProvider; token: string }) =>
      requestHelpers.post<{ ok: boolean }>(
        endpoints.user.accountOauthUnlink,
        data,
        NO_GLOBAL_ERROR_TOAST_CONFIG
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['account', 'oauth'] })
      // Adding or removing a credential changes which factors are available,
      // which is what the login-methods grid renders.
      queryClient.invalidateQueries({ queryKey: ['account', 'methods'] })
    },
  })
}

// ============================================================================
// Data export
// ============================================================================

// How the user's export stands. A bundle the server built and nobody has
// downloaded yet is "ready" with its file; a failure carries its reason.
export interface ExportStatus {
  state: 'building' | 'ready' | 'failed' | 'none'
  file: string
  error?: string
}

// How often the page asks again while a bundle is being built.
export const EXPORT_POLL_MILLISECONDS = 3000

export function exportStatusQuery() {
  return queryOptions({
    queryKey: ['account', 'export'],
    queryFn: () =>
      requestHelpers.get<ExportStatus>(endpoints.user.accountExportStatus),
    refetchInterval: (query) =>
      query.state.data?.state === 'building' ? EXPORT_POLL_MILLISECONDS : false,
  })
}

export function useExportStatus() {
  return useQuery(exportStatusQuery())
}

// Build the export bundle. Gated by step-up re-authentication: the caller
// runs the StepUpDialog to earn a proof token (passed here) and supplies
// the passphrase that encrypts the keys, so it runs as a secret mutation.
// The server answers ready with the bundle's file when it was built within a
// few seconds, else building.
export function useExportData() {
  return useSecretMutation(
    ({ passphrase, token }: { passphrase: string; token: string }) =>
      requestHelpers.post<ExportStatus>(
        endpoints.user.accountExport,
        { passphrase, token },
        NO_GLOBAL_ERROR_TOAST_CONFIG
      )
  )
}

// useCloseAccount marks the user's own account for deletion after the grace
// period. Step-up gated: the token comes from the re-auth ceremony. Returns
// the purge timestamp (unix seconds) so the UI can show the deletion date.
export function useCloseAccount() {
  return useMutation({
    mutationFn: ({ token }: { token: string }) =>
      requestHelpers.post<{ purge: number }>(
        endpoints.user.accountClose,
        { token },
        NO_GLOBAL_ERROR_TOAST_CONFIG
      ),
  })
}
