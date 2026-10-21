import { ApiError } from '../lib/api'
import { useMainButton } from '../lib/telegram'
import { stamp } from '../lib/time'
import { StateView } from './StateView'

export function QueryErrorView({ error, onRetry, subject }: { error: unknown; onRetry: () => void; subject: string }) {
  // 401 = stale initData; Telegram only re-signs it on relaunch, so retrying can't help.
  const expired = error instanceof ApiError && error.status === 401
  useMainButton(expired ? null : { text: 'Try again', onClick: onRetry })
  const code = error instanceof ApiError ? `Error ${error.status}` : 'No connection'
  return (
    <StateView
      image="see_no_evil_monkey"
      title="Alamak, something broke"
      body={
        expired
          ? 'Your session expired. Close PayMeLah and open it again from the chat.'
          : `We couldn't load ${subject} just now. Check your connection and try again.`
      }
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
