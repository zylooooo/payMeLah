import { type PointerEvent, useEffect, useRef, useState } from 'react'
import { AltArrowRightIcon } from '@solar-icons/react/linear'
import { Card } from '../../components/Card'
import { categoryHue } from '../../components/CategoryIcon'
import { SectionHeader } from '../../components/SectionHeader'
import { Segmented } from '../../components/Segmented'
import { HUE_HEX } from '../../components/tiles'
import { type Balances, donutSlices, sliceBills } from '../../lib/balances'
import { CATEGORY_ORDER, type Category, categoryLabel } from '../../lib/categories'
import { formatMoney } from '../../lib/money'
import { useCountUp } from '../../lib/motion'
import { haptic } from '../../lib/telegram'
import { CategoryBillsSheet } from './CategoryBillsSheet'
import { useCategoryBills } from './queries'

const GAP = 0.6 // between slices, in the ring's 100 units (pathLength)
const pctText = (p: number) => (p === 0 ? '<1%' : `${p}%`) // slices are non-empty, so a 0 pct is a sliver
const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** Where your group's money went, by category. Slices tween between Group and You. Pointing at a slice or row focuses
 *  it and the rest falls back; opening it lists its bills. A mouse focuses on hover and opens on click; a finger
 *  focuses on the first tap of a slice and opens on the second. The rows are the keyboard / screen-reader path. */
export function CategoryDonut({ b, animate }: { b: Balances; animate: boolean }) {
  const [mode, setMode] = useState<'group' | 'me'>('group')
  const [focus, setFocus] = useState<Category | null>(null)
  const [touched, setTouched] = useState(false)
  const [picked, setPicked] = useState<Category | null>(null) // kept while the sheet slides away
  const [open, setOpen] = useState(false)
  const press = useRef<{ was: Category | null; mouse: boolean }>({ was: null, mouse: false })
  const bills = useCategoryBills(b.group_id, touched)
  const [switched, setSwitched] = useState(false) // the per-slice entrance stagger only belongs to the first draw
  const instant = !animate || reduced()
  const [drawn, setDrawn] = useState(instant) // slices start at length 0 until the card scrolls into view
  const box = useRef<HTMLDivElement>(null)
  const { total, slices } = donutSlices(b.categories, mode)
  const groupTotal = donutSlices(b.categories, 'group').total
  const shown = useCountUp(total)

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
  const named = slices.map((s) => s.category)
  const on = slices.find((s) => s.category === focus) // a refresh can drop the focused category
  const centre = on ? on.amount : shown
  // the ring's hole is ~128px: step the centre figure down for long totals (sized by the final one, not the count-up)
  const chars = formatMoney(on ? on.amount : total, b.currency).length
  const centreSize = chars > 15 ? 'text-[11px]' : chars > 11 ? 'text-footnote' : 'text-amount-m'
  const count = on && bills.data ? sliceBills(bills.data, named, on.category, mode).count : null

  const look = (c: Category | null) => {
    setFocus(c)
    if (c) setTouched(true)
  }
  const show = (c: Category) => {
    look(c)
    setPicked(c)
    setOpen(true)
  }
  // The focus follows the finger down, before the click. If the touch turns into a scroll, it goes back.
  const down = (e: PointerEvent, c: Category | null) => {
    press.current = { was: on?.category ?? null, mouse: e.pointerType === 'mouse' }
    if (c) look(c)
  }
  const cancel = () => look(press.current.was)
  const tapSlice = (c: Category | null) => {
    if (c && (press.current.mouse || press.current.was === c)) return show(c)
    if (c !== press.current.was) haptic.selection()
    look(c) // null = the hole: back to the whole chart
  }
  const sliceAt = (e: { target: EventTarget }) =>
    ((e.target as Element).getAttribute('data-category') as Category | null)
  const label = `${mode === 'group' ? 'Group spend' : 'Your share'} by category: ${slices
    .map((s) => `${categoryLabel(s.category)} ${pctText(s.pct)}`)
    .join(', ')}`

  return (
    <section>
      <SectionHeader>Where it went</SectionHeader>
      <Card>
        <div
          ref={box}
          className="flex flex-col gap-4 p-4"
          onPointerLeave={(e) => e.pointerType === 'mouse' && !open && look(null)}
          onBlur={(e) => {
            // Tabbed out of the card. A tap on the chart blurs to nothing (null), and has just set the focus.
            if (e.relatedTarget && !open && !box.current?.contains(e.relatedTarget)) look(null)
          }}
        >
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
              <div className="relative mx-auto size-52">
                {/* No tap highlight: the browser draws it as a box over the whole chart. */}
                <svg
                  viewBox="0 0 42 42"
                  role="img"
                  aria-label={label}
                  className="size-full -rotate-90 overflow-visible select-none [-webkit-tap-highlight-color:transparent] [-webkit-touch-callout:none]"
                  onPointerMove={(e) => {
                    const c = e.pointerType === 'mouse' ? sliceAt(e) : null
                    if (c && c !== focus) look(c)
                  }}
                  onPointerDown={(e) => down(e, sliceAt(e))}
                  onPointerCancel={cancel}
                  onClick={(e) => tapSlice(sliceAt(e))}
                >
                  {CATEGORY_ORDER.map((c) => {
                    const a = arcs[c]
                    const len = drawn && a ? Math.max(a.pct - gap, 0.1) : 0
                    const state = !on || !a ? '' : c === focus ? 'scale-[1.07]' : 'scale-[0.94] opacity-20'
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
                        className={`origin-[21px_21px] cursor-pointer transition-[stroke-dasharray,stroke-dashoffset,scale,opacity] duration-[450ms] ease-out-expo ${state}`}
                        style={{
                          strokeDasharray: `${len} 100`,
                          strokeDashoffset: -(a?.start ?? 0),
                          transitionDelay: switched || touched ? undefined : `${(a?.rank ?? 0) * 90}ms`,
                        }}
                      />
                    )
                  })}
                </svg>
                <div
                  key={on?.category ?? 'all'}
                  data-testid="donut-centre"
                  className={`pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center ${touched ? 'animate-swap' : ''}`}
                >
                  {on && <span className="text-footnote font-semibold">{categoryLabel(on.category)}</span>}
                  <span className={`font-display tabular-nums ${centreSize}`}>{formatMoney(centre, b.currency)}</span>
                  <span className="text-footnote text-subtitle">
                    {on
                      ? `${pctText(on.pct)} of ${mode === 'group' ? 'group' : 'yours'}`
                      : mode === 'group' ? 'group spend' : 'your share'}
                  </span>
                </div>
              </div>
              {/* One fixed height, so focusing a slice never moves the list. */}
              <div className="grid h-11 place-items-center">
                {on ? (
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    onClick={() => show(on.category)}
                    className="pressable h-11 animate-swap rounded-xl bg-brand-tint px-4.5 font-display text-amount-s text-brand-text"
                  >
                    {count === null ? 'See bills' : `See ${count} ${count === 1 ? 'bill' : 'bills'}`}
                  </button>
                ) : (
                  <p className={`text-footnote text-subtitle ${touched ? 'animate-swap' : ''}`}>Touch a slice to look closer</p>
                )}
              </div>
              <ul>
                {slices.map((s) => (
                  <li key={s.category}>
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      data-dimmed={on && s !== on ? '' : undefined}
                      onPointerEnter={(e) => e.pointerType === 'mouse' && look(s.category)}
                      onPointerDown={(e) => down(e, s.category)}
                      onPointerCancel={cancel}
                      onFocus={(e) => e.currentTarget.matches(':focus-visible') && look(s.category)}
                      onClick={() => show(s.category)}
                      className={`flex min-h-11 w-full items-center gap-3 rounded-lg px-2 py-1.5 max-[359px]:px-1 text-left text-callout transition-[scale,opacity,background-color] duration-[380ms] ease-out-expo select-none [-webkit-tap-highlight-color:transparent] ${
                        !on ? '' : s === on ? 'bg-text/6' : 'scale-[0.96] opacity-[0.42]'
                      }`}
                    >
                      <span
                        aria-hidden
                        className="size-3 shrink-0 rounded-full"
                        style={{ background: HUE_HEX[categoryHue(s.category)] }}
                      />
                      <span className="min-w-0 flex-1 truncate">{categoryLabel(s.category)}</span>
                      <span className="tabular-nums text-subtitle">{pctText(s.pct)}</span>
                      <span className="font-display tabular-nums">{formatMoney(s.amount, b.currency)}</span>
                      <AltArrowRightIcon size={16} aria-hidden className="shrink-0 text-subtitle max-[359px]:hidden" />
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </Card>
      <CategoryBillsSheet
        b={b}
        mode={mode}
        slices={slices}
        picked={picked}
        open={open}
        onOpenChange={setOpen}
        bills={bills}
      />
    </section>
  )
}
