import { addExpenseApi } from '../support/fixtures'
import { expect, openApp, test } from '../support/test'

const PATH = '/groups/12/expenses/new'

for (const theme of ['light', 'dark'] as const) {
  test.describe(`Bill calculator (${theme})`, () => {
    test('keypad sheet fills the amount', async ({ page }) => {
      await openApp(page, { path: PATH, theme, api: addExpenseApi() })
      await expect(page.getByRole('button', { name: 'Save expense' })).toBeVisible()
      await page.getByRole('button', { name: 'Calculator' }).click()
      // the calculator owns the screen: no Save button under the keypad
      await expect(page.getByRole('button', { name: 'Save expense' })).toHaveCount(0)
      const keys = ['1', '2', '0', 'times', '1', 'point', '1', '9', '9']
      for (const k of keys) await page.getByRole('button', { name: k, exact: true }).click()
      await page.getByRole('button', { name: 'equals' }).click()
      await expect(page.getByTestId('calc-expression')).toHaveText('120×1.199 =')
      await page.getByRole('button', { name: 'Use S$143.88' }).click()
      await expect(page.getByLabel('Amount')).toHaveValue('143.88')
      await expect(page.getByRole('button', { name: 'Save expense' })).toBeVisible()
    })

    test('open keypad passes axe; first digit replaces the seeded amount', async ({ page }) => {
      await openApp(page, { path: PATH, theme, api: addExpenseApi() })
      await page.getByLabel('Amount').fill('88')
      await page.getByRole('button', { name: 'Calculator' }).click()
      for (const k of ['1', '2', 'percent']) await page.getByRole('button', { name: k, exact: true }).click()
      await expect(page.getByTestId('calc-expression')).toHaveText('12%')
      await expect(page.getByRole('button', { name: 'Use S$0.12' })).toBeEnabled()
      // sheet stays open so the auto axe fixture checks the keypad itself
    })

    test('desktop: click a key, type the rest, Enter works out the sum (not a re-press of the clicked key)', async ({ page }) => {
      await openApp(page, { path: PATH, theme, api: addExpenseApi() })
      await page.getByRole('button', { name: 'Calculator' }).click()
      await page.getByRole('button', { name: '7', exact: true }).click()
      await page.keyboard.type('+3')
      await page.keyboard.press('Enter')
      await expect(page.getByTestId('calc-expression')).toHaveText('7+3 =')
      await expect(page.getByRole('button', { name: 'Use S$10.00' })).toBeEnabled()
    })

    test('Exact: an unanswered "12,5" row holds Done and hides Spread instead of dropping that person', async ({ page }) => {
      await openApp(page, { path: PATH, theme, api: addExpenseApi() })
      await page.getByLabel('Amount').fill('52.50')
      await page.getByRole('button', { name: 'Split equally, change' }).click()
      await page.getByRole('radio', { name: 'Exact' }).check({ force: true })
      const rows = page.getByLabel(/^Amount for /)
      await rows.nth(0).fill('40')
      await rows.nth(1).fill('12,5')
      await expect(page.getByText(/Did you mean/)).toBeVisible()
      const main = page.getByTestId('main-button')
      await expect(main).toHaveText(/^Finish .+’s amount$/)
      await expect(main).toBeDisabled()
      await expect(page.getByRole('button', { name: /^Spread/ })).toHaveCount(0)
      await page.getByRole('button', { name: 'S$12.50' }).click()
      await expect(main).toBeEnabled()
    })

    test('ambiguous comma asks which amount was meant', async ({ page }) => {
      await openApp(page, { path: PATH, theme, api: addExpenseApi() })
      await page.getByLabel('Amount').fill('12,5')
      await expect(page.getByText(/Did you mean/)).toBeVisible()
      await expect(page.getByRole('button', { name: 'S$12.50' })).toBeVisible()
      await page.getByRole('button', { name: 'S$125.00' }).click()
      await expect(page.getByLabel('Amount')).toHaveValue('125.00')
      await page.getByLabel('Amount').fill('12,5')
      await expect(page.getByText(/Did you mean/)).toBeVisible() // shows after the typing pause
      // left open so the auto axe fixture checks the question in this theme
    })

    test('svc + GST fill and undo; absent in other currencies', async ({ page }) => {
      await openApp(page, { path: PATH, theme, api: addExpenseApi() })
      await page.getByLabel('Amount').fill('88')
      await page.getByRole('button', { name: '+10% svc +9% GST' }).click()
      await expect(page.getByLabel('Amount')).toHaveValue('105.51')
      await expect(page.getByText('S$88.00 + 10% svc + 9% GST')).toBeVisible()
      await page.getByRole('button', { name: 'Undo' }).click()
      await expect(page.getByLabel('Amount')).toHaveValue('88')
      await expect(page.getByRole('button', { name: '+10% svc +9% GST' })).toBeVisible()
      await page.getByRole('button', { name: 'Currency SGD, change' }).click()
      await page.getByRole('dialog').getByRole('button', { name: /IDR/ }).first().click()
      await expect(page.getByRole('button', { name: '+10% svc +9% GST' })).toHaveCount(0)
    })
  })
}
