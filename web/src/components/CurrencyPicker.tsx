import { CheckCircleIcon, MagnifierIcon } from '@solar-icons/react/linear'
import { useState, type ReactNode } from 'react'
import { currencyName, filterCurrencies, useCurrencies } from '../lib/currencies'
import { formatRate } from '../lib/money'
import { SectionHeader } from './SectionHeader'

type Props = { groupId?: number; value: string; onPick: (code: string) => void }

/** Figma 31. Sheet content only: render inside <Sheet title="Currency">. */
export function CurrencyPicker({ groupId, value, onPick }: Props) {
  const [query, setQuery] = useState('')
  const { data, error, refetch } = useCurrencies(groupId)
  if (error) {
    return (
      <p role="alert" className="py-6 text-center text-callout text-subtitle">
        Couldn’t load currencies.{' '}
        <button type="button" className="text-link hover:underline underline-offset-2" onClick={() => void refetch()}>Try again</button>
      </p>
    )
  }
  if (!data) return <p aria-busy="true" className="py-6 text-center text-callout text-hint">Loading…</p>

  const row = (code: string, rate?: string | null) => (
    <li key={code}>
      <button
        type="button"
        onClick={() => onPick(code)}
        aria-current={code === value ? 'true' : undefined}
        className="hover-row flex min-h-12 w-full items-center gap-3 px-4 py-2.5 text-left"
      >
        <span className="w-12 shrink-0 rounded-md bg-sunken py-1 text-center font-display text-caption">{code}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body">{currencyName(code)}</span>
          {rate && (
            <span className="block text-footnote text-hint tabular-nums">
              1 {data.default} ≈ {formatRate(rate)} {code}
            </span>
          )}
        </span>
        {code === value && <CheckCircleIcon size={22} aria-hidden className="text-brand-text" />}
      </button>
    </li>
  )
  const list = (title: string, rows: ReactNode) => (
    <section>
      <SectionHeader>{title}</SectionHeader>
      <ul className="divide-y divide-separator overflow-hidden rounded-2xl bg-section">{rows}</ul>
    </section>
  )
  const hits = filterCurrencies(data.all, query)

  return (
    <div className="pb-2">
      <label className="flex items-center gap-2 rounded-xl bg-sunken px-3 py-2">
        <MagnifierIcon size={18} aria-hidden className="text-hint" />
        <input
          type="search"
          aria-label="Search currencies"
          placeholder={`Search ${data.all.length} currencies`}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="w-full bg-transparent text-body outline-none placeholder:text-hint"
        />
      </label>
      {query.trim() ? (
        hits.length ? (
          list('Results', hits.map((c) => row(c)))
        ) : (
          <p className="py-6 text-center text-callout text-subtitle">No currency matches “{query.trim()}”.</p>
        )
      ) : (
        <>
          {list(groupId ? 'Group default' : 'Your default', row(data.default))}
          {data.recent.length > 0 && list('Recent', data.recent.map((r) => row(r.code, r.rate)))}
          {list('All currencies', data.all.map((c) => row(c)))}
        </>
      )}
    </div>
  )
}
