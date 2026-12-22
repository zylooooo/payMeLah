import { expect, openApp, test } from '../support/test'
import {
  ASH, JUN, KAI, MEI, TONE_RGB, apiError, expenseDetail, expensePage, groupDetail, me, participant, paymentPage,
} from '../support/fixtures'

const NOW = new Date('2026-09-26T10:00:00+08:00')
// Literal, not formatMoney(): Node's ICU gives IDR two decimals, Chromium's (like Figma) none.
const VILLA = 'Rp7,200,000'
const VILLA_SHARE = 'Rp1,800,000'
const GROUP = {
  'GET /api/groups/12': groupDetail(),
  'GET /api/groups/12/expenses': expensePage([]),
  'GET /api/groups/12/payments*': paymentPage([]),
}
const READ_ONLY = expenseDetail({
  id: 8, description: 'Grab to airport', amount: '32.40', currency: 'SGD', category: 'transport',
  expense_date: '2026-09-26', payer: MEI, created_by: MEI, conversion: null, can_edit: false, can_delete: false,
  participants: [participant(ASH, '8.10'), participant(MEI, '8.10'), participant(JUN, '8.10'), participant(KAI, '8.10')],
})

for (const theme of ['light', 'dark'] as const) {
  test.describe(`Expense detail (${theme})`, () => {
    test.beforeEach(async ({ page }) => {
      await page.clock.setFixedTime(NOW)
    })

    test('my foreign-currency expense with edit and delete (08)', async ({ page }) => {
      await openApp(page, { path: '/expenses/7', theme, api: { 'GET /api/me': me(), 'GET /api/expenses/7': expenseDetail() } })

      await expect(page.getByRole('heading', { name: 'Villa (3 nights)' })).toBeVisible()
      await expect(page.getByText(VILLA).first()).toBeVisible()
      await expect(page.getByText('≈ S$612.00 at 1 SGD = 11,764.71 IDR')).toBeVisible()
      await expect(page.getByText('Accommodation · added by you · 23 Sep')).toBeVisible()
      await expect(page.getByRole('link', { name: 'Edit' })).toHaveAttribute('href', '/expenses/7/edit')
      await expect(page.getByRole('button', { name: 'Delete' })).toBeVisible()
      await expect(page.getByText('Paid by')).toBeVisible()
      await expect(page.getByText('paid the full bill')).toBeVisible()
      await expect(page.getByText('Split equally · 4 people')).toBeVisible()
      await expect(page.getByText('your share')).toBeVisible()
      const meiRow = page.getByTestId('person-row').filter({ hasText: 'Mei Ling' })
      await expect(meiRow.getByText('owes you')).toBeVisible()
      await expect(meiRow.getByText(VILLA_SHARE)).toHaveCSS('color', TONE_RGB.owed[theme])
      await page.screenshot({ path: `test-results/08-expense-detail-${theme}.png`, fullPage: true })
    })

    test('someone else’s expense is read-only (09)', async ({ page }) => {
      await openApp(page, { path: '/expenses/8', theme, api: { 'GET /api/me': me(), 'GET /api/expenses/8': READ_ONLY } })

      await expect(page.getByText('Only Mei (who added this) or a group admin can edit or delete it.')).toBeVisible()
      await expect(page.getByRole('link', { name: 'Edit' })).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Delete' })).toHaveCount(0)
      await expect(page.getByText(/^≈/)).toHaveCount(0)
      const myRow = page.getByTestId('person-row').filter({ hasText: 'you borrowed' })
      await expect(myRow.getByText('S$8.10')).toHaveCSS('color', TONE_RGB.owe[theme])
      await page.screenshot({ path: `test-results/09-expense-read-only-${theme}.png`, fullPage: true })
    })

    test('settled expense can be deleted but not edited', async ({ page }) => {
      await openApp(page, { path: '/expenses/7', theme, api: { 'GET /api/me': me(), 'GET /api/expenses/7': expenseDetail({ can_edit: false }) } })

      await expect(page.getByText('This can’t be edited any more: someone’s settled up or left the group. You can still delete it.')).toBeVisible()
      await expect(page.getByRole('link', { name: 'Edit' })).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Delete' })).toBeVisible()
    })

    test('back goes up to the group', async ({ page }) => {
      await openApp(page, { path: '/expenses/7', theme, api: { 'GET /api/me': me(), 'GET /api/expenses/7': expenseDetail(), ...GROUP } })
      await page.getByTestId('back-button').click()
      await expect(page).toHaveURL(/\/groups\/12$/)
    })

    test('missing or foreign expense shows not found', async ({ page }) => {
      await openApp(page, { path: '/expenses/404', theme, api: { 'GET /api/me': me(), 'GET /api/expenses/404': apiError(404, 'not_found') } })
      await expect(page.getByText('Can’t find this expense')).toBeVisible()
    })
  })
}
