import { useState, type ReactNode } from 'react'
import { AltArrowDownIcon } from '@solar-icons/react/linear'
import { Card } from '../../components/Card'
import { SectionHeader } from '../../components/SectionHeader'

/** From this many rows the list opens short. */
export const LONG_LIST = 7
export const SHORT_LIST = 5

/** One section of debt rows: a heading, an optional total, and a card that keeps a long list short. */
export function PeopleList({ title, total, items }: { title: string; total?: string; items: ReactNode[] }) {
  const [all, setAll] = useState(false)
  const long = items.length >= LONG_LIST
  // A list that has shown in full stays in full, so a refresh never hides rows already on screen.
  if (!long && !all) setAll(true)
  return (
    <section>
      <div className="flex items-baseline justify-between">
        <SectionHeader>{title}</SectionHeader>
        {total && (
          <span data-testid="section-total" className="px-1 text-callout text-brand-text">
            {total}
          </span>
        )}
      </div>
      <Card>
        <ul className="divide-y divide-separator">{long && !all ? items.slice(0, SHORT_LIST) : items}</ul>
        {long && (
          <button
            type="button"
            aria-expanded={all}
            onClick={() => setAll(!all)}
            className="hover-row flex h-11 w-full items-center justify-center gap-2 border-t border-separator text-callout font-medium text-brand-text -outline-offset-2"
          >
            {all ? 'Show fewer' : `Show all ${items.length}`}
            <AltArrowDownIcon
              size={18}
              aria-hidden
              className={`shrink-0 transition-transform duration-[260ms] ease-[var(--ease-out-expo)] ${all ? 'rotate-180' : ''}`}
            />
          </button>
        )}
      </Card>
    </section>
  )
}
