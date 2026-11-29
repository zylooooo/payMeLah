import type { ReactNode } from 'react'

export function SectionHeader({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <h2 className={`px-1 text-section text-subtitle uppercase ${className}`}>{children}</h2>
}
