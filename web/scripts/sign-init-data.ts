// Usage (from web/): node --env-file=../.env scripts/sign-init-data.ts [user_id] [first_name]
// Reads BOT_API_TOKEN from the env (never argv, so it stays out of shell history).
// Paste the output into web/.env.mock.local as VITE_MOCK_INIT_DATA=... (gitignored). Valid 24h.
import { signInitData } from '../e2e/support/initData.ts'

const token = process.env.BOT_API_TOKEN
const [id = '1001', name = 'Dev'] = process.argv.slice(2)
if (!token) {
  console.error('BOT_API_TOKEN not set. usage: node --env-file=../.env scripts/sign-init-data.ts [user_id] [first_name]')
  process.exit(1)
}
console.log(signInitData({ id: Number(id), first_name: name }, token))
