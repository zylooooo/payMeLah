import { useRef } from 'react'
import { confirmPopup } from './telegram'

type Ask = Parameters<typeof confirmPopup>[0]

/** One action at a time: a double tap (or a second confirm) lands before isPending re-renders. */
export function useGuardedRun() {
  const busy = useRef(false)
  return async (send: () => Promise<unknown>, ask?: Ask): Promise<void> => {
    if (busy.current) return
    busy.current = true
    try {
      if (ask && !(await confirmPopup(ask))) return
      await send()
    } catch {
      // the mutation's own onError already reported it
    } finally {
      busy.current = false
    }
  }
}
