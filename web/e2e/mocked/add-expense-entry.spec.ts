import {
  BALI_MEMBERS, addExpenseApi, groupDetail, groupList, groupSummary, homeApi,
} from '../support/fixtures'
import { expect, openApp, test } from '../support/test'

for (const theme of ['light', 'dark'] as const) {
  test.describe(`Add expense entry points (${theme})`, () => {
    test('Home with several groups: pick one in the sheet (01)', async ({ page }) => {
      await openApp(page, {
        theme,
        api: {
          ...homeApi(),
          'GET /api/groups/14': groupDetail({ id: 14, name: 'Flat 12-34' }),
          'GET /api/groups/14/members': BALI_MEMBERS,
        },
      })
      await expect(page.getByTestId('main-button')).toHaveText('Add expense')
      await page.getByTestId('main-button').click()
      const sheet = page.getByRole('dialog')
      await expect(sheet.getByText('Add to which group?')).toBeVisible()
      await expect(sheet.getByRole('button')).toHaveCount(3)
      await page.screenshot({ path: `test-results/01-add-expense-sheet-${theme}.png` })
      await sheet.getByRole('button', { name: /Flat 12-34/ }).click()
      await expect(page).toHaveURL(/\/groups\/14\/expenses\/new$/)
      await expect(page.getByRole('heading', { name: 'Add expense' })).toBeVisible()
    })

    test('Home with one group: straight to its form', async ({ page }) => {
      await openApp(page, {
        theme,
        api: { ...homeApi(), ...addExpenseApi(), 'GET /api/groups': groupList([groupSummary()]) },
      })
      await page.getByTestId('main-button').click()
      await expect(page).toHaveURL(/\/groups\/12\/expenses\/new$/)
    })

    test('Home with only archived groups: no Add expense', async ({ page }) => {
      await openApp(page, { theme, api: { ...homeApi(), 'GET /api/groups': groupList([], 2) } })
      await expect(page.getByTestId('archived-row')).toBeVisible()
      await expect(page.getByTestId('main-button')).toHaveCount(0)
    })

    test('Group home MainButton opens the form (Plan 2 wiring, end to end)', async ({ page }) => {
      await openApp(page, { path: '/groups/12', theme, api: addExpenseApi() })
      await page.getByTestId('main-button').click()
      await expect(page).toHaveURL(/\/groups\/12\/expenses\/new$/)
      await expect(page.getByTestId('back-button')).toBeVisible()
      await page.getByTestId('back-button').click()
      await expect(page).toHaveURL(/\/groups\/12$/)
    })
  })
}
