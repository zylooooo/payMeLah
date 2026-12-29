import { type ReactNode, useEffect, useRef } from 'react'

/** Page wrapper: safe areas (Telegram fullscreen + notch) and room for the bottom bar. */
export function Screen({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLElement>(null)
  const titled = useRef(false)
  // A screen reader starts where the person has landed. No dependencies: the heading may arrive later.
  useEffect(() => {
    if (titled.current) return
    const main = ref.current!
    const heading = main.querySelector('h1')
    titled.current = heading !== null
    // A field, button or sheet the person is in keeps focus; our own stand-in on `main` doesn't count.
    const held = document.activeElement
    if (held && held !== document.body && held !== main) return
    const target = heading ?? main
    target.tabIndex = -1
    target.focus({ preventScroll: true }) // never a field, so no keyboard opens
  })
  return (
    <main ref={ref} className="mx-auto min-h-[var(--tg-viewport-stable-height,100dvh)] max-w-[480px] px-4 pt-[calc(var(--tg-viewport-safe-area-inset-top,0px)+var(--tg-viewport-content-safe-area-inset-top,0px)+12px)] pb-[calc(var(--tg-viewport-safe-area-inset-bottom,0px)+88px)]">
      {children}
    </main>
  )
}
