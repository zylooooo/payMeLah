import { Drawer } from '@base-ui/react/drawer'
import type { ReactNode } from 'react'

type Props = { open: boolean; onOpenChange: (open: boolean) => void; title: string; children: ReactNode }

/** Bottom sheet (Figma 31): Base UI Drawer = swipe to dismiss, backdrop, focus trap, Esc. */
export function Sheet({ open, onOpenChange, title, children }: Props) {
  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange}>
      <Drawer.Portal>
        {/* z above the mock MainButton stand-in (z-50) */}
        <Drawer.Backdrop className="fixed inset-0 z-[55] bg-scrim" />
        <Drawer.Viewport className="fixed inset-x-0 bottom-0 z-[60] mx-auto max-w-[480px]">
          <Drawer.Popup className="max-h-[85dvh] overflow-y-auto rounded-t-3xl bg-bg-secondary px-4 pb-[calc(var(--tg-safe-area-inset-bottom,0px)+16px)]">
            <Drawer.Content>
              <div aria-hidden className="mx-auto mt-2 h-1 w-9 rounded-full bg-hint/40" />
              <Drawer.Title className="py-3 text-center font-display text-h3">{title}</Drawer.Title>
              {children}
            </Drawer.Content>
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  )
}
