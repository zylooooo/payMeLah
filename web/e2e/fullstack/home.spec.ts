import { expect, test } from '@playwright/test'
import { signInitData } from '../support/initData.ts'
import { openRealApp, reseed } from '../support/seed.ts'

test.beforeAll(() => reseed())

test('Home shows seeded groups with real balances and activity', async ({ page }) => {
  await openRealApp(page)
  await expect(page.getByText('Hey Ash,')).toBeVisible()

  const bali = page.getByTestId('group-card').filter({ hasText: 'Bali Trip' })
  await expect(bali).toContainText('3 members')
  await expect(bali.getByTestId('amount')).toContainText("you're owed")
  await expect(bali.getByTestId('amount')).toContainText('S$60.00')

  const flat = page.getByTestId('group-card').filter({ hasText: 'Flat 12-34' })
  await expect(flat.getByTestId('amount')).toContainText('you owe')
  await expect(flat.getByTestId('amount')).toContainText('S$18.20')

  // Home previews five rows; the seed may push these onto the Activity page.
  const more = page.getByTestId('activity-see-all')
  if (await more.isVisible()) await more.click()
  await expect(page.getByTestId('activity-row').filter({ hasText: 'PUB bill' })).toContainText('you borrowed')
  await expect(page.getByTestId('activity-row').filter({ hasText: 'Chicken rice & kopi' })).toContainText('you lent')
})

test('initData signed by another bot is rejected by the real API', async ({ page }) => {
  // Well-formed (so the SDK parses it) but signed with the wrong token.
  const forged = signInitData({ id: 1002, first_name: 'Mei' }, '999:not-our-bot')
  await page.addInitScript((raw) => Object.assign(window, { __PML_INIT_DATA__: raw }), forged)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Alamak, something broke' })).toBeVisible()
  await expect(page.getByText(/Error 401/)).toBeVisible()
})
