import type { Page } from '@playwright/test'
import { a11yViolations } from '../support/a11y'
import {
  ASH, BALI_MEMBERS, JUN, MEI, addExpenseApi, balances, debt, expenseDetail, expenseItem, expensePage, groupDetail, homeApi, me,
  memberBalance, paymentPage,
} from '../support/fixtures'
import { expect, openApp, test } from '../support/test'

const GROUP = {
  'GET /api/me': me(),
  'GET /api/groups/12': groupDetail(),
  'GET /api/groups/12/members': BALI_MEMBERS,
}
const BALANCES = {
  'GET /api/me': me(),
  'GET /api/groups/12/balances': balances({
    members: [memberBalance(ASH, '-18.20'), memberBalance(MEI, '30.00'), memberBalance(JUN, '-11.80')],
    debts: [debt(ASH, MEI, '18.20'), debt(JUN, MEI, '11.80', 64800)],
  }),
}

/** Path, mocks and something that only shows once the screen has its data. */
const SCREENS: [string, string, Record<string, unknown>, (page: Page) => ReturnType<Page['locator']>][] = [
  ['home', '/', homeApi(), (p) => p.getByTestId('group-card').first()],
  [
    'group',
    '/groups/12',
    { ...GROUP, 'GET /api/groups/12/expenses': expensePage([expenseItem({ id: 1 })]), 'GET /api/groups/12/payments*': paymentPage([]) },
    (p) => p.getByTestId('expense-row').first(),
  ],
  ['expense detail', '/expenses/7', { 'GET /api/me': me(), 'GET /api/expenses/7': expenseDetail() }, (p) => p.getByRole('button', { name: 'Delete' })],
  ['add expense', '/groups/12/expenses/new', addExpenseApi(), (p) => p.getByRole('button', { name: 'Between 4 people' })],
  ['balances', '/groups/12/balances', BALANCES, (p) => p.getByRole('listitem').filter({ hasText: 'Mei' }).first()],
  ['settle', '/groups/12/settle', BALANCES, (p) => p.getByRole('textbox', { name: 'Amount' })],
  ['settings', '/groups/12/settings', { ...homeApi(), ...GROUP }, (p) => p.getByRole('button', { name: /Default currency/ })],
  ['members', '/groups/12/members', { ...homeApi(), ...GROUP }, (p) => p.getByTestId('member-row').first()],
  ['profile', '/profile', { 'GET /api/me': me() }, (p) => p.getByRole('switch')],
]

for (const appearance of ['light', 'dark'] as const)
  for (const [name, path, api, content] of SCREENS)
    test(`forced ${appearance}: ${name} is readable`, async ({ page }) => {
      await page.addInitScript((a) => localStorage.setItem('pml-appearance', a), appearance)
      // The snow canvas sits behind the page, and axe can't judge text over a canvas.
      await page.route('**/src/lib/features.ts*', (r) => r.fulfill({ contentType: 'text/javascript', body: 'export const SNOW_ENABLED = false' }))
      await openApp(page, { path, api })
      await expect(content(page)).toBeVisible()
      await expect(page.locator('html')).toHaveAttribute('data-appearance', appearance)
      expect(await a11yViolations(page)).toEqual([])
    })
