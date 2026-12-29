import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'wouter'
import { Card } from '../../components/Card'
import { categoryHue } from '../../components/CategoryIcon'
import { SectionHeader } from '../../components/SectionHeader'
import { Segmented } from '../../components/Segmented'
import { HUE_HEX } from '../../components/tiles'
import { type Balances, donutSlices } from '../../lib/balances'
import { CATEGORY_ORDER, categoryLabel } from '../../lib/categories'
import { formatMoney } from '../../lib/money'
import { useCountUp } from '../../lib/motion'

const GAP = 0.6 // between slices, in the ring's 100 units (pathLength)
const pctText = (p: number) => (p === 0 ? '<1%' : `${p}%`) // slices are non-empty, so a 0 pct is a sliver
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** Where your group's money went, by category. Slices tween between Group and You; in Group mode slices and legend
 *  rows open the filtered list. Other (small + uncategorised) and You (my share) don't link: the list wouldn't match. */
export function CategoryDonut({ b, animate }: { b: Balances; animate: boolean }) {
  const [mode, setMode] = useState<'group' | 'me'>('group')
  const [, navigate] = useLocation()
  const [switched, setSwitched] = useState(false) // the per-slice entrance stagger only belongs to the first draw
  const instant = !animate || reduced()
  const [drawn, setDrawn] = useState(instant) // slices start at length 0 until the card scrolls into view
  const box = useRef<HTMLDivElement>(null)
  const { total, slices } = donutSlices(b.categories, mode)
  const groupTotal = donutSlices(b.categories, 'group').total
  const shown = useCountUp(total)
  // the ring's hole is ~108px: step the centre figure down for long totals (sized by the final one, not the count-up)
  const chars = formatMoney(total, b.currency).length
  const centreSize = chars > 15 ? 'text-[11px]' : chars > 11 ? 'text-footnote' : 'text-amount-m'

  useEffect(() => {
    const el = box.current
    if (drawn || !el || typeof IntersectionObserver !== 'function') return setDrawn(true)
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting) return
        setDrawn(true)
        io.disconnect()
      },
      { threshold: 0.3 },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [drawn, groupTotal])

  if (Number(groupTotal) === 0) return null

  // One circle per category key, so a switch tweens each slice instead of remounting it.
  const arcs = Object.fromEntries(
    slices.map((s, i) => [s.category, { start: slices.slice(0, i).reduce((t, p) => t + p.pct, 0), pct: s.pct, rank: i }]),
  )
  const gap = slices.length > 1 ? GAP : 0
  const linkable = (c: string) => mode === 'group' && c !== 'other'
  const href = (c: string) => `/groups/${b.group_id}?category=${c}`
  const label = `${mode === 'group' ? 'Group spend' : 'Your share'} by category: ${slices
    .map((s) => `${categoryLabel(s.category)} ${pctText(s.pct)}`)
    .join(', ')}`

  return (
    <section>
      <SectionHeader>Where it went</SectionHeader>
      <Card>
        <div ref={box} className="flex flex-col gap-4 p-4">
          <Segmented
            label="Breakdown"
            value={mode}
            onChange={(v) => {
              setSwitched(true)
              setMode(v)
            }}
            options={[
              { value: 'group', label: 'Group' },
              { value: 'me', label: 'You' },
            ]}
          />
          {slices.length === 0 ? (
            <p className="py-6 text-center text-callout text-subtitle">You&apos;re not in any bills yet.</p>
          ) : (
            <>
              <div className="relative mx-auto size-44">
                <svg viewBox="0 0 42 42" role="img" aria-label={label} className="size-full -rotate-90">
                  {CATEGORY_ORDER.map((c) => {
                    const a = arcs[c]
                    const len = drawn && a ? Math.max(a.pct - gap, 0.1) : 0
                    const tap = a && linkable(c)
                    return (
                      <circle
                        key={c}
                        aria-hidden
                        data-category={c}
                        cx={21}
                        cy={21}
                        r={15.9}
                        fill="none"
                        pathLength={100}
                        strokeWidth={6}
                        stroke={HUE_HEX[categoryHue(c)]}
                        // Pointer shortcut only; the legend links below are the keyboard / screen-reader path.
                        onClick={tap ? () => navigate(href(c)) : undefined}
                        className={`transition-[stroke-dasharray,stroke-dashoffset] duration-[450ms] ease-out-expo ${tap ? 'cursor-pointer' : ''}`}
                        style={{
                          strokeDasharray: `${len} 100`,
                          strokeDashoffset: -(a?.start ?? 0),
                          transitionDelay: switched ? undefined : `${(a?.rank ?? 0) * 90}ms`,
                        }}
                      />
                    )
                  })}
                </svg>
                <div
                  data-testid="donut-centre"
                  className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center"
                >
                  <span className={`font-display tabular-nums ${centreSize}`}>{formatMoney(shown, b.currency)}</span>
                  <span className="text-footnote text-subtitle">{mode === 'group' ? 'group spend' : 'your share'}</span>
                </div>
              </div>
              <ul className="divide-y divide-separator">
                {slices.map((s) => {
                  const row = 'flex min-h-9 items-center gap-3 rounded-lg px-1 py-1.5 text-callout'
                  const content = (
                    <>
                      <span
                        aria-hidden
                        className="size-3 shrink-0 rounded-full"
                        style={{ background: HUE_HEX[categoryHue(s.category)] }}
                      />
                      <span className="min-w-0 flex-1 truncate">{categoryLabel(s.category)}</span>
                      <span className="tabular-nums text-subtitle">{pctText(s.pct)}</span>
                      <span className="font-display tabular-nums">{formatMoney(s.amount, b.currency)}</span>
                    </>
                  )
                  return (
                    <li key={s.category}>
                      {linkable(s.category) ? (
                        <Link href={href(s.category)} className={`hover-fill ${row}`}>
                          {content}
                        </Link>
                      ) : (
                        <div className={row}>{content}</div>
                      )}
                    </li>
                  )
                })}
              </ul>
            </>
          )}
        </div>
      </Card>
    </section>
  )
}
