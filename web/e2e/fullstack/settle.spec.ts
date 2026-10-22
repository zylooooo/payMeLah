import { expect, test } from '@playwright/test'
import { openRealApp, reseed } from '../support/seed.ts'

test.beforeAll(() => reseed())

test('balances → settle up → all settled (real API)', async ({ page }) => {
  await openRealApp(page)
  await page.getByTestId('group-card').filter({ hasText: 'Flat 12-34' }).click()
  await page.getByRole('link', { name: 'Balances' }).click()

  const mei = page.getByRole('listitem').filter({ hasText: 'Mei' })
  await expect(mei.getByText('you owe')).toBeVisible()
  await expect(mei.getByText('S$18.20', { exact: true })).toBeVisible()
  await mei.getByRole('link', { name: 'Settle up with Mei' }).click()

  await expect(page.getByRole('radio', { name: /^Mei/ })).toBeChecked()
  await expect(page.getByTestId('main-button')).toHaveText('Record S$18.20 payment')
  await page.getByTestId('main-button').click()

  await expect(page.getByRole('heading', { name: 'Paid up, shiok!' })).toBeVisible()
  await expect(page.getByText('You paid Mei S$18.20.')).toBeVisible()
  await expect(page.getByText('Flat 12-34 is all square for you now.')).toBeVisible()

  await page.getByTestId('main-button').click() // Back to Flat 12-34
  await expect(page.getByTestId('payment-row').filter({ hasText: 'You paid Mei' })).toBeVisible()

  await page.reload() // fresh load: no react-query cache to lean on (init script re-runs on reload)
  await expect(page.getByTestId('payment-row').filter({ hasText: 'You paid Mei' })).toBeVisible()
  await page.getByRole('link', { name: 'Balances' }).click()
  await expect(page.getByRole('heading', { name: 'Steady lah, all square!' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Steady lah, all square!' })).toBeVisible()
})

test('undo puts the debt back (real API)', async ({ page }) => {
  reseed()
  await openRealApp(page, { path: '/' })
  await page.getByTestId('group-card').filter({ hasText: 'Flat 12-34' }).click()
  await page.getByRole('link', { name: 'Settle up' }).click()
  await page.getByTestId('main-button').click()
  await expect(page.getByRole('heading', { name: 'Paid up, shiok!' })).toBeVisible()
  await page.getByTestId('secondary-button').click()
  await expect(page.getByTestId('main-button')).toHaveText('Record S$18.20 payment')
  await expect(page.getByTestId('main-button')).toHaveText('Record S$18.20 payment')

  await page.goto('/') // fresh load from the server
  await page.getByTestId('group-card').filter({ hasText: 'Flat 12-34' }).click()
  await expect(page.getByTestId('expense-row').first()).toBeVisible()
  await expect(page.getByTestId('payment-row').filter({ hasText: 'You paid Mei' })).toHaveCount(0)
  await page.getByRole('link', { name: 'Balances' }).click()
  const mei = page.getByRole('listitem').filter({ hasText: 'Mei' })
  await expect(mei.getByText('you owe')).toBeVisible()
  await expect(mei.getByText('S$18.20', { exact: true })).toBeVisible()
})
