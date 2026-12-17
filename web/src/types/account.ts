// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.

interface Identity {
  entity: string
  fingerprint: string
  username: string
  name: string
  privacy: 'public' | 'private'
}

export interface Session {
  id: string
  address: string
  agent: string
  created: number
  accessed: number
  expires: number
  // Set by the server, which is the only side that can tell: the session
  // cookie is HttpOnly, so the browser cannot hash its own code to compare.
  current?: boolean
}

export interface AccountData {
  identity: Identity
  role: string
}

// A sign-in by another network's app, or a password minted for one: listed
// and revoked beside the sessions.
export interface OtherToken {
  hash: string
  name: string
  created: number
  used: number
  expires: number
  kind: 'signin' | 'password'
  client: { id: string; name: string; website: string }
  account: string
  address: string
  network: string
  device: string
}

// A token an app minted for the user (git credentials, a DAV device
// password, a feed's token), which acts as the user until it expires or is
// revoked, whatever becomes of the sessions.
export interface AppToken {
  hash: string
  name: string
  created: number
  used: number
  expires: number
  app: { id: string; name: string }
}

export interface SessionsResponse {
  sessions: Session[]
  signins: OtherToken[]
  passwords: OtherToken[]
  // Absent where the server's core cannot list every app's tokens.
  tokens?: AppToken[]
}

// Login methods — per-method tri-state, plus the operator policy and
// credential availability so the settings UI can grey out invalid options.
export type MethodState = 'disabled' | 'allowed' | 'required'

export interface MethodInfo {
  state: MethodState
  system: MethodState
  available: boolean
}

export interface MethodsResponse {
  methods: Record<string, MethodInfo>
}

// Passkeys
export interface Passkey {
  id: string
  name: string
  transports: string
  created: number
  last_used: number
}

export interface PasskeysResponse {
  passkeys: Passkey[]
}

export interface PasskeyRegisterBeginResponse {
  options: unknown
  ceremony: string
}

export interface PasskeyRegisterFinishResponse {
  status: string
  name: string
}

// TOTP
export interface TotpStatusResponse {
  enabled: boolean
}

export interface TotpSetupResponse {
  secret: string
  url: string
  issuer: string
  domain: string
}

export interface TotpVerifyResponse {
  ok: boolean
  // Recovery codes the enrolment made, where nothing else would open the
  // account once wrong codes lock it. Shown this once.
  codes?: string[]
}

// Recovery codes
export interface RecoveryStatusResponse {
  count: number
}

export interface RecoveryGenerateResponse {
  codes: string[]
}

// OAuth
export type OAuthProvider = 'facebook' | 'github' | 'google' | 'microsoft' | 'x'

export interface OAuthIdentity {
  provider: OAuthProvider
  email: string
  name: string
  created: number
  used: number
  // For a network's sign-in, the address of the linked account it signs in
  // with; absent from an older server.
  account?: string
}

export interface OAuthIdentitiesResponse {
  identities: OAuthIdentity[]
}

interface OAuthProvidersEnabled {
  facebook: boolean
  github: boolean
  google: boolean
  microsoft: boolean
  x: boolean
}

export interface AuthMethodsResponse {
  email: boolean
  passkey: boolean
  recovery: boolean
  signup: boolean
  oauth?: OAuthProvidersEnabled
}

export interface OAuthBeginResponse {
  url: string
}
