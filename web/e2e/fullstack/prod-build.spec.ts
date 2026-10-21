import { expect, test } from '@playwright/test'
import { ASH, E2E_BOT_TOKEN, signInitData } from '../support/initData.ts'
import { reseed } from '../support/seed.ts'

// The production artifact exactly as prod serves it: built SPA from FastAPI (api-test on :8001),
// under the real CSP. Not the Vite dev server and not mock mode, so this is a "real" Telegram
// launch: launch params in the URL hash plus a TelegramWebviewProxy stand-in for the native side.
const PROD_URL = 'http://localhost:8001/'

test.beforeAll(() => reseed())

test('built app loads under the production CSP with no violations', async ({ page }) => {
  const errors: string[] = []
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  page.on('pageerror', (e) => errors.push(e.message))

  await page.addInitScript(() => {
    const w = window as unknown as {
      __csp: string[]
      Telegram?: { WebView?: { receiveEvent?: (name: string, data?: unknown) => void } }
      TelegramWebviewProxy: { postEvent: (name: string, data?: string) => void }
    }
    w.__csp = []
    document.addEventListener('securitypolicyviolation', (e) =>
      w.__csp.push(`${e.violatedDirective} ${e.blockedURI}`),
    )
    const reply = (name: string, data: unknown) =>
      setTimeout(() => w.Telegram?.WebView?.receiveEvent?.(name, data))
    const noInsets = { top: 0, bottom: 0, left: 0, right: 0 }
    w.TelegramWebviewProxy = {
      postEvent(name) {
        if (name === 'web_app_request_viewport')
          reply('viewport_changed', {
            height: innerHeight, width: innerWidth, is_expanded: true, is_state_stable: true,
          })
        if (name === 'web_app_request_safe_area') reply('safe_area_changed', noInsets)
        if (name === 'web_app_request_content_safe_area') reply('content_safe_area_changed', noInsets)
      },
    }
  })

  const launch = new URLSearchParams({
    tgWebAppData: signInitData(ASH, E2E_BOT_TOKEN),
    tgWebAppVersion: '8.0',
    tgWebAppPlatform: 'weba',
    tgWebAppThemeParams: JSON.stringify({ bg_color: '#ffffff', text_color: '#0f0f0f' }),
  })
  const response = await page.goto(`${PROD_URL}#${launch}`)
  expect(response?.headers()['content-security-policy']).toContain("script-src 'self'")

  await expect(page.getByRole('heading', { name: /Hey Ash,/ })).toBeVisible()
  await expect(page.getByTestId('group-card').first()).toBeVisible()

  // Telegram Web pushes custom CSS; the SDK must ignore it (acceptCustomStyles: false)
  // rather than inject an inline <style> that style-src 'self' blocks.
  await page.evaluate(() =>
    (window as unknown as { Telegram: { WebView: { receiveEvent: (n: string, d: string) => void } } })
      .Telegram.WebView.receiveEvent('set_custom_style', '<style>body{color:red}</style>'),
  )
  await expect(page.locator('#telegram-custom-styles')).toHaveCount(0)

  expect(await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp)).toEqual([])
  expect(errors).toEqual([])
})
