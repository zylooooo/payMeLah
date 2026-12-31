import { Drawer } from '@base-ui/react/drawer'
import type { ReactNode } from 'react'
import { isMockEnv, useBackLayer } from '../lib/telegram'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Omit to render your own <SheetTitle> inside the content (Figma 20, 21 put it under an image). */
  title?: string
  /**
   * The sheet drives the Main/SecondaryButton (Figma 21). In Telegram those native buttons sit outside the
   * WebView, so nothing changes there. In the mock env their DOM stand-ins (z-50) must stay visible and
   * clickable: the sheet goes under them and traps focus without blocking outside pointer events.
   */
  withButtons?: boolean
  children: ReactNode
}

export const SheetTitle = Drawer.Title
export const SheetClose = Drawer.Close

/** Bottom sheet (Figma 31): Base UI Drawer = swipe to dismiss, backdrop, focus trap, Esc. */
export function Sheet({ open, onOpenChange, title, withButtons = false, children }: Props) {
  const under = withButtons && isMockEnv()
  useBackLayer(open, () => onOpenChange(false))
  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange} modal={under ? 'trap-focus' : true}>
      <Drawer.Portal>
        {/* z above the mock stand-in bar (z-50), or under it when withButtons */}
        <Drawer.Backdrop className={`fixed inset-0 bg-scrim transition-opacity duration-300 ease-out data-[ending-style]:opacity-0 data-[ending-style]:duration-200 data-[starting-style]:opacity-0 ${under ? 'z-40' : 'z-[55]'}`} />
        <Drawer.Viewport className={`fixed inset-x-0 bottom-0 mx-auto max-w-[480px] ${under ? 'z-40' : 'z-[60]'}`}>
          <Drawer.Popup className="outline-none max-h-[85dvh] [transform:translateY(var(--drawer-swipe-movement-y,0px))] overflow-y-auto rounded-t-3xl bg-bg-secondary px-4 transition-[translate,transform] duration-[420ms] ease-[cubic-bezier(0.32,0.72,0,1)] data-[ending-style]:translate-y-full data-[ending-style]:duration-[240ms] data-[starting-style]:translate-y-full data-[swiping]:transition-none pb-[calc(var(--tg-viewport-safe-area-inset-bottom,0px)+16px)]">
            <Drawer.Content>
              <div aria-hidden className="mx-auto mt-2 h-1 w-9 rounded-full bg-hint/40" />
              {title && <Drawer.Title className="py-3 text-center font-display text-h3">{title}</Drawer.Title>}
              {children}
            </Drawer.Content>
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  )
}
