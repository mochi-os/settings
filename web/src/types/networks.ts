// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import type { Account, ProviderField } from '@mochi/web'

// A hosted or linked account on another network, as mochi.account.list answers
// it: the connected-account fields and what the network adds.
export interface NetworkAccount extends Account {
  hosted?: boolean
  // "group" for a forum's community account (phase 20).
  kind?: string
  server?: string
  domain?: string
  url?: string
  name?: string
  avatar?: string
  connected?: boolean
  // Why a linked account is not working: a reason the page words, the status
  // its server answered with, and when it tries again, in seconds. A server
  // too old to answer it gives only error, the text itself.
  failure?: NetworkFailure
  error?: string
  // Shown on the user's profile page, with a rel="me" link.
  profile?: boolean
  // A hosted account fed by sources rather than the person, shown as such on
  // its network.
  automated?: boolean
  // A hosted fediverse account's aliases - the person's other identities,
  // which may move to it - and where it has moved to.
  aliases?: string[]
  moved?: string
  // A hosted Bluesky account's identifier, whether the user has kept a
  // recovery key for it, and the labellers it reads beside the server's.
  did?: string
  recovery?: boolean
  labelers?: string[]
  // A hosted fediverse or Bluesky account's home feed, where posts made from
  // other apps signed in to it land.
  home?: string
  // A restored Bluesky or fediverse account not yet moved here: the handle
  // it would take and the domain it moves onto, or none where the user
  // chooses one. It moves when the user names its handle.
  restoring?: {
    name: string
    domain?: string
  }
}

export interface NetworkFailure {
  reason: string
  status?: number
  retry?: number
}

// One of the user's feeds, as a home feed is chosen from them.
export interface NetworkFeed {
  id: string
  name: string
  privacy: string
}

// A handle, or a name under one, with the address it has on each network.
export interface Handle {
  domain: string
  name: string
  parent: string
  kind: string
  created: number
  addresses: Record<string, string>
}

export interface Handles {
  handles: Handle[]
  limit: number
  counted: number
  unlimited: boolean
}

// How an existing account on a network is linked: by a form of these fields,
// or by the remote server's consent after they name the server or the handle.
export interface NetworkProvider {
  type: string
  capabilities: string[]
  link: { flow: 'form' | 'oauth'; fields: ProviderField[] }
}

export interface NetworksData {
  offered: boolean
  networks: string[]
  domains: string[]
  handles: Handles
  accounts: NetworkAccount[]
  providers: NetworkProvider[]
  name: string
  // What the user has blocked on other networks - domains and people by
  // their id there - and the people muted.
  blocks?: Block[]
  mutes?: Mute[]
  feeds?: NetworkFeed[]
}

// A person blocked or muted carries the name and address their network gives,
// for the page to show in place of their id.
export interface Block {
  domain?: string
  actor?: string
  name?: string
  address?: string
  created: number
}

export interface Mute {
  actor: string
  name?: string
  address?: string
  created: number
}

export interface Availability {
  available: boolean
  reason: string
  domain: string
  name: string
}

export interface AccountKey {
  kind: string
  algorithm: string
  public: string
  created: number
}

// A host's standing with the Bluesky relay: whether the relay follows it,
// and how many accounts it admits.
export interface RelayStanding {
  host: string
  status: string
  accounts?: number
  limit?: number
  sequence?: number
}

// The owner's view: each network's state, and every handle with its holder.
export interface NetworkState {
  state: 'working' | 'unavailable' | 'disabled'
  reason: string
  certificates?: { issued: number; limit: number }
  // How much of the relay's budget of events this server has used.
  budget?: {
    hour: { used: number; limit: number }
    day: { used: number; limit: number }
  }
  // The standing with the relay of each host with Bluesky accounts; relay
  // is the one entry where there is exactly one, and all an older server
  // sends.
  relays?: RelayStanding[]
  relay?: RelayStanding
  // Each Matrix domain's signing key, by its id.
  keys?: { domain: string; key: string }[]
  // XMPP: each domain's room service, unavailable where its name does not
  // lead to this server.
  rooms?: { host: string; state: 'working' | 'unavailable'; reason: '' | 'dns' }[]
}

export interface SystemNetworks {
  development: boolean
  networks: Record<string, NetworkState>
}

// An account on a handle, as the registry lists it: a Bluesky account has its
// identifier, and its status where the owner has taken it down.
export interface RegistryAccount {
  id: string
  network: string
  identifier: string
  did?: string
  status?: string
}

export interface RegistryHandle extends Handle {
  user: string
  username: string
  holder: string
  accounts?: RegistryAccount[]
}

export interface SystemHandles {
  handles: RegistryHandle[]
  count: number
  domains: string[]
  // Whether the core can give a handle to another user: absent from a
  // settings app that predates it, false on a core that does not.
  give?: boolean
}
