// Whether a finger or mouse button is down. Changing the layout then can move what is being
// pressed from under it, and the tap is lost. (`:active` isn't set yet when the press blurs a field.)
let down = false
const waiting = new Set<() => void>()

const start = () => {
  down = true
}
const end = () => {
  down = false
  // a task later, so the click is delivered first
  setTimeout(() => {
    if (down) return // pressed again: wait for that one
    waiting.forEach((run) => run())
    waiting.clear()
  })
}

// A finger is down from pointerdown to pointerup, then replays as mousedown and mouseup.
window.addEventListener('pointerdown', start, true)
window.addEventListener('mousedown', start, true)
// Past the release itself: scroll or drag, context menu, a key or leaving the window, if it never arrives.
for (const type of ['pointerup', 'mouseup', 'pointercancel', 'contextmenu', 'dragend', 'keydown'])
  window.addEventListener(type, end, true)
window.addEventListener('blur', end) // no capture: the window's own blur only

/** Runs `run` now, or once the current press and its click are over. Returns a cancel. */
export function afterPress(run: () => void): () => void {
  if (down) waiting.add(run)
  else run()
  return () => void waiting.delete(run)
}
