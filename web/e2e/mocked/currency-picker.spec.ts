import { addExpenseApi } from '../support/fixtures'
import { expect, openApp, test } from '../support/test'

for (const theme of ['light', 'dark'] as const) {
  test.describe(`Currency picker (${theme})`, () => {
    test('group default, recent with rates; picking IDR re-prices the split (31)', async ({ page }) => {
      await openApp(page, { path: '/groups/12/expenses/new', theme, api: addExpenseApi() })
      await page.getByRole('button', { name: 'Currency SGD, change' }).click()
      const sheet = page.getByRole('dialog')
      await expect(sheet.getByText('Currency', { exact: true })).toBeVisible()
      await expect(sheet.getByPlaceholder('Search 7 currencies')).toBeVisible()
      await expect(sheet.getByText('Group default')).toBeVisible()
      await expect(sheet.getByText('1 SGD ≈ 11,765 IDR')).toBeVisible()
      await expect(sheet.getByText('1 SGD ≈ 109.5 JPY')).toBeVisible()
      await page.screenshot({ path: `test-results/31-currency-picker-${theme}.png` })
      await sheet.getByRole('button', { name: /IDR/ }).first().click()
      await expect(sheet).toBeHidden()
      await expect(page.getByRole('button', { name: 'Currency IDR, change' })).toBeVisible()
      await page.getByLabel('Amount').fill('84')
      await expect(page.getByText('Split 4 ways ≈ Rp21 each') /* literal, as expense-detail.spec does: Node's ICU gives IDR 2 dp, Chromium 0 */).toBeVisible()
    })

    test('search by name; no match', async ({ page }) => {
      await openApp(page, { path: '/groups/12/expenses/new', theme, api: addExpenseApi() })
      await page.getByRole('button', { name: 'Currency SGD, change' }).click()
      const sheet = page.getByRole('dialog')
      await sheet.getByRole('searchbox', { name: 'Search currencies' }).fill('yen')
      await expect(sheet.getByRole('button', { name: /JPY/ })).toHaveCount(1)
      await sheet.getByRole('searchbox', { name: 'Search currencies' }).fill('zzz')
      await expect(sheet.getByText('No currency matches “zzz”.')).toBeVisible()
    })
  })
}
