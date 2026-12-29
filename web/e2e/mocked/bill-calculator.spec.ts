import type { Page } from '@playwright/test'
import { addExpenseApi } from '../support/fixtures'
import { expect, openApp, test } from '../support/test'

const PATH = '/groups/12/expenses/new'

/** Service charge is the calculator sheet's second view. */
async function openSvcTax(page: Page, tax: 'GST' | 'tax') {
  await page.getByRole('button', { name: `Calculator, service charge & ${tax}` }).click()
  await page.getByRole('button', { name: `Add service charge & ${tax}` }).click()
}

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

    test('changing the service charge later starts from the amount before it', async ({ page }) => {
      await openApp(page, { path: PATH, theme, api: addExpenseApi() })
      const amount = page.getByLabel('Amount', { exact: true })
      const pill = page.getByRole('button', { name: 'Calculator, service charge & GST' })
      const add = page.getByRole('button', { name: 'Add service charge & GST' })
      await amount.fill('88')
      await pill.click()
      await add.click()
      await page.getByRole('button', { name: 'Use S$105.51' }).click()
      await expect(amount).toHaveValue('105.51')

      // Using the same total again changes nothing: the line and Undo stay
      await pill.click()
      await page.getByRole('button', { name: 'Use S$105.51' }).click()
      await expect(page.getByText('Incl. 10% service + 9% GST on S$88.00')).toBeVisible()

      await pill.click()
      await add.click()
      await expect(page.getByLabel('Subtotal before service & tax')).toHaveValue('88')
      await page.getByLabel('Service charge %').fill('0')
      await page.getByRole('button', { name: 'Use S$95.92' }).click()
      await expect(amount).toHaveValue('95.92')
      await page.getByRole('button', { name: 'Undo' }).click()
      await expect(amount).toHaveValue('88')

      // A new sum is a new subtotal
      await pill.click()
      await add.click()
      await page.getByRole('button', { name: 'Use S$95.92' }).click()
      await pill.click()
      for (const k of ['plus', '1']) await page.getByRole('button', { name: k, exact: true }).click()
      await add.click()
      await expect(page.getByLabel('Subtotal before service & tax')).toHaveValue('96.92')
    })

    test('service charge already in the total isn’t added again', async ({ page }) => {
      await openApp(page, { path: PATH, theme, api: addExpenseApi() })
      const pill = page.getByRole('button', { name: 'Calculator, service charge & GST' })
      const add = page.getByRole('button', { name: 'Add service charge & GST' })
      const subtotal = page.getByLabel('Subtotal before service & tax')
      const line = page.getByText('Incl. 10% service + 9% GST on S$100.00')

      // filled in from Split > Items
      await page.getByRole('button', { name: 'Split equally, change' }).click()
      await page.getByRole('radio', { name: 'Items' }).check({ force: true }) // sr-only radio inside its label chip
      await page.getByRole('button', { name: '+ Add item' }).click()
      await page.getByLabel('Price of Item 1').fill('100')
      await page.getByRole('group', { name: 'Who had Item 1' }).getByRole('button', { name: 'All' }).click()
      await page.getByRole('button', { name: 'Use S$119.90 (+ 10% service + 9% GST)' }).click()
      await page.getByTestId('main-button').click()
      await expect(line).toBeVisible()

      // the same currency picked again
      await page.getByRole('button', { name: 'Currency SGD, change' }).click()
      await page.getByRole('dialog').getByRole('button', { name: /SGD/ }).first().click()
      await expect(line).toBeVisible()

      // the last zero rubbed out: still S$119.90
      await pill.click()
      await page.getByRole('button', { name: 'backspace' }).click()
      await expect(page.getByTestId('calc-expression')).toHaveText('119.9')
      await add.click()
      await expect(subtotal).toHaveValue('100.00')
      await page.keyboard.press('Escape')

      await page.getByRole('button', { name: 'Undo' }).click()
      await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('')
    })

    test('Enter twice on Use still undoes to the amount from before', async ({ page }) => {
      await openApp(page, { path: PATH, theme, api: addExpenseApi() })
      const amount = page.getByLabel('Amount', { exact: true })
      await amount.fill('50')
      await page.getByRole('button', { name: 'Calculator, service charge & GST' }).click()
      await page.getByRole('button', { name: 'Add service charge & GST' }).click()
      await page.getByRole('button', { name: 'Use S$59.95' }).evaluate((b: HTMLButtonElement) => {
        b.click()
        setTimeout(() => b.click(), 30) // while the sheet slides away
      })
      await expect(page.getByRole('dialog')).toBeHidden()
      await expect(amount).toHaveValue('59.95')
      await page.getByRole('button', { name: 'Undo' }).click()
      await expect(amount).toHaveValue('50')
    })

    test('service & tax sheet: receipt lines, Undo, custom rates kept per currency', async ({ page }) => {
      await openApp(page, { path: PATH, theme, api: addExpenseApi() })
      await page.getByLabel('Amount').fill('88')
      await page.screenshot({ path: `test-results/svc-tax-closed-${theme}.png` })
      await openSvcTax(page, 'GST')
      const sheet = page.getByRole('dialog', { name: 'Service charge & GST' })
      await expect(sheet.getByLabel('Subtotal before service & tax')).toHaveValue('88')
      await expect(page.getByRole('button', { name: 'Save expense' })).toHaveCount(0) // no Save to mis-tap under the sheet
      await expect(sheet.getByLabel('Service charge %')).toHaveValue('10')
      await expect(sheet.getByLabel('GST %')).toHaveValue('9')
      await expect(sheet.getByText('+S$8.80')).toBeVisible()
      await expect(sheet.getByText('+S$8.71')).toBeVisible()
      await page.waitForTimeout(600) // sheet slide-in, for the screenshot only
      await page.screenshot({ path: `test-results/svc-tax-sheet-${theme}.png` })
      await sheet.getByLabel('GST %').fill('150')
      await expect(sheet.getByLabel('GST %')).toHaveAttribute('aria-invalid', 'true')
      await expect(sheet.getByText('Rates are numbers from 0 to 100, like 10 or 8.875.')).toBeVisible()
      await expect(sheet.getByRole('button', { name: 'Use', exact: true })).toBeDisabled()
      await sheet.getByLabel('GST %').fill('9')
      await sheet.getByRole('button', { name: 'Use S$105.51' }).click()
      await expect(page.getByLabel('Amount')).toHaveValue('105.51')
      await expect(page.getByText('Incl. 10% service + 9% GST on S$88.00')).toBeVisible()
      await page.waitForTimeout(400) // sheet slide-out, for the screenshot only
      await page.screenshot({ path: `test-results/svc-tax-applied-${theme}.png` })
      await page.getByRole('button', { name: 'Undo' }).click()
      await expect(page.getByLabel('Amount')).toHaveValue('88')

      // A subtotal changed inside the sheet: the line shows it, Undo brings back the amount from before
      await openSvcTax(page, 'GST')
      await sheet.getByLabel('Subtotal before service & tax').fill('80')
      await sheet.getByRole('button', { name: 'Use S$95.92' }).click()
      await expect(page.getByText('Incl. 10% service + 9% GST on S$80.00')).toBeVisible()
      await page.getByRole('button', { name: 'Undo' }).click()
      await expect(page.getByLabel('Amount')).toHaveValue('88')

      // 0% rates: nothing to add, and the button says so
      await openSvcTax(page, 'GST')
      await sheet.getByLabel('Service charge %').fill('')
      await sheet.getByLabel('GST %').fill('0')
      await expect(sheet.getByRole('button', { name: 'Add a rate' })).toBeDisabled()
      await page.keyboard.press('Escape')

      // Yen has no sen: the sheet's subtotal offers the two whole amounts
      await page.getByRole('button', { name: 'Currency SGD, change' }).click()
      await page.getByRole('dialog').getByRole('button', { name: /JPY/ }).first().click()
      await openSvcTax(page, 'tax')
      const jpy = page.getByRole('dialog', { name: 'Service charge & tax' })
      await jpy.getByLabel('Subtotal before service & tax').fill('333.33')
      await jpy.getByLabel('Subtotal before service & tax').blur()
      await jpy.getByRole('button', { name: '¥333' }).click()
      await jpy.getByLabel('Service charge %').fill('10')
      await expect(jpy.getByRole('button', { name: 'Use ¥366' })).toBeVisible() // ¥333 + ¥33.3 service, rounded to whole yen
      await page.keyboard.press('Escape')

      // Another currency: "tax", starts empty, any rates work, remembered for that currency
      await page.getByRole('button', { name: 'Currency JPY, change' }).click()
      await page.getByRole('dialog').getByRole('button', { name: /MYR/ }).first().click()
      await page.getByLabel('Amount').fill('100')
      await openSvcTax(page, 'tax')
      const myr = page.getByRole('dialog', { name: 'Service charge & tax' })
      await expect(myr.getByLabel('Service charge %')).toHaveValue('')
      await myr.getByLabel('Service charge %').fill('10')
      await myr.getByLabel('Tax %').fill('6')
      await myr.getByRole('button', { name: /Use RM\s?116\.60/ }).click()
      await expect(page.getByLabel('Amount')).toHaveValue('116.60')
      await page.reload()
      await page.getByRole('button', { name: 'Currency SGD, change' }).click()
      await page.getByRole('dialog').getByRole('button', { name: /MYR/ }).first().click()
      await openSvcTax(page, 'tax')
      await expect(page.getByRole('dialog', { name: 'Service charge & tax' }).getByLabel('Tax %')).toHaveValue('6')
    })
  })
}
