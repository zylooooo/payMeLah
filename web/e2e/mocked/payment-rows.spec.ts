import { expect, openApp, test } from '../support/test'
import {
  ASH, JUN, MEI, activityItem, apiError, expenseItem, expensePage, groupDetail, homeApi, me, payment, paymentPage,
} from '../support/fixtures'

const NOW = new Date('2026-09-26T10:00:00+08:00')
const JUN_PAID_ME = payment({ id: 60, group_id: 15, group_name: 'Friday Makan', from_user: JUN, to_user: ASH, amount: '24.00' })
const MEI_PAID_ME = payment({ id: 61, group_name: 'Bali Trip', from_user: MEI, to_user: ASH, amount: '30.00', payment_date: '2026-09-25', created_at: '2026-09-25T04:00:00Z' })
const groupApi = (o: Record<string, unknown> = {}) => ({
  'GET /api/me': me(),
  'GET /api/groups/12': groupDetail(),
  'GET /api/groups/12/expenses*': expensePage([expenseItem({ id: 1 })]),
  'GET /api/groups/12/payments*': paymentPage([MEI_PAID_ME]),
  ...o,
})

for (const theme of ['light', 'dark'] as const) {
  test.describe(`Payment rows (${theme})`, () => {
    test.beforeEach(async ({ page }) => {
      await page.clock.setFixedTime(NOW)
    })

    test('Home recent activity shows payments (01)', async ({ page }) => {
      await openApp(page, {
        theme,
        api: { ...homeApi(), 'GET /api/activity': [JUN_PAID_ME, activityItem()], 'GET /api/payments/60': JUN_PAID_ME },
      })
      const row = page.getByTestId('payment-row')
      await expect(row).toContainText('Jun Wei paid you')
      await expect(row).toContainText('Friday Makan ·')
      await expect(row).toContainText('settled up')
      await expect(row).toContainText('S$24.00')
      await expect(page.getByTestId('activity-row')).toHaveCount(1)
      await row.click()
      await expect(page).toHaveURL(/\/payments\/60$/)
    })

    test('a group with payments but no expenses shows its feed, not the empty state', async ({ page }) => {
      await openApp(page, {
        path: '/groups/12',
        theme,
        api: groupApi({
          'GET /api/groups/12': groupDetail({ expense_count: 0, payment_count: 1, my_net: '30.00', owed_by_count: 1 }),
          'GET /api/groups/12/expenses*': expensePage([]),
        }),
      })
      await expect(page.getByTestId('payment-row')).toContainText('Mei Ling paid you')
      await expect(page.getByText('No expenses yet')).toHaveCount(0)
      await expect(page.getByText('You’re owed')).toBeVisible()
      await expect(page.getByRole('link', { name: 'Balances' })).toBeVisible()
      await expect(page.getByTestId('main-button')).toHaveText('Add the first expense')
    })

    test.describe('in Singapore time', () => {
      test.use({ timezoneId: 'Asia/Singapore' })
      test('a payment recorded just after midnight sits under that local day', async ({ page }) => {
        // 00:30 on 26 Sep in Singapore; the server's UTC payment_date is still 25 Sep.
        const late = payment({ id: 62, from_user: MEI, to_user: ASH, payment_date: '2026-09-25', created_at: '2026-09-25T16:30:00Z' })
        await openApp(page, {
          path: '/groups/12',
          theme,
          api: groupApi({ 'GET /api/groups/12/expenses*': expensePage([]), 'GET /api/groups/12/payments*': paymentPage([late]) }),
        })
        await expect(page.getByTestId('payment-row')).toContainText('Payment · Today')
      })
    })

    test('group feed merges payments into All and filters by Payments (02)', async ({ page }) => {
      await openApp(page, { path: '/groups/12', theme, api: groupApi() })
      await expect(page.getByTestId('payment-row')).toContainText('Mei Ling paid you')
      await expect(page.getByTestId('payment-row')).toContainText('Payment ·')
      await expect(page.getByTestId('expense-row')).toHaveCount(1)
      await page.getByRole('button', { name: 'Payments' }).click()
      await expect(page.getByRole('button', { name: 'Payments' })).toHaveAttribute('aria-pressed', 'true')
      await expect(page.getByTestId('expense-row')).toHaveCount(0)
      await expect(page.getByTestId('payment-row')).toHaveCount(1)
      await page.screenshot({ path: `test-results/02-payments-chip-${theme}.png`, fullPage: true })
    })

    test('All interleaves expenses and payments by date then created_at', async ({ page }) => {
      const day = '2026-09-25'
      await openApp(page, {
        path: '/groups/12',
        theme,
        api: groupApi({
          'GET /api/groups/12/expenses*': expensePage([
            expenseItem({ id: 1, description: 'Newer lunch', expense_date: day, created_at: '2026-09-25T06:00:00Z' }),
            expenseItem({ id: 2, description: 'Older dinner', expense_date: day, created_at: '2026-09-25T02:00:00Z' }),
          ]),
        }),
      })
      const rows = page.locator('[data-testid="expense-row"], [data-testid="payment-row"]')
      await expect(rows).toHaveCount(3)
      await expect(rows.nth(0)).toContainText('Newer lunch')
      await expect(rows.nth(1)).toContainText('Mei Ling paid you')
      await expect(rows.nth(2)).toContainText('Older dinner')
    })

    test('All: a failed payments call shows the error row, retry recovers', async ({ page }) => {
      const app = await openApp(page, {
        path: '/groups/12',
        theme,
        api: groupApi({ 'GET /api/groups/12/payments*': apiError(500, 'internal', 'Internal error') }),
      })
      await expect(page.getByRole('alert')).toContainText('Couldn’t load expenses.')
      await expect(page.getByText('No expenses yet.')).toHaveCount(0)
      app.setApi('GET /api/groups/12/payments*', paymentPage([MEI_PAID_ME]))
      await page.getByRole('button', { name: 'Try again' }).click()
      await expect(page.getByTestId('payment-row')).toContainText('Mei Ling paid you')
    })

    test('Payments chip empty state', async ({ page }) => {
      await openApp(page, { path: '/groups/12', theme, api: groupApi({ 'GET /api/groups/12/payments*': paymentPage([]) }) })
      await page.getByRole('button', { name: 'Payments' }).click()
      await expect(page.getByText('No payments yet.')).toBeVisible()
    })
  })
}
