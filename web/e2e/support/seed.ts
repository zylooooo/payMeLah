import { execSync } from 'node:child_process'
import type { Page } from '@playwright/test'
import { ASH, E2E_BOT_TOKEN, signInitData } from './initData.ts'

export function reseed(): void {
  execSync('docker compose -f ../docker-compose.test.yml exec -T api-test python -m tests.e2e_seed', {
    stdio: 'inherit',
  })
}

/** Open the real app (mock Telegram shell, real API) as a seeded user. */
export async function openRealApp(
  page: Page,
  opts: { path?: string; startParam?: string; theme?: 'light' | 'dark'; user?: typeof ASH } = {},
) {
  const initData = signInitData(opts.user ?? ASH, E2E_BOT_TOKEN)
  await page.addInitScript(
    ({ initData, theme, startParam }) =>
      Object.assign(window, { __PML_INIT_DATA__: initData, __PML_THEME__: theme, __PML_START_PARAM__: startParam }),
    { initData, theme: opts.theme ?? 'light', startParam: opts.startParam },
  )
  await page.goto(opts.path ?? '/')
}
