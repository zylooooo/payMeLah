import { expect, openApp, test } from '../support/test'
import { apiError, expenseDetail, expensePage, groupDetail, me, paymentPage } from '../support/fixtures'

const api = (o: Record<string, unknown> = {}) => ({
  'GET /api/me': me(),
  'GET /api/expenses/7': expenseDetail(),
  'GET /api/groups/12': groupDetail(),
  'GET /api/groups/12/expenses': expensePage([]),
  'GET /api/groups/12/payments*': paymentPage([]),
  'DELETE /api/expenses/7': { status: 204, body: null },
  ...o,
})

// The dialog covers the mock header, so press the stand-in Back with a synthetic click.
const pressBack = (page: import('@playwright/test').Page) => page.getByTestId('back-button').dispatchEvent('click')

test('Back with the delete dialog open closes it and stays on the expense', async ({ page }) => {
  await openApp(page, { path: '/expenses/7', api: api() })
  await page.getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByRole('alertdialog')).toBeVisible()
  await pressBack(page)
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  await expect(page).toHaveURL(/\/expenses\/7$/)
})

test('Back while the delete is running does nothing', async ({ page }) => {
  await openApp(page, { path: '/expenses/7', api: api() })
  let release = () => {}
  const held = new Promise<void>((done) => (release = done))
  await page.route('**/api/expenses/7', async (route) => {
    if (route.request().method() === 'DELETE') await held
    return route.fallback()
  })
  await page.getByRole('button', { name: 'Delete' }).click()
  const dialog = page.getByRole('alertdialog')
  await dialog.getByRole('button', { name: 'Delete' }).click()
  await expect(dialog.getByRole('button', { name: 'Delete' })).toBeDisabled()
  await pressBack(page)
  await page.waitForTimeout(500) // give a wrong navigation time to happen
  await expect(dialog).toBeVisible()
  await expect(page).toHaveURL(/\/expenses\/7$/)
  release()
  await expect(page).toHaveURL(/\/groups\/12$/)
})

for (const theme of ['light', 'dark'] as const) {
  test.describe(`Delete expense (${theme})`, () => {
    test('confirm dialog copy, cancel does nothing (10)', async ({ page }) => {
      let deletes = 0
      page.on('request', (r) => { if (r.method() === 'DELETE') deletes++ })
      await openApp(page, { path: '/expenses/7', theme, api: api() })

      await page.getByRole('button', { name: 'Delete' }).click()
      const dialog = page.getByRole('alertdialog')
      await expect(dialog.getByText('Delete expense?')).toBeVisible()
      await expect(dialog.getByText('“Villa (3 nights)” will be removed and everyone’s balances recalculated. Can’t undo this one.')).toBeVisible()
      await page.screenshot({ path: `test-results/10-delete-confirm-${theme}.png` })

      await dialog.getByRole('button', { name: 'Cancel' }).click()
      await expect(dialog).toHaveCount(0)
      expect(deletes).toBe(0)
    })

    test('confirming deletes once and returns to the group', async ({ page }) => {
      let deletes = 0
      page.on('request', (r) => { if (r.method() === 'DELETE') deletes++ })
      await openApp(page, { path: '/expenses/7', theme, api: api() })

      await page.getByRole('button', { name: 'Delete' }).click()
      await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).dblclick()

      await expect(page).toHaveURL(/\/groups\/12$/)
      expect(deletes).toBe(1)
    })

    test('warns when a payment may already cover it', async ({ page }) => {
      await openApp(page, { path: '/expenses/7', theme, api: api({ 'GET /api/expenses/7': expenseDetail({ may_be_settled: true }) }) })
      await page.getByRole('button', { name: 'Delete' }).click()
      await expect(page.getByRole('alertdialog').getByText(/Heads up: someone may have already paid this back/)).toBeVisible()
    })

    test('someone else already deleted it: treat as gone', async ({ page }) => {
      await openApp(page, { path: '/expenses/7', theme, api: api({ 'DELETE /api/expenses/7': apiError(404, 'not_found') }) })
      await page.getByRole('button', { name: 'Delete' }).click()
      await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
      await expect(page).toHaveURL(/\/groups\/12$/)
    })

    test('server error keeps the dialog open with a retry hint', async ({ page }) => {
      await openApp(page, { path: '/expenses/7', theme, api: api({ 'DELETE /api/expenses/7': apiError(500, 'internal', 'Internal error') }) })
      await page.getByRole('button', { name: 'Delete' }).click()
      await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()
      await expect(page.getByRole('alertdialog').getByRole('alert')).toHaveText('Couldn’t delete that. Try again?')
      await expect(page).toHaveURL(/\/expenses\/7$/)
    })
  })
}
