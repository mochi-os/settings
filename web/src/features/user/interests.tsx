// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import { useState, useRef, useEffect } from 'react'
import { useLingui } from '@lingui/react/macro'
import {
  Button,
  EmptyState,
  GeneralError,
  Input,
  ListSkeleton,
  Main,
  PageHeader,
  Section,
  Slider,
  usePageTitle,
  getErrorMessage,
  toast,
  naturalCompare,
  interestColor,
} from '@mochi/web'
import { Loader2, Search, Star, Trash2, RefreshCw } from 'lucide-react'
import { interestLink } from '@/lib/interests'
import {
  useInterests,
  useInterestSet,
  useInterestRemove,
  useInterestSearch,
  useInterestSummary,
  type Interest,
  type SearchResult,
} from '@/hooks/use-interests'

function InterestRow({
  interest,
  language,
}: {
  interest: Interest
  language: string | undefined
}) {
  const { t } = useLingui()
  const setInterest = useInterestSet()
  const removeInterest = useInterestRemove()
  const [weight, setWeight] = useState(interest.weight)
  const lastSign = useRef(Math.sign(weight) || 1)

  // Whether the last move came from the keyboard rather than a pointer.
  const keyed = useRef(false)

  // Snap to 0 when crossing from one side to the other. Pure, so the commit
  // can snap its own argument: on a key step Radix calls onValueCommit before
  // onValueChange, so nothing set by the change handler is ready yet. A key
  // step off 0 is never snapped: every arrow step from 0 lands within the
  // snap distance, so snapping it would hold the keyboard at 0.
  const snap = (raw: number) => {
    if (keyed.current && weight === 0) return raw
    const sign = Math.sign(raw)
    return sign !== 0 && sign !== lastSign.current && Math.abs(raw) <= 8
      ? 0
      : raw
  }

  const handleChange = ([raw]: number[]) => {
    const next = snap(raw)
    // Keep lastSign on the old side through a snap, so dragging further
    // through updates it
    if (next !== 0) lastSign.current = Math.sign(next)
    setWeight(next)
  }

  // The last weight sent, so a commit that repeats it sends nothing.
  const committed = useRef(interest.weight)

  const handleWeightCommit = (w: number) => {
    setWeight(w)
    if (w === committed.current) return
    const previous = committed.current
    committed.current = w
    setInterest.mutate(
      { qid: interest.qid, weight: w },
      {
        onError: (error) => {
          committed.current = previous
          setWeight(interest.weight)
          toast.error(getErrorMessage(error, t`Failed to update interest`))
        },
      }
    )
  }

  // A held key repeats, and Radix commits every repeat. A repeat's weight
  // waits here and is sent once when the key comes up or focus leaves, rather
  // than as a save and a list reload per step.
  const repeating = useRef(false)
  const held = useRef<number | null>(null)

  const handleCommit = ([raw]: number[]) => {
    const w = snap(raw)
    if (repeating.current) held.current = w
    else handleWeightCommit(w)
  }

  const release = () => {
    repeating.current = false
    if (held.current === null) return
    const w = held.current
    held.current = null
    handleWeightCommit(w)
  }

  const name = interest.label

  const handleRemove = () => {
    // From the promise, not a per-call onError: the row unmounts on the
    // click, and React Query drops an unmounted caller's callbacks.
    void removeInterest.mutateAsync(interest.qid).catch((error: unknown) => {
      toast.error(getErrorMessage(error, t`Failed to remove interest`))
    })
  }

  return (
    // Below sm the slider cannot share a line with the name: the name and
    // Remove take the first line, the slider and its value the second.
    <div className='flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5 sm:flex-nowrap'>
      <div className='min-w-0 flex-1'>
        <a
          href={interestLink(interest.qid, language)}
          target='_blank'
          rel='noopener noreferrer'
          className='text-sm font-medium hover:underline'
        >
          {interest.label}
        </a>
      </div>
      <div className='relative order-3 min-w-0 basis-[calc(100%-3rem)] pb-2 sm:order-none sm:w-64 sm:shrink-0 sm:basis-auto'>
        <Slider
          min={-100}
          max={100}
          step={1}
          aria-label={interest.label}
          value={[weight]}
          onValueChange={handleChange}
          // Fires on pointer release and on every key step.
          onValueCommit={handleCommit}
          // Runs before Radix's own key handler, so the commit it triggers
          // already knows how it was moved.
          onKeyDown={(event) => {
            keyed.current = true
            repeating.current = event.repeat
          }}
          onKeyUp={release}
          onBlur={release}
          onPointerDown={() => {
            keyed.current = false
          }}
          className='w-full'
          style={{ '--primary': interestColor(weight) } as React.CSSProperties}
        />
        <div className='bg-muted-foreground/50 pointer-events-none absolute top-full left-1/2 h-2 w-px -translate-x-1/2' />
      </div>
      <span
        className='order-4 w-8 shrink-0 text-end text-xs tabular-nums sm:order-none'
        style={{ color: interestColor(weight) }}
      >
        {weight > 0 ? '+' : ''}
        {weight}
      </span>
      <Button
        variant='ghost'
        size='sm'
        className='shrink-0'
        onClick={handleRemove}
        disabled={removeInterest.isPending}
        aria-label={t`Remove ${name}`}
      >
        {removeInterest.isPending ? (
          <Loader2 className='size-4 animate-spin' />
        ) : (
          <Trash2 className='size-4' />
        )}
      </Button>
    </div>
  )
}

function SearchResults({
  results,
  onSelect,
}: {
  results: SearchResult[]
  onSelect: (result: SearchResult) => void
}) {
  if (results.length === 0) return null

  return (
    <div className='border-border bg-popover absolute top-full right-0 left-0 z-10 mt-1 overflow-hidden rounded-lg border shadow-md'>
      {results.map((result) => (
        <button
          key={result.qid}
          type='button'
          className='hover:bg-hover w-full px-3 py-2 text-start'
          onClick={() => onSelect(result)}
        >
          <div className='text-sm font-medium'>{result.label}</div>
          {result.description && (
            <div className='text-muted-foreground text-xs'>
              {result.description}
            </div>
          )}
        </button>
      ))}
    </div>
  )
}

function InterestSearch() {
  const { t } = useLingui()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchResult[]>([])
  const [showResults, setShowResults] = useState(false)
  const search = useInterestSearch()
  const setInterest = useInterestSet()
  const inputRef = useRef<HTMLInputElement>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // The query results are for. A search that answers after the box has moved
  // on (shortened, cleared, or a result picked) is dropped rather than shown.
  const wanted = useRef('')

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current)
      if (blurTimerRef.current) clearTimeout(blurTimerRef.current)
    }
  }, [])

  const handleSearch = (value: string) => {
    setQuery(value)
    if (timerRef.current) clearTimeout(timerRef.current)
    const term = value.trim()
    wanted.current = term.length < 2 ? '' : term
    if (term.length < 2) {
      setResults([])
      setShowResults(false)
      return
    }
    timerRef.current = setTimeout(() => {
      search.mutate(term, {
        onSuccess: (data) => {
          if (wanted.current !== term) return
          setResults(data.results)
          setShowResults(true)
        },
        onError: (error) => {
          if (wanted.current !== term) return
          // The earlier query's results are not this one's.
          setResults([])
          setShowResults(false)
          toast.error(getErrorMessage(error, t`Search failed`))
        },
      })
    }, 300)
  }

  const handleSelect = (result: SearchResult) => {
    setInterest.mutate(
      { qid: result.qid, weight: 50 },
      {
        onSuccess: () => {
          toast.success(t`Added "${result.label}"`)
        },
        onError: (error) => {
          toast.error(getErrorMessage(error, t`Failed to add interest`))
        },
      }
    )
    if (timerRef.current) clearTimeout(timerRef.current)
    wanted.current = ''
    setQuery('')
    setResults([])
    setShowResults(false)
    inputRef.current?.focus()
  }

  return (
    <div className='relative'>
      <div className='relative'>
        <Search className='text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2' />
        <Input
          ref={inputRef}
          value={query}
          onChange={(e) => handleSearch(e.target.value)}
          onBlur={() => {
            if (blurTimerRef.current) clearTimeout(blurTimerRef.current)
            blurTimerRef.current = setTimeout(() => setShowResults(false), 200)
          }}
          onFocus={() => results.length > 0 && setShowResults(true)}
          placeholder={t`Search topics to add`}
          className='ps-9'
        />
      </div>
      {showResults && (
        <SearchResults results={results} onSelect={handleSelect} />
      )}
    </div>
  )
}

export function UserInterests() {
  const { t } = useLingui()
  usePageTitle(t`Interests`)
  const { data, isLoading, error, refetch } = useInterests()
  const regenerateSummary = useInterestSummary()

  const interests = [...(data?.interests ?? [])].sort((a, b) =>
    naturalCompare(a.label, b.label)
  )
  const summary = data?.summary ?? ''

  const handleRegenerate = () => {
    regenerateSummary.mutate(undefined, {
      onSuccess: () => {
        toast.success(t`Summary regenerated`)
      },
      onError: (error) => {
        toast.error(getErrorMessage(error, t`Failed to regenerate summary`))
      },
    })
  }

  return (
    <>
      <PageHeader
        title={t`Interests`}
        icon={<Star className='size-4 md:size-5' />}
      />

      <Main className='space-y-8'>
        {summary && (
          <Section
            title={t`Summary`}
            action={
              <Button
                variant='ghost'
                size='sm'
                className='size-8 p-0'
                onClick={handleRegenerate}
                disabled={regenerateSummary.isPending}
                title={t`Regenerate summary`}
                aria-label={t`Regenerate summary`}
              >
                {regenerateSummary.isPending ? (
                  <Loader2 className='size-4 animate-spin' />
                ) : (
                  <RefreshCw className='size-4' />
                )}
              </Button>
            }
          >
            <p className='text-muted-foreground py-2 text-sm'>{summary}</p>
          </Section>
        )}

        <Section title={t`Interests`} contentClassName='space-y-2 pt-4'>
          <InterestSearch />

          {error ? (
            <GeneralError error={error} minimal mode='inline' reset={refetch} />
          ) : isLoading ? (
            <ListSkeleton variant='simple' height='h-10' count={5} />
          ) : interests.length === 0 ? (
            <EmptyState
              icon={Star}
              title={t`No interests yet`}
              className='p-4'
            />
          ) : (
            <div className='divide-border divide-y'>
              {interests.map((interest) => (
                <InterestRow
                  key={interest.qid}
                  interest={interest}
                  language={data?.language}
                />
              ))}
            </div>
          )}
        </Section>
      </Main>
    </>
  )
}
