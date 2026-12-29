import { ApiError, TimeoutError, isSessionExpired } from '../lib/api'
import { closeApp, useMainButton } from '../lib/telegram'
import { stamp } from '../lib/time'
import { StateView } from './StateView'

export function QueryErrorView({ error, onRetry, subject }: { error: unknown; onRetry: () => void; subject: string }) {
  // Telegram only re-signs initData on relaunch, so retrying an expired session can't help.
  const expired = isSessionExpired(error)
  // Any 401 re-sends the same rejected initData, so Try again can never succeed.
  const unauthorized = error instanceof ApiError && error.status === 401
  useMainButton(
    expired
      ? { text: 'Close PayMeLah', onClick: closeApp }
      : unauthorized
        ? null
        : { text: 'Try again', onClick: onRetry },
  )
  if (expired) {
    return (
      <StateView
        image="see_no_evil_monkey"
        title="Session expired"
        body="PayMeLah was left open too long. Close it and open it again from the chat to carry on."
        footnote="Still stuck? /balances in the chat works too."
      />
    )
  }
  const code =
    error instanceof ApiError ? `Error ${error.status}` : error instanceof TimeoutError ? 'Timed out' : 'No connection'
  return (
    <StateView
      image="see_no_evil_monkey"
      title="Alamak, something broke"
      body={`We couldn't load ${subject} just now. Check your connection and try again.`}
      footnote={
        <>
          Still stuck? /balances in the chat works too.
          <br />
          {code} · {stamp()}
        </>
      }
    />
  )
}
