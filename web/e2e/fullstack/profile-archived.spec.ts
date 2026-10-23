import { expect, test } from '@playwright/test'
import { openRealApp, reseed } from '../support/seed.ts'

test.beforeAll(() => reseed())

test('archived list comes from the real API', async ({ page }) => {
  await openRealApp(page, { path: '/archived' })
  const japan = page.getByRole('listitem').filter({ hasText: 'Japan 2025' })
  await expect(japan.getByRole('button', { name: 'Restore to Home' })).toBeVisible()
  await expect(japan).toContainText('2 members · archived')
  const cny = page.getByRole('listitem').filter({ hasText: 'CNY Steamboat' })
  await expect(cny).toContainText('Only the owner (Mei) can restore this.')
  await expect(page.getByText('Bali Trip')).toHaveCount(0)
})

test('Home counts the archived groups; Profile shows the seeded user', async ({ page }) => {
  await openRealApp(page)
  await expect(page.getByTestId('archived-row')).toContainText('2')
  await page.getByRole('link', { name: 'Your profile' }).click()
  await expect(page.getByRole('heading', { name: 'Ash' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Preferred currency\s*SGD/ })).toBeVisible()
})
