import { addExpenseApi } from '../support/fixtures'
import { expect, openApp, test } from '../support/test'
import { compareShot, expectToneColours, mangoOnWhite } from '../support/theme'

const PATH = '/groups/12/expenses/new'
const CREATED = { 'POST /api/groups/12/expenses': { status: 201, body: { id: 99, group_id: 12 } } }

for (const theme of ['light', 'dark'] as const) {
  test.describe(`Split editor (${theme})`, () => {
    test.beforeEach(async ({ page }) => {
      await openApp(page, { path: PATH, theme, api: addExpenseApi(CREATED) })
      await page.getByLabel('Amount').fill('84.00')
      await page.getByLabel('What was it for?').fill('Chicken rice & kopi')
      await page.getByRole('button', { name: 'Split equally, change' }).click()
      await expect(page).toHaveURL(/\?step=split$/)
      await expect(page.getByText('S$84.00 · Chicken rice & kopi')).toBeVisible()
    })

    test('equal: untick, clear (04)', async ({ page }) => {
      const main = page.getByTestId('main-button')
      await expect(page.getByRole('status').filter({ hasText: /\S/ })).toContainText('4 people · S$84.00 covered')
      await page.getByRole('checkbox', { name: /Kai/ }).uncheck()
      await expect(page.getByRole('status').filter({ hasText: /\S/ })).toContainText('S$28.00 each')
      await expect(main).toHaveText('Done')
      await page.screenshot({ path: `test-results/04-split-equal-${theme}.png`, fullPage: true })
      await page.getByRole('button', { name: 'Clear' }).click()
      await expect(page.getByRole('status').filter({ hasText: /\S/ })).toContainText('Nobody’s in this one yet')
      await expect(main).toHaveText('Pick at least one person')
      await expect(main).toBeDisabled()
    })

    test('exact: short → put the rest → done; changing the amount later blocks Save (05)', async ({ page }) => {
      const main = page.getByTestId('main-button')
      await page.getByRole('radio', { name: 'Exact' }).check({ force: true }) // sr-only radio inside its label chip
      await page.getByLabel('Amount for You').fill('30')
      await page.getByLabel('Amount for Mei Ling').fill('20')
      await page.getByLabel('Amount for Jun Wei').fill('21.60')
      await expect(page.getByRole('status').filter({ hasText: /\S/ })).toContainText('S$71.60 of S$84.00 assigned')
      await expect(page.getByRole('status').filter({ hasText: /\S/ })).toContainText('S$12.40 left')
      await expect(main).toHaveText('Assign S$12.40 more')
      await expect(main).toBeDisabled()
      await page.getByLabel('Amount for Kai').focus()
      await page.screenshot({ path: `test-results/05-split-exact-${theme}.png`, fullPage: true })

      await expectToneColours(page, theme, ['owe', 'brand-text'])
      if (theme === 'light') expect(await mangoOnWhite(page)).toEqual([])
      else await compareShot(page, '05D-split-exact')
      await page.getByRole('button', { name: 'Put the rest on Kai' }).click()
      await expect(page.getByLabel('Amount for Kai')).toHaveValue('12.40')
      await expect(main).toHaveText('Done')
      await main.click()

      await expect(page).toHaveURL(/\/expenses\/new$/)
      await expect(page.getByRole('button', { name: 'Split by exact amounts, change' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Between 4 people' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Split by exact amounts, change' })).toBeVisible()

      await page.getByLabel('Amount', { exact: true }).fill('90') // "Split by exact amounts" also matches loosely
      await expect(page.getByText('Split doesn’t add up yet')).toBeVisible()
      await expect(main).toBeDisabled()
    })

    test('percent (06) saves percentages', async ({ page }) => {
      await page.getByRole('radio', { name: 'Percent' }).check({ force: true }) // sr-only radio inside its label chip
      await page.getByLabel('Percent for You').fill('40')
      await page.getByLabel('Percent for Mei Ling').fill('30')
      await page.getByLabel('Percent for Jun Wei').fill('30')
      await expect(page.getByRole('status').filter({ hasText: /\S/ })).toContainText('100% · S$84.00 covered')
      await expect(page.getByText('= S$33.60')).toBeVisible()
      await expect(page.getByText('skipped')).toBeVisible()
      await page.screenshot({ path: `test-results/06-split-percent-${theme}.png`, fullPage: true })
      await page.getByTestId('main-button').click()
      const posted = page.waitForRequest((r) => r.method() === 'POST')
      await page.getByTestId('main-button').click()
      expect((await posted).postDataJSON()).toMatchObject({
        split_type: 'percentage',
        participants: [{ user_id: 1001, value: '40.00' }, { user_id: 1002, value: '30.00' }, { user_id: 1003, value: '30.00' }],
      })
    })

    test('shares (07) saves whole shares', async ({ page }) => {
      await page.getByRole('radio', { name: 'Shares' }).check({ force: true }) // sr-only radio inside its label chip
      await page.getByRole('button', { name: 'More shares for You' }).click()
      await expect(page.getByRole('status').filter({ hasText: /\S/ })).toContainText('5 shares · S$16.80 per share')
      await expect(page.getByText('= S$33.60')).toBeVisible()
      await page.screenshot({ path: `test-results/07-split-shares-${theme}.png`, fullPage: true })
      await page.getByTestId('main-button').click()
      await expect(page.getByRole('button', { name: 'Split by shares, change' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Between 4 people' })).toBeVisible()
      const posted = page.waitForRequest((r) => r.method() === 'POST')
      await page.getByTestId('main-button').click()
      expect((await posted).postDataJSON()).toMatchObject({
        split_type: 'custom',
        participants: [
          { user_id: 1001, value: '2' }, { user_id: 1002, value: '1' }, { user_id: 1003, value: '1' }, { user_id: 1004, value: '1' },
        ],
      })
    })

    test('Back from the split step keeps the form', async ({ page }) => {
      await page.getByTestId('back-button').click()
      await expect(page).toHaveURL(/\/expenses\/new$/)
      await expect(page.getByLabel('Amount')).toHaveValue('84.00')
    })
  })
}

for (const leave of ['main-button', 'back-button'] as const) {
  test(`Split opens at the top, and the form returns to where it was (${leave})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 400 }) // both steps scroll
    await openApp(page, { path: PATH, api: addExpenseApi(CREATED) })
    await page.getByLabel('Amount').fill('84.00')
    const y = () => page.evaluate(() => Math.round(window.scrollY))
    await page.evaluate(() => window.scrollTo(0, 300))
    await expect.poll(y).toBe(300)

    await page.getByRole('button', { name: 'Split equally, change' }).dispatchEvent('click') // no scroll into view
    await expect(page.getByRole('heading', { name: 'Split' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight + 50)).toBe(true)
    await expect.poll(y).toBe(0)

    await page.getByTestId(leave).click()

    await expect(page).toHaveURL(/\/expenses\/new$/)
    await expect.poll(y).toBe(300)
  })
}
