import { expect, test } from '@playwright/test'
import { openRealApp, reseed } from '../support/seed.ts'

test.beforeAll(() => reseed())

test('add an expense in Bali Trip, see my share in the feed, then edit it', async ({ page }) => {
  await openRealApp(page)
  await page.getByTestId('group-card').filter({ hasText: 'Bali Trip' }).click()
  const main = page.getByTestId('main-button')
  await expect(main).toHaveText('Add expense')
  await main.click()

  await expect(page.getByRole('heading', { name: 'Add expense' })).toBeVisible()
  await page.getByLabel('Amount').fill('32.40')
  await page.getByLabel('What was it for?').fill('Grab to airport')
  await page.locator('label').filter({ hasText: /^Transport$/ }).click() // tap the chip, like a user
  await expect(page.getByRole('radio', { name: 'Transport' })).toBeChecked()
  await expect(page.getByText('S$10.80 each', { exact: true })).toBeVisible()
  await main.click()

  // Back on Group home: I paid 32.40 for three, so I lent 21.60.
  await expect(page).toHaveURL(/\/groups\/\d+$/)
  const row = page.getByTestId('expense-row').filter({ hasText: 'Grab to airport' })
  await expect(row.getByText('you lent')).toBeVisible()
  await expect(row.getByText('S$21.60')).toBeVisible()

  // Edit: 30.00 for three → I lent 20.00.
  await row.click()
  await page.getByRole('link', { name: 'Edit' }).click()
  await expect(page.getByLabel('Amount')).toHaveValue('32.40')
  await page.getByLabel('Amount').fill('30')
  await expect(main).toHaveText('Save changes')
  await main.click()
  await expect(page).toHaveURL(/\/expenses\/\d+$/)
  await page.getByTestId('back-button').click()
  await expect(
    page.getByTestId('expense-row').filter({ hasText: 'Grab to airport' }).getByText('S$20.00'),
  ).toBeVisible()
})
