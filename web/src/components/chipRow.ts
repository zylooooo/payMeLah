import { useEffect, useRef } from 'react'

/** One sideways-scrolling row of chips, bled to the screen edges. py-1 leaves room for focus rings. */
export const CHIP_ROW = '-mx-4 flex gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'

export const chipClass = (active: boolean) =>
  `hover-fill pressable flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-callout ${active ? 'bg-text text-bg' : 'bg-section text-text'}`

/** A mouse wheel only scrolls up/down, so on desktop a hidden-scrollbar row was stuck. */
export function useWheelSideways() {
  // Turn the wheel sideways while the row can still move, then let the page scroll. Non-passive so
  // the page doesn't scroll at the same time (React's onWheel is passive).
  const row = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = row.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return // trackpad / shift+wheel already scroll sideways
      const max = el.scrollWidth - el.clientWidth
      if ((e.deltaY < 0 && el.scrollLeft <= 0) || (e.deltaY > 0 && el.scrollLeft >= max - 1)) return
      e.preventDefault()
      el.scrollLeft += e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY // Firefox can report lines, not pixels
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])
  return row
}
