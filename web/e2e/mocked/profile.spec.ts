import { currenciesOut, me } from '../support/fixtures'
import { expect, openApp, test } from '../support/test'
import { compareShot, expectToneColours, mangoOnWhite } from '../support/theme'

const ASH = me({ first_name: 'Ash', last_name: 'Loo', username: 'ashloo', display_name: 'Ash Loo' })

/** Mock openLink() calls window.open; record instead of opening tabs. */
async function recordOpens(page: import('@playwright/test').Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __opened: string[] }
    w.__opened = []
    window.open = ((u?: string | URL) => {
      w.__opened.push(String(u))
      return null
    }) as typeof window.open
  })
  return () => page.evaluate(() => (window as unknown as { __opened: string[] }).__opened)
}

for (const theme of ['light', 'dark'] as const) {
  test.describe(`profile ${theme}`, () => {
    test('shows Telegram identity, bot shortcuts and credits', async ({ page }) => {
      await openApp(page, { path: '/profile', theme, api: { 'GET /api/me': ASH } })
      await expect(page.getByRole('heading', { name: 'Ash Loo' })).toBeVisible()
      await expect(page.getByText('@ashloo · from your Telegram account')).toBeVisible()
      await expect(page.getByText('Prefer typing?')).toBeVisible()
      await expect(page.getByText('Everything here also works with /addexpense, /balances and friends.')).toBeVisible()
      await expect(page.getByText('PayMeLah v1.0 · made in SG')).toBeVisible()
      await page.getByRole('button', { name: 'About & credits' }).click()
      await expect(page.getByRole('link', { name: 'Solar by 480 Design' })).toBeVisible()
      await expect(page.getByRole('link', { name: 'Microsoft Fluent Emoji' })).toBeVisible()
      await expect(page.getByRole('link', { name: 'Exchange Rate API' })).toHaveAttribute('href', 'https://www.exchangerate-api.com')
      await expect(page.getByTestId('back-button')).toBeVisible()
      await expect(page.getByTestId('main-button')).toHaveCount(0)

      await expectToneColours(page, theme, ['brand-text'])
      if (theme === 'light') expect(await mangoOnWhite(page)).toEqual([])
      else await compareShot(page, '26D-profile')
    })

    test('bot shortcuts and credit links open through openLink', async ({ page }) => {
      await openApp(page, { path: '/profile', theme, api: { 'GET /api/me': ASH } })
      const opened = await recordOpens(page)
      await page.getByRole('button', { name: 'Open the chat bot' }).click()
      await page.getByRole('button', { name: 'Commands & help' }).click()
      await page.getByRole('button', { name: 'About & credits' }).click()
      await page.getByRole('link', { name: 'CC BY 4.0' }).click()
      expect(await opened()).toEqual([
        'https://t.me/payMeLahzDevBot',
        'https://t.me/payMeLahzDevBot?start=help',
        'https://creativecommons.org/licenses/by/4.0/',
      ])
      await expect(page).toHaveURL(/\/profile$/) // the Mini App didn't navigate away
    })

    test('no username', async ({ page }) => {
      await openApp(page, { path: '/profile', theme, api: { 'GET /api/me': me({ username: null }) } })
      await expect(page.getByText('From your Telegram account')).toBeVisible()
      await expect(page.getByText(/@(null|undefined)/)).toHaveCount(0)
    })

    test('long names', async ({ page }) => {
      await openApp(page, { path: '/profile', theme, api: { 'GET /api/me': me({ display_name: 'A'.repeat(255) }) } })
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    })

    test('error', async ({ page }) => {
      await openApp(page, {
        path: '/profile',
        theme,
        api: { 'GET /api/me': { status: 500, body: { error: { code: 'internal', message: 'x', details: null } } } },
      })
      await expect(page.getByRole('heading', { name: 'Alamak, something broke' })).toBeVisible()
    })

    test('simplify switch saves and reflects the server', async ({ page }) => {
      await openApp(page, {
        path: '/profile',
        theme,
        api: { 'GET /api/me': ASH, 'PATCH /api/me': { ...ASH, simplify_debts: false } },
      })
      const sw = page.getByRole('switch', { name: 'Simplify debts by default' })
      await expect(sw).toBeChecked()
      await expect(page.getByText('Used when a group hasn’t picked its own setting.')).toBeVisible()
      const req = page.waitForRequest((r) => r.method() === 'PATCH' && r.url().endsWith('/api/me'))
      await sw.click()
      expect((await req).postDataJSON()).toEqual({ simplify_debts: false })
      await expect(sw).not.toBeChecked()
    })

    test('preferred currency uses the currency picker', async ({ page }) => {
      await openApp(page, {
        path: '/profile',
        theme,
        api: {
          'GET /api/me': ASH,
          'GET /api/currencies': currenciesOut({ recent: [] }), // no group_id: the API returns no "Recent"
          'PATCH /api/me': { ...ASH, preferred_currency: 'MYR' },
        },
      })
      await page.getByRole('button', { name: /Preferred currency\s*SGD/ }).click()
      const req = page.waitForRequest((r) => r.method() === 'PATCH' && r.url().endsWith('/api/me'))
      await page.getByText('MYR', { exact: true }).click()
      expect((await req).postDataJSON()).toEqual({ preferred_currency: 'MYR' })
      await expect(page.getByRole('button', { name: /Preferred currency\s*MYR/ })).toBeVisible()
    })

    test('failed save reverts and says so', async ({ page }) => {
      await openApp(page, {
        path: '/profile',
        theme,
        api: {
          'GET /api/me': ASH,
          'PATCH /api/me': { status: 500, body: { error: { code: 'internal', message: 'x', details: null } } },
        },
      })
      const sw = page.getByRole('switch', { name: 'Simplify debts by default' })
      await sw.click()
      await expect(page.getByRole('alert')).toHaveText('Couldn’t save that. Try again?')
      await expect(sw).toBeChecked()
    })
  })
}

test('Appearance overrides the Telegram theme on this device; Auto hands it back', async ({ page }) => {
  await openApp(page, { path: '/profile', theme: 'light', api: { 'GET /api/me': ASH } })
  const html = page.locator('html')
  const appearance = page.getByRole('radiogroup', { name: 'Appearance' })
  await expect(appearance.getByRole('radio', { name: 'Auto' })).toHaveAttribute('aria-checked', 'true')
  await expect(html).toHaveAttribute('data-theme', 'light')

  await appearance.getByRole('radio', { name: 'Dark' }).click()
  await expect(html).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(24, 24, 24)') // forced palette beats Telegram's light vars

  await page.reload()
  await expect(html).toHaveAttribute('data-theme', 'dark')
  await expect(page.getByRole('radio', { name: 'Dark' })).toHaveAttribute('aria-checked', 'true')

  await page.getByRole('radio', { name: 'Auto' }).click()
  await expect(html).toHaveAttribute('data-theme', 'light')
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(241, 241, 244)')
})
