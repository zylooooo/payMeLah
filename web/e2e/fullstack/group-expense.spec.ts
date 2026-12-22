import { expect, test } from '@playwright/test'
import { openRealApp, reseed } from '../support/seed.ts'

const RAJ = { id: 1003, first_name: 'Raj', username: 'raj' } // as in src/tests/e2e_seed.py

test.beforeAll(() => reseed()) // the journey deletes "Sunscreen"; reseeding keeps it repeatable

test('open group → open expenses → delete my solo expense', async ({ page }) => {
  await openRealApp(page)

  await page.getByTestId('group-card').filter({ hasText: 'Bali Trip' }).click()
  await expect(page).toHaveURL(/\/groups\/\d+$/)
  await expect(page.getByText('You’re owed')).toBeVisible()
  await expect(page.getByText('2 people owe you · SGD')).toBeVisible()

  await page.getByTestId('expense-row').filter({ hasText: 'Chicken rice & kopi' }).click()
  await expect(page).toHaveURL(/\/expenses\/\d+$/)
  await expect(page.getByText('paid the full bill')).toBeVisible()
  await expect(page.getByText('Split equally · 3 people')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Edit' })).toBeVisible()
  await page.getByTestId('back-button').click()

  // Ash owns Bali Trip, so can delete an expense Mei added.
  await page.getByTestId('expense-row').filter({ hasText: 'Beach club' }).click()
  await expect(page.getByRole('button', { name: 'Delete' })).toBeVisible()
  await page.getByTestId('back-button').click()

  await page.getByTestId('expense-row').filter({ hasText: 'Sunscreen' }).click()
  await page.getByRole('button', { name: 'Delete' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click()

  await expect(page).toHaveURL(/\/groups\/\d+$/)
  await expect(page.getByTestId('expense-row').filter({ hasText: 'Sunscreen' })).toHaveCount(0)
  await expect(page.getByText('2 people owe you · SGD')).toBeVisible()
})

test('a plain member can’t change someone else’s expense', async ({ page }) => {
  await openRealApp(page, { user: RAJ })
  await page.getByTestId('group-card').filter({ hasText: 'Bali Trip' }).click()
  await page.getByTestId('expense-row').filter({ hasText: 'Beach club' }).click()
  await expect(page.getByText('Only Mei (who added this) or a group admin can edit or delete it.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Delete' })).toHaveCount(0)
})
