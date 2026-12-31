import { expect, test } from '@playwright/test'
import { openRealApp, reseed } from '../support/seed.ts'

test.beforeAll(() => reseed())

test('the category chart opens the bills behind it (real API)', async ({ page }) => {
  await openRealApp(page)
  await page.getByTestId('group-card').filter({ hasText: 'Bali Trip' }).click()
  await page.getByRole('link', { name: 'Balances' }).click()

  await page.getByRole('button', { name: /Food & Drink/ }).click()
  const food = page.getByRole('dialog', { name: 'Food & Drink' })
  await expect(food).toContainText('S$90.00')
  await expect(food).toContainText('your share S$30.00')
  await expect(food.getByTestId('category-bill')).toHaveText([/Chicken rice & kopi\s*S\$90\.00\s*You paid/])
  await expect(food.getByText('Rounding')).toHaveCount(0)
  await food.getByRole('button', { name: 'Close' }).click()

  // Ash isn't in Beach club: it's the group's spend, but not his.
  await page.getByRole('button', { name: /Entertainment/ }).click()
  await expect(page.getByRole('dialog', { name: 'Entertainment' })).toContainText('your share S$0.00')
  await page.getByRole('button', { name: 'Close' }).click()
  await page.getByRole('radio', { name: 'You' }).click()
  await expect(page.getByRole('button', { name: /Entertainment/ })).toHaveCount(0)
  await page.getByRole('button', { name: /Food & Drink/ }).click()
  await expect(food.getByTestId('category-bill')).toHaveText([/Chicken rice & kopi\s*S\$30\.00.*of S\$90\.00/])
})
