import { CheckCircleIcon, MagnifierIcon } from '@solar-icons/react/linear'
import { useState, type ReactNode } from 'react'
import type { Schemas } from '../lib/api'
import { Avatar } from './Avatar'
import { Sheet } from './Sheet'

type Group = Schemas['GroupSummary']
type Props = {
  groups: Group[]
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  onPick: (id: number | undefined) => void
  /** The picked group; with `allLabel`, undefined means the "all" row. */
  value?: number
  /** Adds a first row that picks no group (a filter's "All groups"). */
  allLabel?: string
  subtitle?: (g: Group) => string
}

const SEARCH_FROM = 9 // a short list scans faster than it searches

const membersAndCurrency = (g: Group) => `${g.member_count} ${g.member_count === 1 ? 'member' : 'members'} · ${g.currency}`

/** Bottom sheet listing groups to pick one: Add expense's destination, Activity's filter. */
export function GroupPickerSheet({ groups, open, onOpenChange, title, onPick, value, allLabel, subtitle = membersAndCurrency }: Props) {
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const shown = q ? groups.filter((g) => g.name.toLowerCase().includes(q)) : groups

  const row = (key: string, selected: boolean, onClick: () => void, icon: ReactNode, name: string, sub?: string) => (
    <li key={key}>
      <button
        type="button"
        onClick={onClick}
        aria-current={selected ? 'true' : undefined}
        className="hover-row flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left"
      >
        {icon}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body">{name}</span>
          {sub && <span className="block text-footnote text-hint">{sub}</span>}
        </span>
        {selected && <CheckCircleIcon size={22} aria-hidden className="shrink-0 text-brand-text" />}
      </button>
    </li>
  )

  return (
    <Sheet
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o)
        if (!o) setQuery('')
      }}
      title={title}
    >
      {groups.length >= SEARCH_FROM && (
        <label className="mb-3 flex items-center gap-2 rounded-xl bg-sunken px-3 py-2">
          <MagnifierIcon size={18} aria-hidden className="text-hint" />
          <input
            type="search"
            aria-label="Search groups"
            placeholder={`Search ${groups.length} groups`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full bg-transparent text-body outline-none placeholder:text-hint"
          />
        </label>
      )}
      {shown.length === 0 ? (
        <p className="py-6 text-center text-callout text-subtitle">No group matches “{query.trim()}”.</p>
      ) : (
        <ul className="divide-y divide-separator overflow-hidden rounded-2xl bg-section">
          {allLabel && !q && row('all', value === undefined, () => onPick(undefined), <span aria-hidden className="flex size-12 shrink-0 items-center justify-center rounded-[15px] bg-sunken font-display text-callout text-subtitle">All</span>, allLabel)}
          {shown.map((g) =>
            row(String(g.id), value === g.id, () => onPick(g.id), <Avatar name={g.name} id={g.id} />, g.name, subtitle(g)),
          )}
        </ul>
      )}
    </Sheet>
  )
}
