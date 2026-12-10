// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { useState, type ReactNode } from 'react'
import { i18n } from '@lingui/core'
import { msg, plural } from '@lingui/core/macro'
import { Trans, useLingui } from '@lingui/react/macro'
import {
  Button,
  ConfirmDialog,
  CopyButton,
  DataChip,
  FieldRow,
  GeneralError,
  ListSkeleton,
  PageHeader,
  Main,
  Section,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  toast,
  getErrorMessage,
  naturalCompare,
  useFormat,
  usePageTitle,
  formatSystemTimestamp,
} from '@mochi/web'
import { Activity, Download, KeyRound, Loader2 } from 'lucide-react'
import { networkLabel } from '@/lib/networks'
import { peerDisplayName, hyphenateFingerprint } from '@/lib/peer'
import { useStepUp } from '@/lib/use-step-up'
import {
  useSystemKeyReplace,
  useSystemNetworks,
} from '@/hooks/use-system-networks'
import { useSystemPeers, type PeerEntry } from '@/hooks/use-system-peers'
import { useSystemSettingsData } from '@/hooks/use-system-settings'
import {
  useInstallSystemUpdate,
  useSystemUpdate,
  type SystemUpdateInfo,
} from '@/hooks/use-system-update'
import { PeerIdentity } from '@/components/peer-identity'

export function SystemStatus() {
  const { t } = useLingui()
  usePageTitle(t`Status`)
  const { data, isLoading, error, refetch } = useSystemSettingsData()
  const { data: update } = useSystemUpdate()

  const settings = data?.settings ?? []
  const serverVersion =
    settings.find((s) => s.name === 'server_version')?.value ?? ''
  const serverStarted =
    settings.find((s) => s.name === 'server_started')?.value ?? ''
  const peerId = data?.server?.id ?? ''
  const serverFingerprint = data?.server?.fingerprint ?? ''

  const showUpdate = update && (update.available || update.pending)

  return (
    <>
      <PageHeader
        title={t`Status`}
        icon={<Activity className='size-4 md:size-5' />}
      />

      <Main className='space-y-8'>
        <Section title={t`Server`}>
          {error ? (
            <GeneralError error={error} minimal mode='inline' reset={refetch} />
          ) : isLoading ? (
            <ListSkeleton variant='simple' height='h-9' count={4} />
          ) : (
            <div className='divide-y-0'>
              <FieldRow label={t`Version`}>
                <span className='text-sm'>{serverVersion}</span>
              </FieldRow>
              <FieldRow label={t`Started`}>
                <span className='text-sm tabular-nums'>
                  {formatSystemTimestamp(
                    parseInt(serverStarted, 10),
                    serverStarted
                  )}
                </span>
              </FieldRow>
              {serverFingerprint && (
                <FieldRow label={t`Fingerprint`}>
                  <DataChip
                    value={hyphenateFingerprint(serverFingerprint)}
                    truncate='middle'
                  />
                </FieldRow>
              )}
              {peerId && (
                <FieldRow label={t`Peer ID`}>
                  <DataChip value={peerId} truncate='none' />
                </FieldRow>
              )}
              {showUpdate && (
                <FieldRow label={t`Update`}>
                  <div className='flex flex-col gap-2 py-1'>
                    <UpdateAction info={update} />
                  </div>
                </FieldRow>
              )}
            </div>
          )}
        </Section>
        <NetworkStatus />
        <OtherNetworks />
        <BlueskyRelays />
        <XmppRooms />
        <MatrixKeys />
      </Main>
    </>
  )
}

// Why a network is unavailable, in the owner's words. The engines add their
// own reasons as they are built.
function useUnavailableReason() {
  const { t } = useLingui()
  return (reason: string): string => {
    switch (reason) {
      case 'domain':
        return t`No domain is configured`
      case 'port':
        return t`A port it listens on is in use by another program`
    }
    return reason
  }
}

// Each other network's state: working, unavailable with the reason, or
// disabled by the owner's setting. Shown only where the server offers them.
function OtherNetworks() {
  const { t } = useLingui()
  const { formatNumber } = useFormat()
  const unavailable = useUnavailableReason()
  const { data, isLoading, error, refetch } = useSystemNetworks()

  if (error) {
    return (
      <Section title={t`Other networks`}>
        <GeneralError error={error} minimal mode='inline' reset={refetch} />
      </Section>
    )
  }
  if (isLoading || !data) {
    return (
      <Section title={t`Other networks`}>
        <ListSkeleton variant='simple' height='h-9' count={4} />
      </Section>
    )
  }
  if (!data.development) return null

  const names = Object.keys(data.networks).sort(
    (a, b) => NETWORK_ORDER.indexOf(a) - NETWORK_ORDER.indexOf(b)
  )
  return (
    <Section title={t`Other networks`}>
      <div className='divide-y-0'>
        {names.map((name) => {
          const network = data.networks[name]
          const certificates = network.certificates
          const budget = network.budget
          return (
            <FieldRow key={name} label={networkLabel(name)}>
              <StatusValue>
                {network.state === 'working' ? (
                  <Trans>Working</Trans>
                ) : network.state === 'disabled' ? (
                  <Trans>Disabled</Trans>
                ) : (
                  t`Unavailable · ${unavailable(network.reason)}`
                )}
                {certificates && network.state !== 'disabled' && (
                  <>
                    {' · '}
                    {t`Certificates this week ${formatNumber(certificates.issued)} / ${formatNumber(certificates.limit)}`}
                  </>
                )}
                {budget && network.state !== 'disabled' && (
                  <>
                    {' · '}
                    {t`Relay budget ${formatNumber(budget.hour.used)} / ${formatNumber(budget.hour.limit)} this hour, ${formatNumber(budget.day.used)} / ${formatNumber(budget.day.limit)} today`}
                  </>
                )}
              </StatusValue>
            </FieldRow>
          )
        })}
      </div>
    </Section>
  )
}

const NETWORK_ORDER = ['fediverse', 'bluesky', 'matrix', 'xmpp']

// The standing with the Bluesky relay of each host with Bluesky accounts:
// whether the relay follows it, and how many accounts it admits. An older
// server sends one host's alone, as relay.
function BlueskyRelays() {
  const { t } = useLingui()
  const { formatNumber } = useFormat()
  const { data } = useSystemNetworks()
  const bluesky = data?.development ? data.networks.bluesky : undefined
  if (!bluesky || bluesky.state === 'disabled') return null
  const relays = bluesky.relays ?? (bluesky.relay ? [bluesky.relay] : [])
  if (relays.length === 0) return null
  const sorted = [...relays].sort((a, b) => naturalCompare(a.host, b.host))
  return (
    <Section title={t`Bluesky relay`}>
      <div className='divide-y-0'>
        {sorted.map((relay) => (
          <FieldRow key={relay.host} label={relay.host}>
            <StatusValue>
              {relayStanding(relay)}
              {relay.limit
                ? ', ' +
                  t`${formatNumber(relay.accounts ?? 0)} / ${formatNumber(relay.limit)} accounts`
                : ''}
            </StatusValue>
          </FieldRow>
        ))}
      </div>
    </Section>
  )
}

// Each XMPP domain's room service: working, or unavailable where its name
// does not lead to this server, which other servers then cannot reach.
function XmppRooms() {
  const { t } = useLingui()
  const { data } = useSystemNetworks()
  const rooms = data?.development ? (data.networks.xmpp?.rooms ?? []) : []
  if (rooms.length === 0) return null
  const sorted = [...rooms].sort((a, b) => naturalCompare(a.host, b.host))
  return (
    <Section title={t`XMPP rooms`}>
      <div className='divide-y-0'>
        {sorted.map((entry) => (
          <FieldRow key={entry.host} label={entry.host}>
            <StatusValue>
              {entry.state === 'working' ? (
                <Trans>Working</Trans>
              ) : (
                t`Unavailable · Its name does not lead to this server`
              )}
            </StatusValue>
          </FieldRow>
        ))}
      </div>
    </Section>
  )
}

// Each Matrix domain's signing key, which the owner can replace.
function MatrixKeys() {
  const { t } = useLingui()
  const { data } = useSystemNetworks()
  const replace = useSystemKeyReplace()
  const stepUp = useStepUp()
  const [replacing, setReplacing] = useState<string | null>(null)
  const keys = data?.development ? (data.networks.matrix?.keys ?? []) : []
  if (keys.length === 0) return null

  const sorted = [...keys].sort((a, b) => naturalCompare(a.domain, b.domain))
  const confirm = (domain: string) =>
    stepUp.request(async (token) => {
      try {
        await replace.mutateAsync({ domain, token })
        toast.success(t`Server key replaced`)
      } catch (e) {
        toast.error(getErrorMessage(e, t`Failed to replace the server key`))
      }
    })
  return (
    <Section title={t`Matrix server keys`}>
      <div className='divide-y-0'>
        {sorted.map((entry) => (
          <FieldRow key={entry.domain} label={entry.domain}>
            <div className='flex items-center gap-2'>
              <span className='font-mono text-sm'>{entry.key}</span>
              <Button
                variant='outline'
                size='sm'
                onClick={() => setReplacing(entry.domain)}
                loading={
                  replace.isPending &&
                  replace.variables?.domain === entry.domain
                }
              >
                <Trans>Replace</Trans>
              </Button>
            </div>
          </FieldRow>
        ))}
      </div>
      {stepUp.dialog}
      {replacing && (
        <ConfirmDialog
          open
          onOpenChange={(open) => {
            if (!open) setReplacing(null)
          }}
          title={t`Replace the Matrix server key for ${replacing}?`}
          desc={t`Other servers fetch the new key. What the old one signed stays valid.`}
          confirmText={t`Replace`}
          icon={<KeyRound className='size-4' />}
          destructive
          handleConfirm={() => {
            const domain = replacing
            setReplacing(null)
            confirm(domain)
          }}
        />
      )}
    </Section>
  )
}

// The relay's standing towards this server, in the owner's words: the states
// the relay reports for a host it knows, the answer that it does not, and
// no answer at all.
function relayStanding(relay: { status: string }): string {
  switch (relay.status) {
    case 'active':
      return i18n._(msg`Relay following this server`)
    case 'idle':
      return i18n._(msg`Relay idle towards this server`)
    case 'offline':
      return i18n._(msg`Relay sees this server offline`)
    case 'throttled':
      return i18n._(msg`Relay throttling this server`)
    case 'banned':
      return i18n._(msg`Relay has banned this server`)
    case 'HostNotFound':
      return i18n._(msg`Relay does not know this server`)
    default:
      return i18n._(msg`Relay standing unknown`)
  }
}

function StatusValue({ children }: { children: ReactNode }) {
  return <span className='text-sm tabular-nums'>{children}</span>
}

function NetworkStatus() {
  const { t } = useLingui()
  const { formatNumber } = useFormat()
  const { data, isLoading, error, refetch } = useSystemPeers()

  // Returning null here made a failure indistinguishable from a server with
  // nothing to report: the whole network section, peer table included, simply
  // was not on the page, with no message and nothing to retry.
  if (error) {
    return (
      <Section title={t`Network`}>
        <GeneralError error={error} minimal mode='inline' reset={refetch} />
      </Section>
    )
  }
  if (isLoading || !data) {
    return (
      <Section title={t`Network`}>
        <ListSkeleton variant='simple' height='h-9' count={4} />
      </Section>
    )
  }

  const network = data.network
  const counts = data.counts
  // Total order: name, fingerprint, then peer id compared byte-exactly. The
  // list refetches every 5s, so a partial comparator makes same-name peers swap
  // places; naturalCompare is case-insensitive and would leave base58 ids tied.
  const peers = [...data.peers].sort(
    (a: PeerEntry, b: PeerEntry) =>
      naturalCompare(peerDisplayName(a), peerDisplayName(b)) ||
      naturalCompare(a.fingerprint ?? '', b.fingerprint ?? '') ||
      (a.peer < b.peer ? -1 : a.peer > b.peer ? 1 : 0)
  )
  const connected = peers.filter((p) => p.connected).length
  const queued = peers.reduce((sum, p) => sum + p.queued, 0)
  const known = formatNumber(peers.length)
  const linked = formatNumber(connected)
  const mesh = formatNumber(network.mesh)

  // Each count carries its own plural: a language agrees each word with the
  // number beside it.
  const holepunch = network.holepunch
  const succeeded = formatNumber(holepunch?.success ?? 0)
  const failed = formatNumber(holepunch?.failure ?? 0)
  const holepunchLabel = t`${plural(holepunch?.success ?? 0, {
    one: `${succeeded} succeeded`,
    other: `${succeeded} succeeded`,
  })} · ${plural(holepunch?.failure ?? 0, {
    one: `${failed} failed`,
    other: `${failed} failed`,
  })}`
  const relaying = network.relaying
  const held = formatNumber(relaying?.reservations.held ?? 0)
  const maximum = formatNumber(relaying?.reservations.maximum ?? 0)
  const circuits = formatNumber(relaying?.circuits ?? 0)
  const refused = formatNumber(relaying?.rejected ?? 0)
  const relayingLabel = t`${plural(relaying?.reservations.maximum ?? 0, {
    one: `${held} / ${maximum} reservation`,
    other: `${held} / ${maximum} reservations`,
  })} · ${plural(relaying?.circuits ?? 0, {
    one: `${circuits} circuit`,
    other: `${circuits} circuits`,
  })} · ${plural(relaying?.rejected ?? 0, {
    one: `${refused} refused`,
    other: `${refused} refused`,
  })}`
  const reachability =
    {
      public: t`Public`,
      private: t`Private`,
      unknown: t`Unknown`,
    }[network.reachability] ?? t`Unknown`

  return (
    <>
      <Section title={t`Network`}>
        <div className='divide-y-0'>
          <FieldRow label={t`Users`}>
            <StatusValue>{formatNumber(counts.users)}</StatusValue>
          </FieldRow>
          <FieldRow label={t`Entities`}>
            <StatusValue>{formatNumber(counts.entities)}</StatusValue>
          </FieldRow>
          <FieldRow label={t`Reachability`}>
            <StatusValue>
              {network.relay ? t`${reachability} · via relay` : reachability}
            </StatusValue>
          </FieldRow>
          {network.last > 0 && (
            <FieldRow label={t`Last broadcast`}>
              <StatusValue>
                {formatSystemTimestamp(network.last, String(network.last))}
              </StatusValue>
            </FieldRow>
          )}
          {network.holepunch &&
            network.holepunch.success + network.holepunch.failure > 0 && (
              <FieldRow label={t`Hole punch`}>
                <StatusValue>{holepunchLabel}</StatusValue>
              </FieldRow>
            )}
          {network.relaying?.active && (
            <FieldRow label={t`Relay service`}>
              <StatusValue>{relayingLabel}</StatusValue>
            </FieldRow>
          )}
          <FieldRow label={t`Messages awaiting routing`}>
            <StatusValue>{formatNumber(network.unresolved)}</StatusValue>
          </FieldRow>
          <FieldRow label={t`Queued messages`}>
            <StatusValue>{formatNumber(queued)}</StatusValue>
          </FieldRow>
          <FieldRow label={t`Queued broadcast messages`}>
            <StatusValue>{formatNumber(network.queued)}</StatusValue>
          </FieldRow>
        </div>
      </Section>
      {peers.length > 0 && (
        <Section
          title={t`Peers`}
          contentClassName='px-0 py-0'
          action={
            <span className='text-muted-foreground text-end text-sm'>
              {t`Known ${known} · Connected ${linked} · Broadcast mesh ${mesh}`}
            </span>
          }
        >
          <Table bordered={false} stickyFirstColumn>
            <TableHeader>
              <TableRow>
                <TableHead className='w-48 max-w-48'>
                  <Trans>Peer</Trans>
                </TableHead>
                <TableHead>
                  <Trans>Status</Trans>
                </TableHead>
                <TableHead>
                  <Trans>Address</Trans>
                </TableHead>
                <TableHead>
                  <Trans>Last seen</Trans>
                </TableHead>
                <TableHead className='text-end'>
                  <Trans>Queued messages</Trans>
                </TableHead>
                <TableHead>
                  <Trans>Oldest queued message</Trans>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {peers.map((p) => (
                <TableRow key={p.peer}>
                  {/* The table sits in a card, so the sticky cell takes the
                      card's fill rather than the page background the shared
                      table defaults to. */}
                  <TableCell className='bg-surface-1 w-48 max-w-48 align-top whitespace-normal'>
                    <PeerIdentity
                      peer={p.peer}
                      name={p.name}
                      fingerprint={p.fingerprint}
                    />
                  </TableCell>
                  <TableCell className='text-muted-foreground align-top'>
                    {p.connected ? (
                      <Trans>Connected</Trans>
                    ) : p.unreachable ? (
                      <Trans>Unreachable</Trans>
                    ) : (
                      <Trans>Disconnected</Trans>
                    )}
                  </TableCell>
                  <TableCell className='align-top font-mono text-xs break-all whitespace-normal'>
                    {p.address}
                  </TableCell>
                  <TableCell className='text-muted-foreground align-top tabular-nums'>
                    {p.seen > 0
                      ? formatSystemTimestamp(p.seen, String(p.seen))
                      : ''}
                  </TableCell>
                  <TableCell className='text-end align-top tabular-nums'>
                    {formatNumber(p.queued)}
                  </TableCell>
                  <TableCell className='text-muted-foreground align-top tabular-nums'>
                    {p.queued > 0
                      ? formatSystemTimestamp(p.oldest, String(p.oldest))
                      : '-'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Section>
      )}
    </>
  )
}

function UpdateAction({ info }: { info: SystemUpdateInfo }) {
  if (info.pending) {
    return (
      <div className='flex items-center gap-2 text-sm'>
        <Loader2 className='size-4 animate-spin' />
        <Trans>Installing {info.pending}…</Trans>
      </div>
    )
  }

  return (
    <>
      <p className='font-medium'>
        <Trans>Mochi {info.latest} is available</Trans>
      </p>
      <UpdateButton platform={info.platform} latest={info.latest} />
    </>
  )
}

function UpdateButton({
  platform,
  latest,
}: {
  platform: string
  latest: string
}) {
  switch (platform) {
    case 'linux-deb':
      return (
        <CommandHint command='sudo apt update && sudo apt install mochi-server' />
      )
    case 'linux-rpm':
      return <CommandHint command='sudo dnf upgrade mochi-server' />
    case 'docker':
      return (
        <CommandHint command='docker compose pull && docker compose up -d' />
      )
    case 'windows':
      return <InstallButton latest={latest} />
    case 'macos-arm64':
      return (
        <DownloadLink href='https://packages.mochi-os.org/macos/mochi-server-arm64.pkg'>
          <Trans>Download installer</Trans>
        </DownloadLink>
      )
    case 'macos-amd64':
      return (
        <DownloadLink href='https://packages.mochi-os.org/macos/mochi-server-amd64.pkg'>
          <Trans>Download installer</Trans>
        </DownloadLink>
      )
    default:
      return (
        <DownloadLink href='https://packages.mochi-os.org/'>
          <Trans>Download from packages.mochi-os.org</Trans>
        </DownloadLink>
      )
  }
}

function InstallButton({ latest }: { latest: string }) {
  const { t } = useLingui()
  const install = useInstallSystemUpdate()
  const stepUp = useStepUp()
  const onClick = () =>
    stepUp.request(async (token) => {
      try {
        await install.mutateAsync(token)
      } catch (e) {
        toast.error(getErrorMessage(e, t`Failed to install update`))
      }
    })
  return (
    <>
      {stepUp.dialog}
      <Button
        variant='default'
        size='sm'
        onClick={onClick}
        loading={install.isPending}
        icon={<Download />}
        title={t`Download Mochi ${latest} and restart the server`}
      >
        <Trans>Install update</Trans>
      </Button>
    </>
  )
}

function CommandHint({ command }: { command: string }) {
  return (
    <div className='flex items-center gap-2'>
      <code className='bg-muted flex-1 rounded px-2 py-1 text-xs break-all'>
        {command}
      </code>
      <CopyButton value={command} />
    </div>
  )
}

function DownloadLink({
  href,
  children,
}: {
  href: string
  children: React.ReactNode
}) {
  return (
    <Button asChild variant='outline' size='sm'>
      <a href={href} target='_blank' rel='noreferrer'>
        <Download />
        {children}
      </a>
    </Button>
  )
}
