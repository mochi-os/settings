// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import type { Session, UsersData } from '@/types/users'
import { requestHelpers } from '@mochi/web'
import endpoints from '@/api/endpoints'

// unlock: whether the server's core can lift a user's sign-in lock, which a
// core before it cannot.
export type SystemUsersResponse = UsersData & { unlock?: boolean }

interface SystemUserSessionsResponse {
  sessions: Session[]
}

const list = async (
  limit: number,
  offset: number,
  search: string,
  sort: string,
  order: string
): Promise<SystemUsersResponse> => {
  const response = await requestHelpers.post<SystemUsersResponse>(
    endpoints.system.usersList,
    { limit, offset, search, sort, order }
  )
  return response
}

const getSessions = async (
  uid: string
): Promise<SystemUserSessionsResponse> => {
  const response = await requestHelpers.post<SystemUserSessionsResponse>(
    endpoints.system.usersSessions,
    { uid }
  )
  return response
}

export const systemUsersApi = {
  list,
  getSessions,
}
