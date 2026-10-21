import type { ReactNode } from 'react'

export function SectionHeader({ children }: { children: ReactNode }) {
  return <h2 className="px-1 text-section text-subtitle uppercase">{children}</h2>
}
