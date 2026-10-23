import { expect, openApp, test } from '../support/test'
import { ASH, MEI, WEN, apiError, expensePage, groupDetail, homeApi, me, payment, paymentPage } from '../support/fixtures'

const api = (o: Record<string, unknown> = {}) => ({
  'GET /api/me': me(),
  'GET /api/payments/55': payment(),
  'DELETE /api/payments/55': { status: 204, body: null },
  // Group home after deleting (Plan 2 screen + Task 13's payments list):
  'GET /api/groups/12': groupDetail(),
  'GET /api/groups/12/expenses*': expensePage([]),
  'GET /api/groups/12/payments*': paymentPage([]),
  ...o,
})

for (const theme of ['light', 'dark'] as const) {
  test.describe(`Payment detail (${theme})`, () => {
    test('shows who paid whom (15)', async ({ page }) => {
      await openApp(page, { path: '/payments/55', theme, api: api() })
      await expect(page.getByRole('heading', { name: 'You paid Wen' })).toBeVisible()
      await expect(page.getByTestId('payment-amount')).toHaveText('S$18.20')
      await expect(page.getByText('Recorded 2h ago')).toBeVisible()
      await expect(page.getByTestId('payment-from')).toContainText('You')
      await expect(page.getByTestId('payment-to')).toContainText('Wen')
      await expect(page.getByText('Recorded by mistake? Deleting it puts the S$18.20 debt back.')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Delete payment' })).toBeVisible()
      await expect(page.getByTestId('main-button')).toHaveCount(0)
      await page.screenshot({ path: `test-results/15-payment-${theme}.png`, fullPage: true })
    })

    test('delete asks first, then undoes and goes to the group', async ({ page }) => {
      await openApp(page, { path: '/payments/55', theme, api: api() })
      page.once('dialog', (d) => {
        expect(d.message()).toBe('Delete this payment?\n\nThe S$18.20 debt comes back for both of you.')
        void d.accept()
      })
      const del = page.waitForRequest((r) => r.url().endsWith('/api/payments/55') && r.method() === 'DELETE')
      await page.getByRole('button', { name: 'Delete payment' }).click()
      await del
      await expect(page).toHaveURL(/\/groups\/12$/)
    })

    test('a failed delete shows the error', async ({ page }) => {
      await openApp(page, { path: '/payments/55', theme, api: api({ 'DELETE /api/payments/55': apiError(500, 'internal', 'Could not delete') }) })
      page.once('dialog', (d) => void d.accept())
      await page.getByRole('button', { name: 'Delete payment' }).click()
      await expect(page.getByRole('alert')).toHaveText('Could not delete')
    })

    test('cancelling the confirm deletes nothing', async ({ page }) => {
      let deletes = 0
      page.on('request', (r) => {
        if (r.method() === 'DELETE') deletes += 1
      })
      await openApp(page, { path: '/payments/55', theme, api: api() })
      page.once('dialog', (d) => void d.dismiss())
      await page.getByRole('button', { name: 'Delete payment' }).click()
      await expect(page.getByRole('heading', { name: 'You paid Wen' })).toBeVisible()
      expect(deletes).toBe(0)
    })

    test('someone else’s payment is read-only', async ({ page }) => {
      await openApp(page, {
        path: '/payments/56',
        theme,
        api: api({ 'GET /api/payments/56': payment({ id: 56, from_user: MEI, to_user: WEN, can_delete: false }) }),
      })
      await expect(page.getByRole('heading', { name: 'Mei Ling paid Wen' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Delete payment' })).toHaveCount(0)
      await expect(page.getByText(/Recorded by mistake/)).toHaveCount(0)
    })

    test('someone paid me', async ({ page }) => {
      await openApp(page, { path: '/payments/55', theme, api: api({ 'GET /api/payments/55': payment({ from_user: WEN, to_user: ASH }) }) })
      await expect(page.getByRole('heading', { name: 'Wen paid you' })).toBeVisible()
    })

    test('404 is a calm not-found screen', async ({ page }) => {
      await openApp(page, { path: '/payments/55', theme, api: api({ 'GET /api/payments/55': apiError(404, 'not_found') }) })
      await expect(page.getByRole('heading', { name: 'Can’t find this payment' })).toBeVisible()
      await expect(page.getByRole('heading', { name: 'Alamak, something broke' })).toHaveCount(0)
    })

    test('a bad id is not-found without calling the API', async ({ page }) => {
      await openApp(page, { path: '/payments/abc', theme, api: api() })
      await expect(page.getByRole('heading', { name: 'Can’t find this payment' })).toBeVisible()
    })

    test('deep link p55 opens it; Back goes to its group', async ({ page }) => {
      await openApp(page, { startParam: 'p55', theme, api: { ...homeApi(), ...api() } })
      await expect(page).toHaveURL(/\/payments\/55$/)
      await page.getByTestId('back-button').click()
      await expect(page).toHaveURL(/\/groups\/12$/)
    })
  })
}
