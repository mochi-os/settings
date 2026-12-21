// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useLingui, Trans } from '@lingui/react/macro'
import {
  Button,
  CopyButton,
  Label,
  Section,
  StepUpDialog,
  Textarea,
  getApiBasepath,
  getErrorMessage,
  shellNavigateTop,
  toast,
} from '@mochi/web'
import { Download, Plus, RefreshCw } from 'lucide-react'
import { stepUpClient } from '@/lib/step-up-client'
import {
  type ExportStatus,
  exportStatusQuery,
  useExportData,
  useExportStatus,
} from '@/hooks/use-account'
import WORDS from './data-words'

// ============================================================================
// Passphrase generation
// ============================================================================

// The bundle holds the passphrase-encrypted private keys and can be attacked
// offline, so entropy is what matters: ten words from this 248-word list is
// 79.5 bits (six was 47.7, within reach of a well-funded attack).
const PASSPHRASE_WORDS = 10
// The server refuses anything shorter, counted in code points (#567).
const PASSPHRASE_MINIMUM = 12

// Uniform index into WORDS. Rejection sampling, not a modulo: 2^32 is not a
// multiple of 248, so `random % 248` favours the first 128 words. The bias is
// tiny and it is still free to not have it in key-bearing material.
function pickWord(): string {
  const limit = Math.floor(0x100000000 / WORDS.length) * WORDS.length
  const draw = new Uint32Array(1)
  for (;;) {
    crypto.getRandomValues(draw)
    if (draw[0] < limit) {
      return WORDS[draw[0] % WORDS.length]
    }
  }
}

function generatePassphrase(): string {
  const words: string[] = []
  for (let i = 0; i < PASSPHRASE_WORDS; i++) {
    words.push(pickWord())
  }
  return words.join('-')
}

// ============================================================================
// Download helper
// ============================================================================

// A friendly, filesystem-safe download name in the browser's local time.
// The server's on-disk name is UTC for stability; this is what the user
// actually sees saved. Fixed YYYY-MM-DD-HHMM layout, not a localised date
// format, so it stays sortable and valid as a filename everywhere.
function localExportName(): string {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`
  return `mochi-export-${stamp}.zip`
}

// The bundle can be many gigabytes, so it is never buffered in the iframe: a
// top-window navigation (the only one carrying the session cookie) streams the
// public download action to disk. _shell=1 serves the raw response, not the
// shell.
function startDownload(filename: string): void {
  let base = getApiBasepath()
  if (!base.endsWith('-/')) {
    base = (base.endsWith('/') ? base : base + '/') + '-/'
  }
  const url =
    base +
    'user/account/export/download?file=' +
    encodeURIComponent(filename) +
    '&name=' +
    encodeURIComponent(localExportName()) +
    '&_shell=1'
  shellNavigateTop(url)
}

// ============================================================================
// Download dialog
// ============================================================================

function DownloadDialog({
  open,
  onOpenChange,
  onStatus,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  // Told how the export stands once the server has answered.
  onStatus: (status: ExportStatus) => void
}) {
  const { t } = useLingui()
  const exportData = useExportData()
  const [passphrase, setPassphrase] = useState('')

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setPassphrase('')
    }
    onOpenChange(next)
  }

  // The StepUpDialog hands back a proof token once the user has re-verified
  // their login factor(s); combine it with the passphrase to build the
  // bundle. A small one is ready at once and streams down; a larger one goes
  // on being built after the dialog closes.
  const onVerified = async (token: string) => {
    try {
      const status = await exportData.run({
        passphrase: passphrase.trim(),
        token,
      })
      handleOpenChange(false)
      // The server keeps a bundle for a day after it is built, so it stays
      // offered after its download: an interrupted one is fetched again.
      onStatus(status)
      if (status.state === 'ready') {
        startDownload(status.file)
        toast.success(t`Your data is downloading`)
      }
    } catch (err) {
      toast.error(getErrorMessage(err, t`Export failed`))
    }
  }

  return (
    <StepUpDialog
      open={open}
      onOpenChange={handleOpenChange}
      title={t`Download your data`}
      description={t`This is a complete backup you can restore on this or another Mochi server. Verify it's you to continue.`}
      client={stepUpClient}
      canVerify={[...passphrase.trim()].length >= PASSPHRASE_MINIMUM}
      submitLabel={t`Download`}
      onVerified={onVerified}
    >
      <div className='space-y-2'>
        <Label htmlFor='export-passphrase' className='text-base font-semibold'>
          <Trans>Passphrase</Trans>
        </Label>
        {/* A ten-word phrase does not fit one line, and this is the one string
            the user has to copy down before the bundle becomes unrecoverable,
            so it wraps rather than scrolling its tail out of view. Wrapping is
            all the lines are for: the restore form is one line, where a line
            break (any character drawn as one) or a tab cannot be typed, so the
            phrase sealed holds none. Enter types nothing here, and a pasted
            one, or a tab, becomes a space (one for one, so the caret stays
            where it was; the Android client's set is the same). Every other
            character stays as typed, as the restore takes it but for the
            phrase's ends, which both trim. Spelling, correction and capitals
            are off, as in the restore form: a phrase restyled here would not
            be typed the same way there, and a spelling service would be sent
            it. */}
        <div className='flex items-start gap-2'>
          <Textarea
            id='export-passphrase'
            rows={2}
            value={passphrase}
            spellCheck={false}
            autoCorrect='off'
            autoCapitalize='off'
            data-gramm='false'
            onKeyDown={(e) => {
              // Not the Enter that confirms an IME's composition.
              if (e.key === 'Enter' && !e.nativeEvent.isComposing)
                e.preventDefault()
            }}
            onChange={(e) => {
              const field = e.target
              const spaced = field.value.replace(
                /[\t\n\v\f\r\u0085\u2028\u2029]/g,
                ' '
              )
              if (spaced !== field.value) {
                const { selectionStart, selectionEnd } = field
                field.value = spaced
                field.setSelectionRange(selectionStart, selectionEnd)
              }
              setPassphrase(spaced)
            }}
            placeholder={t`Enter or generate a passphrase`}
            className='resize-none font-mono'
            autoComplete='off'
          />
          <div className='flex flex-col gap-1'>
            <Button
              variant='outline'
              size='icon'
              className='size-8'
              onClick={() => setPassphrase(generatePassphrase())}
              aria-label={t`Generate passphrase`}
            >
              <RefreshCw className='h-4 w-4' />
            </Button>
            {/* The phrase the bundle is sealed with, trimmed as the export
                trims it. */}
            <CopyButton
              value={passphrase.trim()}
              disabled={!passphrase.trim()}
              variant='outline'
            />
          </div>
        </div>
        <p className='text-muted-foreground text-xs leading-relaxed'>
          <Trans>
            Your private keys are included, encrypted with this passphrase.
            Store it safely. You'll need it to restore.
          </Trans>
        </p>
      </div>
    </StepUpDialog>
  )
}

// ============================================================================
// Data Section
// ============================================================================

export function DataSection() {
  const { t } = useLingui()
  const queryClient = useQueryClient()
  const [dialogOpen, setDialogOpen] = useState(false)
  // The status query asks again every few seconds while the bundle is built,
  // and a bundle built while the page was closed is offered when it opens.
  const { data } = useExportStatus()
  const state = data?.state
  const setStatus = (status: ExportStatus) =>
    queryClient.setQueryData(exportStatusQuery().queryKey, status)

  // Said only for a build this page saw under way: a failure held from an
  // earlier visit was already told by its notification.
  const watching = useRef(false)
  useEffect(() => {
    if (state === 'building') {
      watching.current = true
      return
    }
    if (!watching.current) return
    watching.current = false
    if (state === 'ready') {
      toast.success(t`Your data is ready to download`)
    } else if (state === 'failed') {
      toast.error(data?.error || t`Export failed`)
    }
  }, [state, data?.error, t])

  const action =
    state === 'building' ? (
      <Button variant='outline' size='sm' loading>
        <Trans>Preparing your data</Trans>
      </Button>
    ) : state === 'ready' && data?.file ? (
      // The bundle stays on the server for its day, downloaded or not; a new
      // export replaces it once built.
      <div className='flex gap-2'>
        <Button
          variant='outline'
          size='sm'
          onClick={() => startDownload(data.file)}
        >
          <Download className='me-2 h-4 w-4' />
          <Trans>Download</Trans>
        </Button>
        <Button variant='outline' size='sm' onClick={() => setDialogOpen(true)}>
          <Plus className='me-2 h-4 w-4' />
          <Trans>New export</Trans>
        </Button>
      </div>
    ) : (
      <Button variant='outline' size='sm' onClick={() => setDialogOpen(true)}>
        <Download className='me-2 h-4 w-4' />
        <Trans>Download</Trans>
      </Button>
    )

  return (
    <>
      <Section title={t`Your data`} action={action} />
      <DownloadDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        onStatus={setStatus}
      />
    </>
  )
}
