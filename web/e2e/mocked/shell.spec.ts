import { homeApi } from '../support/fixtures'
import { expect, openApp, test } from '../support/test'

for (const theme of ['light', 'dark'] as const) {
  test.describe(theme, () => {
    test('sets data-theme from the Telegram theme', async ({ page }) => {
      await openApp(page, { theme, api: homeApi() })
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    })

    test('unknown start_param lands on Home, no back button', async ({ page }) => {
      await openApp(page, { theme, startParam: 'debug', api: homeApi() })
      await expect(page).toHaveURL(/\/$/)
      await expect(page.getByTestId('back-button')).toHaveCount(0)
    })

    test('unknown path redirects to Home', async ({ page }) => {
      await openApp(page, { theme, path: '/nowhere', api: homeApi() })
      await expect(page).toHaveURL(/\/$/)
    })
  })
}
