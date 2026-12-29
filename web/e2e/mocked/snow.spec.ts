import type { Page } from '@playwright/test'
import { homeApi } from '../support/fixtures'
import { expect, openApp, test } from '../support/test'

// Turn the code toggle on for these tests only, whatever lib/features.ts says.
test.beforeEach(({ page }) =>
  page.route('**/src/lib/features.ts*', (r) => r.fulfill({ contentType: 'text/javascript', body: 'export const SNOW_ENABLED = true' })),
)

/** Share of the snow canvas that has something painted on it. */
const painted = (page: Page) =>
  page.locator('canvas').evaluate((el: HTMLCanvasElement) => {
    const { data } = el.getContext('2d')!.getImageData(0, 0, el.width, el.height)
    return data.filter((v, i) => i % 4 === 3 && v > 0).length
  })

for (const theme of ['light', 'dark'] as const) {
  test(`snow falls behind a usable screen: ${theme}`, async ({ page }) => {
    await openApp(page, { theme, api: homeApi() })
    await expect.poll(() => painted(page)).toBeGreaterThan(50)
    await page.getByTestId('group-card').filter({ hasText: 'Bali Trip' }).click({ trial: true })
  })
}

test('no snow under reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openApp(page, { api: homeApi() })
  await expect(page.getByText('Hey Ash,')).toBeVisible()
  await page.waitForTimeout(1000)
  expect(await painted(page)).toBe(0)
})

test('the app works when the snow file fails to load', async ({ page }) => {
  await page.route('**/src/components/Snow.tsx*', (r) => r.abort())
  await openApp(page, { api: homeApi() })
  await expect(page.getByText('Hey Ash,')).toBeVisible()
  await expect(page.locator('canvas')).toHaveCount(0)
})
