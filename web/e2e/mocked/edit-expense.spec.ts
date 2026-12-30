import {
  ASH, BALI_MEMBERS, JUN, KAI, MEI, apiError, expenseDetail, expensePage, groupDetail, me, participant, paymentPage,
} from '../support/fixtures'
import { expect, openApp, test } from '../support/test'

const SHARES = expenseDetail({
  id: 7, description: 'Chicken rice & kopi', amount: '84.00', currency: 'SGD', category: 'food_and_drink',
  split_type: 'custom', expense_date: '2026-09-25', payer: ASH, created_by: ASH, conversion: null,
  participants: [participant(ASH, '33.60'), participant(MEI, '16.80'), participant(JUN, '16.80'), participant(KAI, '16.80')],
})
const api = (o: Record<string, unknown> = {}) => ({
  'GET /api/me': me(),
  'GET /api/expenses/7': SHARES,
  'GET /api/groups/12/members': BALI_MEMBERS,
  'GET /api/groups/12': groupDetail(),
  'GET /api/groups/12/expenses*': expensePage([]),
  'GET /api/groups/12/payments*': paymentPage([]),
  ...o,
})

test('Back on a changed edit asks; Cancel keeps it, OK leaves', async ({ page }) => {
  await openApp(page, { path: '/expenses/7/edit', api: api() })
  await page.getByLabel('Amount').fill('90')
  const asked: string[] = []
  page.once('dialog', (d) => {
    asked.push(d.message())
    void d.dismiss()
  })
  await page.getByTestId('back-button').click()
  await expect.poll(() => asked).toEqual(['Discard your changes?\n\nThis expense will stay as it was.'])
  await expect(page).toHaveURL(/\/expenses\/7\/edit$/)
  await expect(page.getByLabel('Amount')).toHaveValue('90')
  page.once('dialog', (d) => void d.accept())
  await page.getByTestId('back-button').click()
  await expect(page).toHaveURL(/\/expenses\/7$/)
})

test('Back on an untouched edit leaves without asking', async ({ page }) => {
  await openApp(page, { path: '/expenses/7/edit', api: api() })
  let asked = 0
  page.on('dialog', (d) => {
    asked += 1
    void d.dismiss()
  })
  await expect(page.getByLabel('Amount')).toHaveValue('84.00')
  await page.getByTestId('back-button').click()
  await expect(page).toHaveURL(/\/expenses\/7$/)
  expect(asked).toBe(0)
})

test('Back while a save is running is ignored', async ({ page }) => {
  await openApp(page, { path: '/expenses/7/edit', api: api() })
  let release!: () => void
  const held = new Promise<void>((r) => (release = r))
  await page.route('**/api/expenses/7', async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback()
    await held
    return route.fulfill({ json: { id: 7, group_id: 12 } })
  })
  let asked = 0
  page.on('dialog', (d) => {
    asked += 1
    void d.accept()
  })
  await page.getByLabel('Amount').fill('90')
  await page.getByTestId('main-button').click()
  await expect(page.getByTestId('main-button')).toHaveAttribute('aria-busy', 'true')
  await page.getByTestId('back-button').click()
  await page.waitForTimeout(500) // give a wrong navigation time to happen
  await expect(page).toHaveURL(/\/expenses\/7\/edit$/)
  expect(asked).toBe(0)
  release()
  await expect(page).toHaveURL(/\/expenses\/7$/)
})

test('Back asks again after a save fails', async ({ page, context }) => {
  await openApp(page, { path: '/expenses/7/edit', api: api() })
  await page.route('**/api/expenses/7', (route) =>
    route.request().method() === 'PATCH' ? route.abort() : route.fallback(),
  )
  await page.getByLabel('Amount').fill('90')
  await page.getByTestId('main-button').click()
  // Editing is safe to repeat: no lookup, the message it always had.
  await expect(page.getByRole('alert')).toHaveText('Couldn’t save. Check your connection and try again.')

  await context.setOffline(true)
  await page.getByTestId('main-button').click()
  await expect(page.getByRole('alert')).toHaveText('You’re offline, so nothing was saved.')
  await context.setOffline(false)

  const asked: string[] = []
  page.once('dialog', (d) => {
    asked.push(d.message())
    void d.accept()
  })
  await page.getByTestId('back-button').click()
  await expect(page).toHaveURL(/\/expenses\/7$/)
  expect(asked).toHaveLength(1)
})

test('an edit that landed without an answer does not show the old amount', async ({ page }) => {
  const app = await openApp(page, { path: '/expenses/7/edit', api: api() })
  await page.route('**/api/expenses/7', (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback()
    app.setApi('GET /api/expenses/7', { ...SHARES, amount: '90.00' }) // it committed; only the reply is lost
    return route.abort()
  })
  await page.getByLabel('Amount').fill('90')
  await page.getByLabel('What was it for?').fill('Teh')
  await page.getByTestId('main-button').click()
  await expect(page.getByRole('alert')).toHaveText('Couldn’t save. Check your connection and try again.')
  await page.waitForTimeout(500) // let any refetch land: the form must keep what was typed
  await expect(page.getByLabel('Amount')).toHaveValue('90')
  await expect(page.getByLabel('What was it for?')).toHaveValue('Teh')

  const asked: string[] = []
  page.once('dialog', (d) => {
    asked.push(d.message())
    void d.accept()
  })
  await page.getByTestId('back-button').click()
  await expect(page).toHaveURL(/\/expenses\/7$/)
  expect(asked).toEqual(['Leave this expense?\n\nYour last save may have gone through. Check the expense after you leave.'])
  await expect(page.getByText('S$90.00').first()).toBeVisible()
})

test('after an unclear save, a later refusal keeps saying it may have gone through', async ({ page }) => {
  await openApp(page, { path: '/expenses/7/edit', api: api({ 'PATCH /api/expenses/7': apiError(400, 'validation') }) })
  let dropped = false
  await page.route('**/api/expenses/7', (route) => {
    if (route.request().method() !== 'PATCH' || dropped) return route.fallback()
    dropped = true
    return route.abort()
  })
  await page.getByLabel('Amount').fill('90')
  await page.getByTestId('main-button').click()
  await expect(page.getByRole('alert')).toHaveText('Couldn’t save. Check your connection and try again.')
  await page.getByTestId('main-button').click()
  await expect(page.getByRole('alert')).toHaveText('Something doesn’t add up. Check the amount and the split, then try again.')
  await page.getByLabel('Amount', { exact: true }).fill('84.00') // typed back: the server may still hold 90
  const asked: string[] = []
  page.once('dialog', (d) => {
    asked.push(d.message())
    void d.accept()
  })
  await page.getByTestId('back-button').click()
  await expect(page).toHaveURL(/\/expenses\/7$/)
  expect(asked).toEqual(['Leave this expense?\n\nYour last save may have gone through. Check the expense after you leave.'])
})

test('the edit form opens when the expense goes stale while members are still loading', async ({ page }) => {
  await page.clock.install()
  await openApp(page, { path: '/expenses/7', api: api() })
  await expect(page.getByRole('link', { name: 'Edit' })).toBeVisible()
  let release = () => {}
  const held = new Promise<void>((done) => (release = done))
  await page.route('**/api/groups/12/members', async (route) => {
    await held
    return route.fallback()
  })
  await page.clock.fastForward('00:25')
  const asked = page.waitForRequest((r) => r.url().endsWith('/api/groups/12/members'))
  await page.getByRole('link', { name: 'Edit' }).click()
  await asked
  await page.clock.fastForward('00:10')
  release()
  await expect(page.getByRole('textbox', { name: 'Amount' })).toHaveValue('84.00')
})

test('a save refused for want of an exchange rate stored nothing, and Back says so', async ({ page }) => {
  await openApp(page, { path: '/expenses/7/edit', api: api({ 'PATCH /api/expenses/7': apiError(503, 'rate_unavailable', 'No rate') }) })
  await page.getByLabel('Amount', { exact: true }).fill('90')
  await page.getByTestId('main-button').click()
  await expect(page.getByRole('alert')).toHaveText('No rate')
  const asked: string[] = []
  page.once('dialog', (d) => {
    asked.push(d.message())
    void d.accept()
  })
  await page.getByTestId('back-button').click()
  await expect(page).toHaveURL(/\/expenses\/7$/)
  expect(asked).toEqual(['Discard your changes?\n\nThis expense will stay as it was.'])
})

/** Opens Edit with members held: the expense has counted as fresh, then goes stale before they arrive. */
async function editWithMembersHeld(page: import('@playwright/test').Page) {
  await page.clock.install()
  const app = await openApp(page, { path: '/expenses/7', api: api() })
  await expect(page.getByRole('link', { name: 'Edit' })).toBeVisible()
  let release = () => {}
  const held = new Promise<void>((done) => (release = done))
  await page.route('**/api/groups/12/members', async (route) => {
    await held
    return route.fallback()
  })
  await page.clock.fastForward('00:25')
  const asked = page.waitForRequest((r) => r.url().endsWith('/api/groups/12/members'))
  await page.getByRole('link', { name: 'Edit' }).click()
  await asked
  await page.clock.fastForward('00:06') // the expense is stale; the member request is still within its 30 s
  return { app, releaseMembers: () => release() }
}
const reactivate = (page: import('@playwright/test').Page) =>
  page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))

test('the edit form does not open on a copy that is being refreshed', async ({ page }) => {
  const { app, releaseMembers } = await editWithMembersHeld(page)
  app.setApi('GET /api/expenses/7', { ...SHARES, amount: '90.00' })
  let release = () => {}
  const held = new Promise<void>((done) => (release = done))
  await page.route('**/api/expenses/7', async (route) => {
    await held
    return route.fallback()
  })
  const refetch = page.waitForRequest((r) => r.url().endsWith('/api/expenses/7'))
  await reactivate(page)
  await refetch
  const members = page.waitForResponse((r) => r.url().endsWith('/api/groups/12/members'))
  releaseMembers()
  await members
  await page.waitForTimeout(200) // let a wrong open happen
  await expect(page.getByRole('status', { name: 'Loading' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Amount' })).toHaveCount(0)
  release()
  await expect(page.getByRole('textbox', { name: 'Amount' })).toHaveValue('90.00')
})

test('if that refresh fails, Edit shows the error and Retry, not the old copy', async ({ page }) => {
  const { app, releaseMembers } = await editWithMembersHeld(page)
  app.setApi('GET /api/expenses/7', apiError(500, 'internal'))
  let failed = 0
  page.on('response', (r) => {
    if (r.status() === 500) failed += 1
  })
  await reactivate(page)
  await expect.poll(() => failed).toBe(1)
  releaseMembers()
  await page.clock.runFor(2_000) // the one retry
  await expect.poll(() => failed).toBe(2)
  await expect(page.getByRole('heading', { name: 'Alamak, something broke' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Amount' })).toHaveCount(0)
  app.setApi('GET /api/expenses/7', { ...SHARES, amount: '90.00' })
  await page.getByTestId('main-button').click() // Try again
  await expect(page.getByRole('textbox', { name: 'Amount' })).toHaveValue('90.00')
})

test('another expense on the same route starts from its own values', async ({ page }) => {
  await openApp(page, { path: '/expenses/7/edit', api: api({ 'GET /api/expenses/8': { ...SHARES, id: 8, amount: '12.00' } }) })
  const amount = page.getByRole('textbox', { name: 'Amount' })
  await expect(amount).toHaveValue('84.00')
  await page.evaluate(() => history.pushState(null, '', '/expenses/8/edit'))
  await expect(amount).toHaveValue('12.00')
  // Back to one that is already cached: no loading view in between to remount the form.
  await page.evaluate(() => history.pushState(null, '', '/expenses/7/edit'))
  await expect(amount).toHaveValue('84.00')
})

test('an open edit stays when a refetch says it is now read-only', async ({ page }) => {
  await page.clock.install()
  const app = await openApp(page, { path: '/expenses/7/edit', api: api() })
  await page.getByLabel('Amount', { exact: true }).fill('90')
  app.setApi('GET /api/expenses/7', { ...SHARES, can_edit: false })
  await page.clock.fastForward('00:31')
  const refetched = page.waitForResponse((r) => r.url().endsWith('/api/expenses/7'))
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
  await refetched
  await page.waitForTimeout(200) // let a wrong redirect happen
  await expect(page).toHaveURL(/\/expenses\/7\/edit$/)
  await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('90')
})

test('opening Edit again a minute later shows the amount as it is now', async ({ page }) => {
  await page.clock.install()
  const app = await openApp(page, { path: '/expenses/7', api: api() })
  const amount = page.getByRole('textbox', { name: 'Amount' })
  await page.getByRole('link', { name: 'Edit' }).click()
  await expect(amount).toHaveValue('84.00')
  await page.getByTestId('back-button').click()
  await expect(page).toHaveURL(/\/expenses\/7$/)
  app.setApi('GET /api/expenses/7', { ...SHARES, amount: '90.00' })
  await page.clock.fastForward('01:00')
  await page.getByRole('link', { name: 'Edit' }).click()
  await expect(amount).toHaveValue('90.00')
})

test('an open edit keeps what was typed when a later refetch fails', async ({ page }) => {
  await page.clock.install()
  const app = await openApp(page, { path: '/expenses/7/edit', api: api() })
  await page.getByLabel('Amount').fill('90')
  app.setApi('GET /api/expenses/7', apiError(500, 'internal'))
  await page.clock.fastForward('00:31')
  let failed = 0
  page.on('response', (r) => {
    if (r.status() === 500) failed += 1
  })
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange'))) // back to the app: refetch
  await expect.poll(() => failed).toBe(1)
  await page.clock.runFor(2_000)
  await expect.poll(() => failed).toBe(2)
  await expect(page.getByRole('heading', { name: 'Edit expense' })).toBeVisible()
  await expect(page.getByLabel('Amount')).toHaveValue('90')
})

for (const theme of ['light', 'dark'] as const) {
  test.describe(`Edit expense (${theme})`, () => {
    test('prefills a shares split and saves the whole expense', async ({ page }) => {
      await openApp(page, { path: '/expenses/7/edit', theme, api: api({ 'PATCH /api/expenses/7': { id: 7, group_id: 12 } }) })
      const main = page.getByTestId('main-button')
      await expect(page.getByRole('heading', { name: 'Edit expense' })).toBeVisible()
      await expect(page.getByLabel('Amount')).toHaveValue('84.00')
      await expect(page.getByLabel('What was it for?')).toHaveValue('Chicken rice & kopi')
      await expect(page.getByRole('button', { name: 'Category Food & Drink' })).toBeVisible()
      await expect(page.getByLabel('Pick a date')).toHaveValue('2026-09-25')
      await expect(page.getByRole('button', { name: 'Split by shares, change' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Between 4 people' })).toBeVisible()
      await expect(main).toHaveText('Save changes')
      await expect(page.locator('html')).toHaveAttribute('data-closing-confirmation', 'false')
      await page.screenshot({ path: `test-results/03-edit-expense-${theme}.png`, fullPage: true })

      await page.getByRole('button', { name: 'Split by shares, change' }).click()
      await expect(page.getByRole('status').filter({ hasText: /\S/ })).toContainText('5 shares · S$16.80 per share')
      await page.getByTestId('back-button').click()

      await page.getByLabel('What was it for?').fill('Chicken rice, kopi & teh')
      await expect(page.locator('html')).toHaveAttribute('data-closing-confirmation', 'true')
      const patched = page.waitForRequest((r) => r.method() === 'PATCH' && r.url().endsWith('/api/expenses/7'))
      await main.click()
      expect((await patched).postDataJSON()).toEqual({
        description: 'Chicken rice, kopi & teh', amount: '84.00', currency: 'SGD', category: 'food_and_drink',
        expense_date: '2026-09-25', payer_id: 1001, split_type: 'custom',
        participants: [
          { user_id: 1001, value: '2' }, { user_id: 1002, value: '1' }, { user_id: 1003, value: '1' }, { user_id: 1004, value: '1' },
        ],
      })
      await expect(page).toHaveURL(/\/expenses\/7$/)
    })

    test('someone settled meanwhile (409): explains and keeps the edit', async ({ page }) => {
      await openApp(page, {
        path: '/expenses/7/edit', theme,
        api: api({ 'PATCH /api/expenses/7': apiError(409, 'conflict', 'Cannot modify: one or more participants have already settled their share.') }),
      })
      await page.getByLabel('Amount').fill('90')
      await page.getByTestId('main-button').click()
      await expect(page.getByRole('alert')).toHaveText('Someone has already settled part of this, so it can’t be edited any more.')
      await expect(page.getByLabel('Amount')).toHaveValue('90')
      await expect(page).toHaveURL(/\/expenses\/7\/edit$/)
    })

    test('read-only expense redirects to its detail', async ({ page }) => {
      await openApp(page, { path: '/expenses/7/edit', theme, api: api({ 'GET /api/expenses/7': expenseDetail({ ...SHARES, can_edit: false }) }) })
      await expect(page).toHaveURL(/\/expenses\/7$/)
    })

    test('a bad id shows the not-found view', async ({ page }) => {
      await openApp(page, { path: '/expenses/abc/edit', theme, api: api() })
      await expect(page.getByRole('heading', { name: 'Can’t find this expense' })).toBeVisible()
      await expect(page.getByTestId('back-button')).toBeVisible()
    })
  })
}

test('a slow form file on Edit shows loading, and Back goes to the expense', async ({ page }) => {
  await page.route('**/src/screens/expense/ExpenseFormScreen.tsx*', () => new Promise<void>(() => {}))
  await openApp(page, { path: '/expenses/7/edit', api: api() })
  await expect(page.getByRole('status', { name: 'Loading' })).toBeVisible()
  await page.getByTestId('back-button').click()
  await expect(page).toHaveURL(/\/expenses\/7$/)
})
