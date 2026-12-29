import { useLayoutEffect, useRef, type ReactNode } from 'react'

/**
 * An error line for the page background: owe red only passes 4.5:1 on the section surface.
 * It scrolls itself into view when it appears, so unmount it between attempts.
 */
export function InlineAlert({ children, className = '' }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLParagraphElement>(null)
  const shown = useRef(false) // StrictMode runs effects twice: a second scroll would undo the parent's own restore
  // Layout, not passive: a parent restoring its own scroll position must run after this.
  useLayoutEffect(() => {
    if (shown.current) return
    shown.current = true
    ref.current?.scrollIntoView?.({ block: 'center' }) // centred: the bottom bar covers the last 64px
  }, [])
  return (
    <p ref={ref} role="alert" className={`rounded-xl bg-section px-3 py-2 text-center text-footnote text-owe ${className}`}>
      {children}
    </p>
  )
}
