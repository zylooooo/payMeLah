import type { ReactNode } from 'react'

/** Page wrapper: safe areas (Telegram fullscreen + notch) and room for the bottom bar. */
export function Screen({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto min-h-[var(--tg-viewport-stable-height,100dvh)] max-w-[480px] px-4 pt-[calc(var(--tg-viewport-safe-area-inset-top,0px)+var(--tg-viewport-content-safe-area-inset-top,0px)+12px)] pb-[calc(var(--tg-viewport-safe-area-inset-bottom,0px)+88px)]">
      {children}
    </main>
  )
}
