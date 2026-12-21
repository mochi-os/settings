// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useLingui } from '@lingui/react/macro'
import { DocumentPage, documentQuery } from '@mochi/web'

// Drawn without the settings layout, so it carries its own way back.
function RulesPage() {
  const navigate = useNavigate()
  const { t } = useLingui()
  return (
    <DocumentPage
      name='rules'
      back={{ label: t`Settings`, onFallback: () => void navigate({ to: '/' }) }}
    />
  )
}

// Outside the signed-in layout: the server's documents are read signed out
// too, as the page's action and its data's are public.
export const Route = createFileRoute('/document/rules')({
  // The page's data, asked for beside the route's code rather than once the
  // page has mounted. Not awaited: the page's hooks join it.
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(documentQuery('rules'))
  },
  component: RulesPage,
})
