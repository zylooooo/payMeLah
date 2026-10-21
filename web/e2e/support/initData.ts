import { createHmac } from 'node:crypto'

export const E2E_BOT_TOKEN = '123456:e2e-test-token'
export const ASH = { id: 1001, first_name: 'Ash', username: 'ash' }

/** Signs initData exactly like Telegram (mirror of src/tests/api_helpers.sign_init_data).
 * Includes an empty `signature` field: the mock SDK's initData schema requires the key to be
 * present, and the backend's data-check-string covers every field except `hash` (see
 * src/api/auth.py validate_init_data), so it must be signed over too. */
export function signInitData(
  user: { id: number; first_name: string; username?: string },
  botToken: string,
  authDate = Math.floor(Date.now() / 1000),
): string {
  const fields: Record<string, string> = {
    auth_date: String(authDate),
    signature: '',
    user: JSON.stringify(user),
  }
  const dcs = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join('\n')
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest()
  const hash = createHmac('sha256', secret).update(dcs).digest('hex')
  return new URLSearchParams({ ...fields, hash }).toString()
}
