import { useCallback, useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { BaseLocationHook } from 'wouter'
import { useBrowserLocation } from 'wouter/use-browser-location'

export const reducedMotion = () =>
  typeof matchMedia !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches

let goingBack = false
/** The next navigation is a Back: the screen slides out to the right instead of in from it. */
export const markBack = () => {
  goingBack = true
}

const GROUP = /^\/groups\/(\d+)$/
const LISTS = ['/', '/archived']
/** A group list ⇄ that group's screen: the id whose name glides between its row and the header. */
export function morphId(from: string, to: string): string | undefined {
  const m = (LISTS.includes(from) && GROUP.exec(to)) || (LISTS.includes(to) && GROUP.exec(from))
  return m ? m[1] : undefined
}

/** Names the group's [data-morph-id] element for this transition only, so no other navigation morphs it. */
function nameMorph(id: string | undefined) {
  const el = id ? document.querySelector<HTMLElement>(`[data-morph-id="${id}"]`) : null
  el?.style.setProperty('view-transition-name', 'group-name')
  return el
}

/** Run a navigation inside a View Transition (tokens.css draws the slide). Instant where unsupported or reduced. */
function withTransition(update: () => void, to: string) {
  const dir = goingBack ? 'back' : 'forward'
  goingBack = false
  if (typeof document.startViewTransition !== 'function' || reducedMotion()) return update()
  document.documentElement.dataset.nav = dir
  const id = morphId(window.location.pathname, to)
  const named = [nameMorph(id)]
  const t = document.startViewTransition(() => {
    flushSync(update)
    named.push(nameMorph(id))
  })
  // A navigation landing mid-slide skips this one; the DOM update still ran, so the rejection is noise.
  t.ready.catch(() => {})
  t.finished.catch(() => {}).finally(() => named.forEach((el) => el?.style.removeProperty('view-transition-name')))
}

/** wouter location hook: every navigate() and <Link> goes through withTransition. */
export const useTransitionLocation: BaseLocationHook = (opts?: object) => {
  const [location, navigate] = useBrowserLocation(opts)
  const go = useCallback<typeof navigate>(
    (to, o) => {
      // Same path, new ?query (the expense form's Split step) is a step within one screen: no slide.
      // Input is paused during a View Transition, so this also keeps in-screen steps tappable at once.
      const path = String(to).split('?')[0]
      if (path === window.location.pathname) return navigate(to, o)
      withTransition(() => navigate(to, o), path)
    },
    [navigate],
  )
  return [location, go]
}

/** Entrance motion for one element: rise class + stagger delay (ms), or nothing once the screen has played. */
export const rise = (animate: boolean, delay: number) =>
  animate ? { className: 'animate-rise', style: { animationDelay: `${delay}ms` } } : {}

/** Counts a money string up from 0 (Revolut/Cash App balance tick). Returns the final value when motion is reduced. */
export function useCountUp(value: string, ms = 700): string {
  const target = Number(value)
  const instant = reducedMotion() || !Number.isFinite(target)
  const [shown, setShown] = useState('0')
  const from = useRef(0) // a changed value ticks on from where the last one stopped
  useEffect(() => {
    if (instant) return
    const decimals = value.split('.')[1]?.length ?? 0
    const start = performance.now()
    let raf = 0
    const origin = from.current
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms)
      const eased = 1 - Math.pow(1 - t, 4) // ease-out-quart
      from.current = origin + (target - origin) * eased
      setShown(t === 1 ? value : from.current.toFixed(decimals))
      if (t < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [value, target, ms, instant])
  return instant ? value : shown
}
