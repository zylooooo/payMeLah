import { Component, type ReactNode } from 'react'
import { stamp } from '../lib/time'
import { StateView } from './StateView'

/** Last resort for render-time throws, so Telegram never shows a blank webview. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null }

  static getDerivedStateFromError(thrown: unknown) {
    return { error: thrown instanceof Error ? thrown : new Error(String(thrown)) }
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <StateView
        image="see_no_evil_monkey"
        title="Alamak, something broke"
        body="Close PayMeLah and open it again. /balances in the chat works too."
        // So a screenshot tells a crash apart from a connection failure.
        footnote={
          <span className="break-words">
            {error.name}: {error.message.slice(0, 120)} · {stamp()}
          </span>
        }
      />
    )
  }
}
