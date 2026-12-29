import { addExpenseApi, homeApi } from '../support/fixtures'
import { expect, openApp, test } from '../support/test'

const PATH = '/groups/12/expenses/new'
const CREATED = { 'POST /api/groups/12/expenses': { status: 201, body: { id: 99, group_id: 12 } } }
const isPost = (r: { method(): string; url(): string }) => r.method() === 'POST' && r.url().endsWith('/api/groups/12/expenses')

for (const theme of ['light', 'dark'] as const) {
  test.describe(`Itemised split (${theme})`, () => {
    test('deep link n12 (bot "Itemise in app") opens Add expense in that group', async ({ page }) => {
      await openApp(page, { startParam: 'n12', theme, api: { ...homeApi(), ...addExpenseApi() } })
      await expect(page).toHaveURL(/\/groups\/12\/expenses\/new$/)
      await expect(page.getByLabel('Amount')).toBeVisible()
    })

    test('same-named items get distinct labels; Remove moves focus to the next item', async ({ page }) => {
      await openApp(page, { path: PATH, theme, api: addExpenseApi() })
      await page.getByRole('button', { name: 'Split equally, change' }).click()
      await page.getByRole('radio', { name: 'Items' }).check({ force: true })
      for (const n of [1, 2, 3]) {
        await page.getByRole('button', { name: '+ Add item' }).click()
        await page.getByLabel(`Name of item ${n}`).fill(n === 3 ? 'Fries' : 'Coke')
      }
      await expect(page.getByRole('button', { name: 'Remove Coke (item 1)' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Remove Fries' })).toBeVisible()
      await page.getByRole('button', { name: 'Remove Coke (item 1)' }).click()
      await expect(page.getByLabel('Name of item 1')).toBeFocused() // the other Coke, now first
      await expect(page.getByRole('button', { name: 'Remove Coke' })).toBeVisible() // unique again
      await page.getByRole('button', { name: 'Remove Fries' }).click()
      await expect(page.getByLabel('Name of item 1')).toBeFocused() // last item gone → the one before
      await page.getByRole('button', { name: 'Remove Coke' }).click()
      await expect(page.getByRole('button', { name: '+ Add item' })).toBeFocused()
    })

    test('items → total from the fill → saves as an exact split', async ({ page }) => {
      await openApp(page, { path: PATH, theme, api: addExpenseApi(CREATED) })
      await page.getByRole('button', { name: 'Split equally, change' }).click()
      await page.getByRole('radio', { name: 'Items' }).check({ force: true }) // sr-only radio inside its label chip
      const main = page.getByTestId('main-button')
      await expect(main).toHaveText('Add the first item')

      await page.getByRole('button', { name: '+ Add item' }).click()
      await page.getByLabel('Name of item 1').fill('Chilli crab')
      await page.getByLabel('Price of Chilli crab').fill('68')
      await page.getByRole('group', { name: 'Who had Chilli crab' }).getByRole('button', { name: 'All' }).click()
      await page.getByRole('button', { name: '+ Add item' }).click()
      await page.getByLabel('Name of item 2').fill('Fried rice')
      await page.getByLabel('Price of Fried rice').fill('18')
      await expect(main).toHaveText('Tag someone on Fried rice')
      await page.getByRole('group', { name: 'Who had Fried rice' }).getByRole('button', { name: 'You' }).click()
      await expect(main).toHaveText('Enter the bill total')
      await page.getByRole('button', { name: 'Use S$103.11 (+ 10% service + 9% GST)' }).click()
      await expect(page.getByRole('status').filter({ hasText: /\S/ })).toContainText('4 people · S$103.11 covered')
      await expect(page.getByText('matches 10% service + 9% GST')).toBeVisible()
      await page.screenshot({ path: `test-results/items-split-${theme}.png`, fullPage: true })

      await main.click() // Done
      await expect(page.getByRole('button', { name: 'Split by items, change' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Between 4 people' })).toBeVisible()
      const posted = page.waitForRequest(isPost)
      await main.click() // Save
      expect((await posted).postDataJSON()).toMatchObject({
        amount: '103.11', split_type: 'exact',
        participants: [
          { user_id: 1001, value: '41.97' }, { user_id: 1002, value: '20.38' },
          { user_id: 1003, value: '20.38' }, { user_id: 1004, value: '20.38' },
        ],
      })
    })

    test('exact: spread the leftover as tax & service', async ({ page }) => {
      await openApp(page, { path: PATH, theme, api: addExpenseApi() })
      await page.getByLabel('Amount').fill('105.51')
      await page.getByRole('button', { name: 'Split equally, change' }).click()
      await page.getByRole('radio', { name: 'Exact' }).check({ force: true })
      await page.getByLabel('Amount for You').fill('50')
      await page.getByLabel('Amount for Mei Ling').fill('38')
      await expect(page.getByText('+19.9% · matches 10% service + 9% GST')).toBeVisible()
      await page.getByRole('button', { name: 'Spread S$17.51 as tax & service' }).click()
      await expect(page.getByLabel('Amount for You')).toHaveValue('59.95')
      await expect(page.getByLabel('Amount for Mei Ling')).toHaveValue('45.56')
      await expect(page.getByRole('status').filter({ hasText: /\S/ })).toContainText('2 people · S$105.51 covered')
    })
  })
}
