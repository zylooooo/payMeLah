import type { ReactNode } from 'react'

/** An error line for the page background: owe red only passes 4.5:1 on the section surface. */
export function InlineAlert({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <p role="alert" className={`rounded-xl bg-section px-3 py-2 text-center text-footnote text-owe ${className}`}>
      {children}
    </p>
  )
}
