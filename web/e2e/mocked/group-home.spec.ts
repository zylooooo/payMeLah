import { expect, openApp, test } from '../support/test'
import { compareShot, expectToneColours, mangoOnWhite } from '../support/theme'
import {
  ASH, JUN, TONE_RGB, apiError, expenseDetail, expenseItem, expensePage, groupDetail, homeApi, me, paymentPage,
} from '../support/fixtures'

const NOW = new Date('2026-09-26T10:00:00+08:00') // Saturday
const FEED = expensePage([
  expenseItem({ id: 1 }),
  expenseItem({
    id: 2, description: 'Chicken rice & kopi', category: 'food_and_drink', payer: ASH,
    amount: '84.00', my_net: '63.00', expense_date: '2026-09-25',
  }),
  expenseItem({
    id: 3, description: 'Beach club', category: 'entertainment', payer: JUN,
    amount: '120.00', my_net: null, expense_date: '2026-09-18',
  }),
])
const api = (o: Record<string, unknown> = {}) => ({
  'GET /api/me': me(),
  'GET /api/groups/12': groupDetail(),
  'GET /api/groups/12/expenses': FEED,
  'GET /api/groups/12/payments*': paymentPage([]),
  ...o,
})
const row = (page: import('@playwright/test').Page, name: string) =>
  page.getByTestId('expense-row').filter({ hasText: name })

for (const theme of ['light', 'dark'] as const) {
  test.describe(`Group home (${theme})`, () => {
    test.beforeEach(async ({ page }) => {
      await page.clock.setFixedTime(NOW)
    })

    test('shows my net, actions and the week-grouped feed (02)', async ({ page }) => {
      await openApp(page, { path: '/groups/12', theme, api: api() })

      await expect(page.getByRole('heading', { name: 'Bali Trip' })).toBeVisible()
      await expect(page.getByText('5 members')).toBeVisible()
      await expect(page.getByText('You’re owed')).toHaveCSS('color', TONE_RGB.owed[theme])
      await expect(page.getByText('S$126.40')).toBeVisible()
      await expect(page.getByText('3 people owe you · SGD')).toBeVisible()
      await expect(page.getByRole('link', { name: 'Balances', exact: true })).toHaveAttribute('href', '/groups/12/balances')
      await expect(page.getByRole('link', { name: 'Settle up', exact: true })).toHaveAttribute('href', '/groups/12/settle')
      await expect(page.getByRole('link', { name: 'Group settings' })).toHaveAttribute('href', '/groups/12/settings')
      await expect(page.getByRole('button', { name: 'All', exact: true })).toHaveAttribute('aria-pressed', 'true')
      await expect(page.getByText('This week')).toBeVisible()
      await expect(page.getByText('Last week')).toBeVisible()

      const grab = row(page, 'Grab to airport')
      await expect(grab.getByText('Mei paid S$32.40 · Today')).toBeVisible()
      await expect(grab.getByText('you borrowed')).toHaveCSS('color', TONE_RGB.owe[theme])
      await expect(grab.getByTestId('amount-value')).toHaveText('S$8.10')
      await expect(grab.getByTestId('amount-value')).toHaveCSS('color', TONE_RGB.owe[theme])

      const chicken = row(page, 'Chicken rice & kopi')
      await expect(chicken.getByText('You paid S$84.00 · Yesterday')).toBeVisible()
      await expect(chicken.getByText('you lent')).toHaveCSS('color', TONE_RGB.owed[theme])
      await expect(chicken.getByTestId('amount-value')).toHaveText('S$63.00')
      await expect(chicken.getByTestId('amount-value')).toHaveCSS('color', TONE_RGB.owed[theme])

      const beach = row(page, 'Beach club')
      await expect(beach.getByText('Jun paid S$120.00 · 18 Sep')).toBeVisible()
      await expect(beach.getByText('not involved')).toBeVisible()
      await expect(beach.getByTestId('amount')).toHaveCount(0) // not mine: no amount column, just the note

      await expect(page.getByTestId('main-button')).toHaveText('Add expense')
      await expect(page.getByTestId('back-button')).toBeVisible()
      await page.screenshot({ path: `test-results/02-group-home-${theme}.png`, fullPage: true })

      await expectToneColours(page, theme, ['owed', 'owe', 'brand-text'])
      if (theme === 'light') expect(await mangoOnWhite(page)).toEqual([])
      else await compareShot(page, '02D-group-home')
    })

    test('opens an expense', async ({ page }) => {
      await openApp(page, { path: '/groups/12', theme, api: api({ 'GET /api/expenses/1': expenseDetail({ id: 1 }) }) })
      await row(page, 'Grab to airport').click()
      await expect(page).toHaveURL(/\/expenses\/1$/)
    })

    test('back goes Home', async ({ page }) => {
      await openApp(page, { path: '/groups/12', theme, api: { ...homeApi(), ...api() } })
      await page.getByTestId('back-button').click()
      await expect(page).toHaveURL(/\/$/)
    })

    test('empty group (30)', async ({ page }) => {
      await openApp(page, {
        path: '/groups/12',
        theme,
        api: api({
          'GET /api/groups/12': groupDetail({ name: 'Road Trip JB', member_count: 3, expense_count: 0, my_net: '0.00', owed_by_count: 0 }),
          'GET /api/groups/12/expenses': expensePage([]),
        }),
      })

      await expect(page.getByRole('heading', { name: 'Road Trip JB' })).toBeVisible()
      await expect(page.getByText('Nothing yet')).toBeVisible()
      await expect(page.getByText('S$0.00')).toBeVisible()
      await expect(page.getByText('No expenses yet')).toBeVisible()
      await expect(page.getByText('Don’t act blur, add the first one!')).toBeVisible()
      await expect(page.getByRole('link', { name: 'Balances', exact: true })).toHaveCount(0)
      await expect(page.getByTestId('main-button')).toHaveText('Add the first expense')
      await page.screenshot({ path: `test-results/30-group-home-empty-${theme}.png`, fullPage: true })
    })

    test('filters by category', async ({ page }) => {
      await openApp(page, {
        path: '/groups/12',
        theme,
        api: api({ 'GET /api/groups/12/expenses?category=transport*': expensePage([]) }),
      })

      await page.getByRole('button', { name: 'Transport' }).click()

      await expect(page.getByRole('button', { name: 'Transport' })).toHaveAttribute('aria-pressed', 'true')
      await expect(page.getByText('Nothing under Transport yet.')).toBeVisible()
    })

    test('?category= opens with that chip selected; unknown values are ignored', async ({ page }) => {
      const a = api({ 'GET /api/groups/12/expenses?category=transport*': expensePage([]) })
      await openApp(page, { path: '/groups/12?category=transport', theme, api: a })
      await expect(page.getByRole('button', { name: 'Transport' })).toHaveAttribute('aria-pressed', 'true')

      await openApp(page, { path: '/groups/12?category=bogus', theme, api: api() })
      await expect(page.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')
    })

    test('a mouse wheel scrolls the category row sideways (desktop)', async ({ page }) => {
      await openApp(page, { path: '/groups/12', theme, api: api() })
      const row = page.getByRole('group', { name: 'Filter by category' })
      const scrollLeft = () => row.evaluate((el) => el.scrollLeft)
      const pageY = () => page.evaluate(() => window.scrollY)
      await row.hover()
      const y = await pageY()
      await page.mouse.wheel(0, 200)
      await expect.poll(scrollLeft).toBeGreaterThan(0)
      expect(await pageY()).toBe(y) // the page didn't scroll as well
      await page.mouse.wheel(0, -1000)
      await expect.poll(scrollLeft).toBe(0)
    })

    test('loads older pages', async ({ page }) => {
      await openApp(page, {
        path: '/groups/12',
        theme,
        api: api({
          'GET /api/groups/12/expenses': expensePage(FEED.items, 4),
          'GET /api/groups/12/expenses?*offset=3': expensePage(
            [expenseItem({ id: 4, description: 'Kaya toast', expense_date: '2026-09-02' })],
            4,
          ),
        }),
      })

      await page.getByRole('button', { name: 'Show older' }).click()

      await expect(row(page, 'Kaya toast')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Show older' })).toHaveCount(0)
    })

    test('a failed older page retries inline', async ({ page }) => {
      const older = 'GET /api/groups/12/expenses?*offset=3'
      const app = await openApp(page, {
        path: '/groups/12',
        theme,
        api: api({
          'GET /api/groups/12/expenses': expensePage(FEED.items, 4),
          [older]: apiError(500, 'internal', 'Internal error'),
        }),
      })

      await page.getByRole('button', { name: 'Show older' }).click()
      await expect(page.getByRole('alert')).toContainText('Couldn’t load older expenses.')
      app.setApi(older, expensePage([expenseItem({ id: 4, description: 'Kaya toast', expense_date: '2026-09-02' })], 4))
      await page.getByRole('alert').getByRole('button', { name: 'Try again' }).click()

      await expect(row(page, 'Kaya toast')).toBeVisible()
    })

    test('archived group hides Add expense', async ({ page }) => {
      await openApp(page, { path: '/groups/12', theme, api: api({ 'GET /api/groups/12': groupDetail({ is_archived: true }) }) })
      await expect(page.getByText('5 members · Archived')).toBeVisible()
      await expect(page.getByTestId('main-button')).toHaveCount(0)
    })

    test('unknown or foreign group shows not found', async ({ page }) => {
      await openApp(page, {
        path: '/groups/99',
        theme,
        api: { 'GET /api/me': me(), 'GET /api/groups/99': apiError(404, 'not_found') },
      })
      await expect(page.getByText('Can’t find this group')).toBeVisible()
      await expect(page.getByTestId('main-button')).toHaveCount(0)
      await expect(page.getByTestId('back-button')).toBeVisible()
    })

    test('non-numeric id never calls the group API', async ({ page }) => {
      await openApp(page, { path: '/groups/abc', theme, api: { 'GET /api/me': me() } })
      await expect(page.getByText('Can’t find this group')).toBeVisible()
    })

    test('server error offers a retry', async ({ page }) => {
      await openApp(page, {
        path: '/groups/12',
        theme,
        api: api({ 'GET /api/groups/12': apiError(500, 'internal', 'Internal error') }),
      })
      await expect(page.getByRole('heading', { name: 'Alamak, something broke' })).toBeVisible()
      await expect(page.getByTestId('main-button')).toHaveText('Try again')
    })

    test('401 session_expired shows the calm Session expired screen with Close', async ({ page }) => {
      await openApp(page, { path: '/groups/12', theme, api: api({ 'GET /api/groups/12': apiError(401, 'session_expired') }) })
      await expect(page.getByRole('heading', { name: 'Session expired' })).toBeVisible()
      await expect(page.getByRole('heading', { name: 'Alamak, something broke' })).toHaveCount(0)
      await page.getByTestId('main-button').click()
      await expect(page.locator('html')).toHaveAttribute('data-closed', 'true')
    })

    test('any other 401 is generic, not session-expired, and offers no retry', async ({ page }) => {
      await openApp(page, { path: '/groups/12', theme, api: api({ 'GET /api/groups/12': apiError(401, 'unauthorized') }) })
      await expect(page.getByRole('heading', { name: 'Alamak, something broke' })).toBeVisible()
      await expect(page.getByText(/expired/i)).toHaveCount(0)
      await expect(page.getByTestId('main-button')).toHaveCount(0)
    })
  })
}
