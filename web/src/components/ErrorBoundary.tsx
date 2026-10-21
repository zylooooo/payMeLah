import { Component, type ReactNode } from 'react'
import { StateView } from './StateView'

/** Last resort for render-time throws, so Telegram never shows a blank webview. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <StateView
        image="see_no_evil_monkey"
        title="Alamak, something broke"
        body="Close PayMeLah and open it again. /balances in the chat works too."
      />
    )
  }
}
