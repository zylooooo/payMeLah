import { a11yViolations } from '../support/a11y'
import { SCREENS } from '../support/screens'
import { expect, openApp, test } from '../support/test'

for (const appearance of ['light', 'dark'] as const)
  for (const [name, path, api, content] of SCREENS)
    test(`forced ${appearance}: ${name} is readable`, async ({ page }) => {
      await page.addInitScript((a) => localStorage.setItem('pml-appearance', a), appearance)
      // The snow canvas sits behind the page, and axe can't judge text over a canvas.
      await page.route('**/src/lib/features.ts*', (r) => r.fulfill({ contentType: 'text/javascript', body: 'export const SNOW_ENABLED = false' }))
      await openApp(page, { path, api })
      await expect(content(page)).toBeVisible()
      await expect(page.locator('html')).toHaveAttribute('data-appearance', appearance)
      expect(await a11yViolations(page)).toEqual([])
    })
