import { Component, createRef, type ReactNode } from 'react'

type Props = { locked: boolean; children: ReactNode }

/**
 * Locks every control inside while a save runs: dimmed, and focus goes back afterwards. role="none" because
 * it isn't a group to announce. Older WebViews can't flex a fieldset, so put the layout on a child.
 * A class for getSnapshotBeforeUpdate: disabling drops focus at once, so an effect would read it too late.
 */
export class LockedFieldset extends Component<Props> {
  private ref = createRef<HTMLFieldSetElement>()
  private held: HTMLElement | null = null

  getSnapshotBeforeUpdate(prev: Props) {
    if (!prev.locked && this.props.locked) {
      const active = document.activeElement
      this.held = active instanceof HTMLElement && this.ref.current?.contains(active) ? active : null
    }
    return null
  }

  // Runs after a child InlineAlert has scrolled into view, and preventScroll leaves that alone.
  componentDidUpdate(prev: Props) {
    if (!prev.locked || this.props.locked) return
    if (this.held?.isConnected && document.activeElement === document.body) this.held.focus({ preventScroll: true })
    this.held = null
  }

  render() {
    const { locked, children } = this.props
    return (
      <fieldset ref={this.ref} role="none" disabled={locked} className={locked ? 'min-w-0 opacity-60' : 'min-w-0'}>
        {children}
      </fieldset>
    )
  }
}
