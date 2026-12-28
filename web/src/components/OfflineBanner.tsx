import { onlineManager } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'

const subscribe = (fn: () => void) => onlineManager.subscribe(fn)
const isOnline = () => onlineManager.isOnline()

// The negative margin gives the safe area back to the Screen below, which pads for it too.
const SHOWN =
  'sticky top-0 z-10 border-b border-separator bg-section px-4 pb-2 text-center text-footnote ' +
  'pt-[calc(var(--tg-viewport-safe-area-inset-top,0px)+var(--tg-viewport-content-safe-area-inset-top,0px)+8px)] ' +
  'mb-[calc(-1*(var(--tg-viewport-safe-area-inset-top,0px)+var(--tg-viewport-content-safe-area-inset-top,0px)))]'

/** Always mounted, so screen readers announce the text when it appears. */
export function OfflineBanner() {
  const online = useSyncExternalStore(subscribe, isOnline)
  return (
    <div role="status" className={online ? undefined : SHOWN}>
      {online ? null : 'You’re offline. We’ll refresh when you’re back.'}
    </div>
  )
}
