import { a11yViolations } from '../support/a11y'
import { expect, openApp, test } from '../support/test'
import { compareShot, expectToneColours, mangoOnWhite } from '../support/theme'
import {
  ASH, MEI, SAM, TONE_RGB, WEN, addExpenseApi, apiError, balances, debt, me, memberBalance, payment, paymentPage,
} from '../support/fixtures'

// Figma 13: in "Flat 12-34" Ash owes Wen 18.20 and is square with Sam.
const FLAT = balances({
  group_name: 'Flat 12-34',
  members: [memberBalance(ASH, '-18.20'), memberBalance(WEN, '18.20'), memberBalance(SAM, '0.00')],
  debts: [debt(ASH, WEN, '18.20')],
  my: { total_paid: '0.00', total_share: '18.20', net_balance: '-18.20', payments_sent: '0.00', payments_received: '0.00' },
})
const FLAT_SETTLED = balances({
  group_name: 'Flat 12-34',
  members: [memberBalance(ASH, '0.00'), memberBalance(WEN, '0.00'), memberBalance(SAM, '0.00')],
})
const SAM_OWES_ME = balances({
  group_name: 'Flat 12-34',
  members: [memberBalance(ASH, '7.50'), memberBalance(WEN, '0.00'), memberBalance(SAM, '-7.50')],
  debts: [debt(SAM, ASH, '7.50')],
  my: { total_paid: '15.00', total_share: '7.50', net_balance: '7.50', payments_sent: '0.00', payments_received: '0.00' },
})
const api = (o: Record<string, unknown> = {}) => ({
  'GET /api/me': me(),
  'GET /api/groups/12/balances': FLAT,
  'POST /api/groups/12/payments': { status: 201, body: payment() },
  'DELETE /api/payments/55': { status: 204, body: null },
  ...o,
})
const main = (page: import('@playwright/test').Page) => page.getByTestId('main-button')

for (const [width, value] of [[390, '1000000000.00'], [320, '1000000000']] as const)
  test(`the largest amount is fully visible at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 })
    await openApp(page, { path: '/groups/12/settle', api: api() })
    const amount = page.getByRole('textbox', { name: 'Amount' })
    await expect(amount).toHaveValue('18.20')
    await amount.fill(value)
    await page.evaluate(() => document.fonts.ready)
    expect(await amount.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1)
  })

test('a failed Record payment scrolls its message into view', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 400 })
  await openApp(page, { path: '/groups/12/settle', api: api({ 'POST /api/groups/12/payments': apiError(400, 'validation', 'Could not save') }) })
  const amount = page.getByRole('textbox', { name: 'Amount' })
  await expect(amount).toHaveValue('18.20')
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  expect((await amount.boundingBox())!.y).toBeGreaterThan(400) // the message goes under this field: off-screen
  await main(page).click()
  const alert = page.getByRole('alert')
  await expect(alert).toBeInViewport({ ratio: 1 })
  const box = (await alert.boundingBox())!
  expect(box.y + box.height).toBeLessThanOrEqual((await main(page).boundingBox())!.y)
})

const dropPayment = (page: import('@playwright/test').Page) =>
  page.route('**/api/groups/12/payments', (route) =>
    route.request().method() === 'POST' ? route.abort() : route.fallback(),
  )

test('a dropped payment that did land shows the recorded screen', async ({ page }) => {
  await openApp(page, { path: '/groups/12/settle', api: api() })
  await dropPayment(page)
  await page.route('**/api/groups/12/payments?limit=20', (route) =>
    route.fulfill({ json: paymentPage([payment({ created_at: new Date().toISOString() })]) }),
  )
  await main(page).click()
  await expect(page.getByRole('heading', { name: 'Payment recorded' })).toBeVisible()
  await expect(page.getByText('You paid Wen S$18.20.')).toBeVisible()
})

test('a dropped payment that did not land says so and keeps the amount', async ({ page }) => {
  // The listed payment is identical but two hours old: not this one.
  await openApp(page, { path: '/groups/12/settle', api: api({ 'GET /api/groups/12/payments*': paymentPage([payment()]) }) })
  await dropPayment(page)
  await page.getByRole('textbox', { name: 'Amount' }).fill('18.20')
  await main(page).click()
  await expect(page.getByRole('alert')).toHaveText('We couldn’t confirm that saved. Check the group before trying again.')
  await expect(page.getByRole('textbox', { name: 'Amount' })).toHaveValue('18.20')
  await expect(main(page)).toHaveText('Record S$18.20 payment')
})

const hangPayment = async (page: import('@playwright/test').Page) => {
  await page.route('**/api/groups/12/payments', (route) =>
    route.request().method() === 'POST' ? new Promise<void>(() => {}) : route.fallback(),
  )
  const posted = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/groups/12/payments'))
  await main(page).click()
  await posted
}
const controls = (page: import('@playwright/test').Page) => [
  page.getByRole('radio', { name: 'I got paid' }),
  page.getByRole('radio', { name: /^Sam/ }),
  page.getByRole('textbox', { name: 'Amount' }),
]

test('a hung payment locks the form and Back until it gives up', async ({ page }) => {
  await page.clock.install()
  await openApp(page, { path: '/groups/12/settle', api: api({ 'GET /api/groups/12/payments*': paymentPage([]) }) })
  await hangPayment(page)
  for (const control of controls(page)) await expect(control).toBeDisabled()
  await page.getByTestId('back-button').click()
  await expect(page).toHaveURL(/\/groups\/12\/settle$/)
  await page.clock.fastForward(30_000)
  await expect(page.getByRole('alert')).toHaveText('We couldn’t confirm that saved. Check the group before trying again.')
  await expect(page.getByRole('textbox', { name: 'Amount' })).toHaveValue('18.20')
  for (const control of controls(page)) await expect(control).toBeEnabled()
  await page.getByTestId('back-button').click()
  await expect(page).toHaveURL(/\/groups\/12\/balances$/)
})

test('a hung payment that did land shows the recorded screen', async ({ page }) => {
  await page.clock.install()
  await openApp(page, { path: '/groups/12/settle', api: api() })
  await page.route('**/api/groups/12/payments?limit=20', (route) =>
    // the page clock is 30 s ahead by the time of the lookup
    route.fulfill({ json: paymentPage([payment({ created_at: new Date(Date.now() + 30_000).toISOString() })]) }),
  )
  await hangPayment(page)
  await page.clock.fastForward(30_000)
  await expect(page.getByRole('heading', { name: 'Payment recorded' })).toBeVisible()
})

test('a dropped Undo says so in plain words', async ({ page }) => {
  await openApp(page, { path: '/groups/12/settle', api: api() })
  await page.route('**/api/payments/55', (route) => route.abort())
  await main(page).click()
  await page.getByTestId('secondary-button').click()
  await expect(page.getByRole('alert')).toHaveText('We couldn’t reach PayMeLah. Check your connection and try again.')
})

/** Holds every later balances GET until `release()`. */
async function holdBalances(page: import('@playwright/test').Page) {
  let release = () => {}
  const held = new Promise<void>((done) => (release = done))
  await page.route('**/api/groups/12/balances', async (route) => {
    await held
    return route.fallback()
  })
  return () => release()
}

const statusLine = (page: import('@playwright/test').Page) => page.locator('main [role="status"]')
const CHECKING = 'Checking the latest balances…'
const OUT_OF_DATE = 'We couldn’t refresh balances, so this may be out of date.'
/** Back to the app after a while: stale queries refetch. */
const comeBack = async (page: import('@playwright/test').Page) => {
  await page.clock.fastForward('00:31')
  const refetch = page.waitForRequest((r) => r.url().endsWith('/api/groups/12/balances'))
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
  await refetch
}

for (const theme of ['light', 'dark'] as const)
  test(`Settle says when it is checking balances, and when it could not (${theme})`, async ({ page }) => {
    await page.clock.install()
    const app = await openApp(page, { path: '/groups/12/settle', theme, api: api() })
    await expect(statusLine(page)).toHaveText('')
    expect((await statusLine(page).boundingBox())?.height ?? 0).toBe(0)
    app.setApi('GET /api/groups/12/balances', apiError(500, 'internal'))
    const release = await holdBalances(page)
    await comeBack(page)
    await expect(statusLine(page)).toHaveText(CHECKING)
    expect(await a11yViolations(page)).toEqual([])
    release()
    await expect.poll(async () => {
      await page.clock.runFor(1_000) // past the one retry
      return statusLine(page).textContent()
    }).toBe(OUT_OF_DATE)
    await expect(page.getByRole('textbox', { name: 'Amount' })).toHaveValue('18.20')
    await expect(main(page)).toBeEnabled()
  })

test('the amount hint is already there to announce, and takes no room while empty', async ({ page }) => {
  await openApp(page, { path: '/groups/12/settle', api: api() })
  const amount = page.getByRole('textbox', { name: 'Amount' })
  await amount.fill('10')
  const live = page.locator('main [aria-live="polite"]:not([role="status"])')
  await expect(live).toHaveText('')
  expect((await live.boundingBox())?.height ?? 0).toBe(0)
  await expect(amount).not.toHaveAttribute('aria-describedby')
  await amount.fill('1.234')
  await expect(live).toHaveText('Use a number like 18.20.')
  await expect(amount).toHaveAccessibleDescription('Use a number like 18.20.')
})

test('a refused payment gives focus back to the amount', async ({ page }) => {
  await openApp(page, { path: '/groups/12/settle', api: api({ 'POST /api/groups/12/payments': apiError(400, 'validation', 'Could not save') }) })
  let release = () => {}
  const held = new Promise<void>((done) => (release = done))
  await page.route('**/api/groups/12/payments', async (route) => {
    if (route.request().method() === 'POST') await held
    return route.fallback()
  })
  const amount = page.getByRole('textbox', { name: 'Amount' })
  await amount.focus()
  const lock = page.locator('fieldset[role="none"]')
  await expect(lock).toHaveCSS('opacity', '1')
  await main(page).dispatchEvent('click') // as Telegram's native button: focus stays in the field
  await expect(amount).toBeDisabled()
  await expect(lock).toHaveCSS('opacity', '0.6')
  await expect(amount).not.toBeFocused()
  release()
  await expect(page.getByRole('alert')).toHaveText('Could not save')
  await expect(amount).toBeFocused()
  await expect(lock).toHaveCSS('opacity', '1')
})

test('Undo does not wait for a hung refetch, and Record waits for fresh balances', async ({ page }) => {
  await page.clock.install()
  const app = await openApp(page, { path: '/groups/12/settle', api: api() })
  const posts = countPosts(page)
  await expect(main(page)).toHaveText('Record S$18.20 payment')
  app.setApi('GET /api/groups/12/balances', FLAT_SETTLED)
  await main(page).click()
  await expect(page.getByRole('heading', { name: 'Paid up, shiok!' })).toBeVisible()
  app.setApi('GET /api/groups/12/balances', FLAT)
  const release = await holdBalances(page)
  const refetch = page.waitForRequest((r) => r.url().endsWith('/api/groups/12/balances'))
  await page.getByTestId('secondary-button').click()
  await refetch
  await page.clock.fastForward(3_000)
  await expect(page.getByRole('textbox', { name: 'Amount' })).toHaveValue('18.20')
  await expect(main(page)).toBeDisabled()
  await main(page).click({ force: true })
  expect(posts).toHaveLength(1)
  release()
  await expect(main(page)).toHaveText('Record S$18.20 payment')
  await expect(main(page)).toBeEnabled()
})

test('a later refetch keeps what the recorded screen last said', async ({ page }) => {
  await page.clock.install()
  const app = await openApp(page, { path: '/groups/12/settle', api: api() })
  await expect(main(page)).toHaveText('Record S$18.20 payment')
  app.setApi('GET /api/groups/12/balances', FLAT_SETTLED)
  await main(page).click()
  await expect(page.getByRole('heading', { name: 'Paid up, shiok!' })).toBeVisible()
  // A failed refetch marks the query invalidated, as returning to the app does in Telegram.
  app.setApi('GET /api/groups/12/balances', apiError(500, 'internal'))
  let failed = 0
  page.on('response', (r) => {
    if (r.status() === 500) failed += 1
  })
  await comeBack(page)
  await expect.poll(() => failed).toBe(1)
  await page.clock.runFor(2_000)
  await expect.poll(() => failed).toBe(2)
  await page.waitForTimeout(200) // let a wrong re-render happen
  await expect(page.getByRole('heading', { name: 'Paid up, shiok!' })).toBeVisible()
  await expect(page.getByText('Flat 12-34 is all square for you now.')).toBeVisible()
  app.setApi('GET /api/groups/12/balances', balances({ ...FLAT, debts: [debt(ASH, WEN, '5.00')] }))
  await comeBack(page)
  await expect(page.getByText('You still owe Wen S$5.00.')).toBeVisible()
})

test('a second payment does not show what was said after the first', async ({ page }) => {
  await page.clock.install()
  const app = await openApp(page, { path: '/groups/12/settle', api: api() })
  await expect(main(page)).toHaveText('Record S$18.20 payment')
  app.setApi('GET /api/groups/12/balances', FLAT_SETTLED)
  await main(page).click()
  await expect(page.getByRole('heading', { name: 'Paid up, shiok!' })).toBeVisible()
  app.setApi('GET /api/groups/12/balances', FLAT)
  await page.getByTestId('secondary-button').click()
  await expect(main(page)).toHaveText('Record S$18.20 payment')
  await expect(main(page)).toBeEnabled()
  await holdBalances(page)
  const refetch = page.waitForRequest((r) => r.url().endsWith('/api/groups/12/balances'))
  await main(page).click()
  await refetch
  await page.clock.fastForward(3_000)
  await expect(page.getByRole('heading', { name: 'Payment recorded' })).toBeVisible()
  await expect(page.getByText(/still owe|all square|All settled/)).toHaveCount(0)
})

test('a debt seen 6 minutes ago is not prefilled from the cache', async ({ page }) => {
  await page.clock.install()
  const app = await openApp(page, {
    path: '/groups/12/balances',
    api: addExpenseApi({ 'GET /api/groups/12/balances': FLAT }),
  })
  await expect(main(page)).toHaveText('Record a payment')
  await page.getByTestId('back-button').click()
  await expect(page).toHaveURL(/\/groups\/12$/)
  await page.clock.fastForward('06:00')

  app.setApi('GET /api/groups/12/balances', FLAT_SETTLED) // Wen recorded it meanwhile
  const release = await holdBalances(page)
  await page.getByRole('link', { name: 'Settle up' }).click()
  await expect(page).toHaveURL(/\/settle$/)
  await expect(page.getByRole('textbox', { name: 'Amount' })).toHaveCount(0)
  await expect(main(page)).toHaveCount(0)
  release()
  await expect(page.getByRole('textbox', { name: 'Amount' })).toHaveValue('')
  await expect(main(page)).toBeDisabled()
})

test('a hung balances refetch does not keep a recorded payment locked, or claim what is still owed', async ({ page }) => {
  await page.clock.install()
  const app = await openApp(page, { path: '/groups/12/settle', api: api() })
  await expect(main(page)).toHaveText('Record S$18.20 payment')
  app.setApi('GET /api/groups/12/balances', FLAT_SETTLED)
  const release = await holdBalances(page)
  const refetch = page.waitForRequest((r) => r.url().endsWith('/api/groups/12/balances'))
  await main(page).click()
  await refetch
  await page.clock.fastForward(3_000)
  await expect(page.getByRole('heading', { name: 'Payment recorded' })).toBeVisible()
  await expect(page.getByText('You paid Wen S$18.20.')).toBeVisible()
  await expect(page.getByText(/still owe|all square|All settled/)).toHaveCount(0)
  await expect(page.getByTestId('secondary-button')).toHaveText('Undo')
  release() // the refetch carried on: the screen catches up
  await expect(page.getByText('Flat 12-34 is all square for you now.')).toBeVisible()
})

/** Every POST sent from here on. */
function countPosts(page: import('@playwright/test').Page) {
  const sent: unknown[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST') sent.push(r.postDataJSON())
  })
  return sent
}

test('reopening Settle while the refetch hangs cannot record the paid debt again', async ({ page }) => {
  await page.clock.install()
  const app = await openApp(page, { path: '/groups/12/settle', api: addExpenseApi(api()) })
  const posts = countPosts(page)
  await expect(main(page)).toHaveText('Record S$18.20 payment')
  app.setApi('GET /api/groups/12/balances', FLAT_SETTLED)
  const release = await holdBalances(page)
  const refetch = page.waitForRequest((r) => r.url().endsWith('/api/groups/12/balances'))
  await main(page).click()
  await refetch
  await page.clock.fastForward(3_000)
  await main(page).click() // "Back to Flat 12-34"
  await page.getByRole('link', { name: 'Settle up' }).click()
  await expect(page.getByRole('textbox', { name: 'Amount' })).toHaveValue('18.20') // the cached debt
  await expect(main(page)).toBeDisabled()
  await main(page).click({ force: true })
  expect(posts).toHaveLength(1)
  release()
  await expect(page.getByRole('textbox', { name: 'Amount' })).toHaveValue('')
  await expect(main(page)).toBeDisabled()
  expect(posts).toHaveLength(1)
})

test('a cached debt cannot be recorded until it is fetched again', async ({ page }) => {
  await page.clock.install()
  const app = await openApp(page, {
    path: '/groups/12/balances',
    api: addExpenseApi(api()),
  })
  const posts = countPosts(page)
  await expect(main(page)).toHaveText('Record a payment')
  await page.getByTestId('back-button').click()
  await expect(page).toHaveURL(/\/groups\/12$/)
  await page.clock.fastForward('01:00')

  app.setApi('GET /api/groups/12/balances', balances({ ...FLAT, debts: [debt(ASH, WEN, '10.00')] }))
  const release = await holdBalances(page)
  await page.getByRole('link', { name: 'Settle up' }).click()
  await expect(page.getByRole('textbox', { name: 'Amount' })).toHaveValue('18.20')
  await expect(main(page)).toBeDisabled()
  await main(page).click({ force: true })
  expect(posts).toHaveLength(0)
  release()
  await expect(main(page)).toHaveText('Record S$10.00 payment')
  await main(page).click()
  await expect(page.getByTestId('secondary-button')).toHaveText('Undo')
  expect(posts).toEqual([{ from_user_id: 1001, to_user_id: 1005, amount: '10.00', currency: 'SGD' }])
})

test('after an unconfirmed payment, Record works again once balances are refetched', async ({ page }) => {
  await openApp(page, { path: '/groups/12/settle', api: api({ 'GET /api/groups/12/payments*': paymentPage([]) }) })
  const posts = countPosts(page)
  await expect(main(page)).toHaveText('Record S$18.20 payment')
  let dropped = false
  await page.route('**/api/groups/12/payments', (route) => {
    if (route.request().method() !== 'POST' || dropped) return route.fallback()
    dropped = true
    return route.abort()
  })
  const release = await holdBalances(page)
  await main(page).click()
  await expect(page.getByRole('alert')).toHaveText('We couldn’t confirm that saved. Check the group before trying again.')
  await expect(main(page)).toBeDisabled()
  await expect(page.getByRole('textbox', { name: 'Amount' })).toBeEnabled() // only the button waits
  release()
  await expect(main(page)).toHaveText('Record S$18.20 payment')
  await main(page).click()
  await expect(page.getByTestId('secondary-button')).toHaveText('Undo')
  expect(posts).toHaveLength(2)
})

for (const theme of ['light', 'dark'] as const) {
  test.describe(`Settle up (${theme})`, () => {
    test('Balances "Record a payment" lands here', async ({ page }) => {
      await openApp(page, { path: '/groups/12/balances', theme, api: api() })
      await main(page).click()
      await expect(page).toHaveURL(/\/groups\/12\/settle$/)
      await expect(page.getByRole('radio', { name: 'I paid' })).toHaveAttribute('aria-checked', 'true')
    })

    test('hero avatar for me shows my initials, label stays You', async ({ page }) => {
      await openApp(page, { path: '/groups/12/settle', theme, api: api() })
      const you = page.getByText('You', { exact: true })
      await expect(you).toBeVisible()
      await expect(you.locator('xpath=preceding-sibling::span')).toHaveText('A')
    })

    test('prefilled from the debt (13)', async ({ page }) => {
      await openApp(page, { path: '/groups/12/settle', theme, api: api() })
      await expect(page.getByRole('radio', { name: 'I paid' })).toHaveAttribute('aria-checked', 'true')
      await expect(page.getByText('Paying', { exact: true })).toBeVisible()
      await expect(page.getByRole('radio', { name: /^Wen/ })).toBeChecked()
      await expect(page.getByText('you owe S$18.20')).toHaveCSS('color', TONE_RGB.owe[theme])
      await expect(page.getByText('settled with you')).toBeVisible()
      await expect(page.getByRole('textbox', { name: 'Amount' })).toHaveValue('18.20')
      await expect(page.getByText('Full amount owed. Paying part? Just change it.')).toBeVisible()
      await expect(page.getByText('PayMeLah only keeps score. Pay Wen via PayNow, cash, whatever works.')).toBeVisible()
      await expect(main(page)).toHaveText('Record S$18.20 payment')
      await expect(page.getByTestId('back-button')).toBeVisible()
      await page.screenshot({ path: `test-results/13-settle-${theme}.png`, fullPage: true })
    })

    test('records and shows success (14)', async ({ page }) => {
      const app = await openApp(page, { path: '/groups/12/settle', theme, api: api() })
      await expect(main(page)).toHaveText('Record S$18.20 payment') // first GET done before swapping
      app.setApi('GET /api/groups/12/balances', FLAT_SETTLED)
      const req = page.waitForRequest((r) => r.url().endsWith('/api/groups/12/payments') && r.method() === 'POST')
      await main(page).click()
      expect((await req).postDataJSON()).toEqual({ from_user_id: 1001, to_user_id: 1005, amount: '18.20', currency: 'SGD' })
      await expect(page.getByRole('heading', { name: 'Paid up, shiok!' })).toBeVisible()
      await expect(page.getByText('You paid Wen S$18.20.')).toBeVisible()
      await expect(page.getByText('Flat 12-34 is all square for you now.')).toBeVisible()
      await expect(page.getByText('All settled in Flat 12-34')).toBeVisible()
      await expect(page.getByText('We’ve told Wen in the group chat.')).toBeVisible()
      await expect(page.getByTestId('secondary-button')).toHaveText('Undo')
      await expect(main(page)).toHaveText('Back to Flat 12-34')
      await expect(page.getByTestId('back-button')).toHaveCount(0) // Telegram shows Close
      await page.screenshot({ path: `test-results/14-recorded-${theme}.png`, fullPage: true })

      await expectToneColours(page, theme, ['brand-text'])
      if (theme === 'light') expect(await mangoOnWhite(page)).toEqual([])
      else await compareShot(page, '14D-payment-recorded')
    })

    test('Undo returns to the filled form', async ({ page }) => {
      const app = await openApp(page, { path: '/groups/12/settle', theme, api: api() })
      await expect(main(page)).toHaveText('Record S$18.20 payment')
      app.setApi('GET /api/groups/12/balances', FLAT_SETTLED) // debt gone after recording: only the frozen form can bring 18.20 back
      await main(page).click()
      const del = page.waitForRequest((r) => r.url().endsWith('/api/payments/55') && r.method() === 'DELETE')
      await page.getByTestId('secondary-button').click()
      await del
      await expect(main(page)).toHaveText('Record S$18.20 payment')
      await expect(page.getByRole('radio', { name: /^Wen/ })).toBeChecked()
    })

    test('Undo keeps an auto-picked "I got paid"', async ({ page }) => {
      const app = await openApp(page, { path: '/groups/12/settle', theme, api: api({ 'GET /api/groups/12/balances': SAM_OWES_ME }) })
      await expect(main(page)).toHaveText('Record S$7.50 payment')
      app.setApi('GET /api/groups/12/balances', FLAT_SETTLED) // no debts left: the auto pick alone would say "I paid"
      await main(page).click()
      const del = page.waitForRequest((r) => r.url().endsWith('/api/payments/55') && r.method() === 'DELETE')
      await page.getByTestId('secondary-button').click()
      await del
      await expect(page.getByRole('radio', { name: 'I got paid' })).toHaveAttribute('aria-checked', 'true')
      await expect(page.getByRole('radio', { name: /^Sam/ })).toBeChecked()
    })

    test('undo of an already-deleted payment', async ({ page }) => {
      await openApp(page, { path: '/groups/12/settle', theme, api: api({ 'DELETE /api/payments/55': apiError(404, 'not_found') }) })
      await main(page).click()
      await page.getByTestId('secondary-button').click()
      await expect(main(page)).toHaveText('Record S$18.20 payment')
      await expect(page.getByRole('heading', { name: 'Alamak, something broke' })).toHaveCount(0)
    })

    test('a failed undo shows the error and keeps the success view', async ({ page }) => {
      await openApp(page, { path: '/groups/12/settle', theme, api: api({ 'DELETE /api/payments/55': apiError(500, 'internal', 'Could not undo') }) })
      await main(page).click()
      await page.getByTestId('secondary-button').click()
      await expect(page.getByRole('alert')).toHaveText('Could not undo')
      await expect(page.getByRole('heading', { name: 'Payment recorded' }).or(page.getByRole('heading', { name: 'Paid up, shiok!' }))).toBeVisible()
    })

    test('double tap sends one POST', async ({ page }) => {
      let posts = 0
      page.on('request', (r) => {
        if (r.method() === 'POST') posts += 1
      })
      await openApp(page, { path: '/groups/12/settle', theme, api: api() })
      await expect(main(page)).toHaveText('Record S$18.20 payment')
      // Both clicks in one task, so no re-render can disable the button in between: only the ref guard stops #2.
      await page.evaluate(() => {
        const b = document.querySelector('[data-testid=main-button]') as HTMLElement
        b.click()
        b.click()
      })
      await expect(page.getByTestId('secondary-button')).toHaveText('Undo')
      expect(posts).toBe(1)
    })

    test('?to= someone I am square with', async ({ page }) => {
      await openApp(page, { path: '/groups/12/settle?to=1006', theme, api: api() })
      await expect(page.getByRole('radio', { name: /^Sam/ })).toBeChecked()
      await expect(page.getByRole('textbox', { name: 'Amount' })).toHaveValue('')
      await expect(main(page)).toBeDisabled()
      await expect(page.getByText('You’re square with Sam. Recording this means Sam owes you.')).toBeVisible()
      await page.getByRole('textbox', { name: 'Amount' }).fill('5')
      await expect(main(page)).toHaveText('Record S$5.00 payment')
      await expect(main(page)).toBeEnabled()
    })

    test('Settle up from All debts prefills the raw amount', async ({ page }) => {
      const RAW = balances({
        group_name: 'Flat 12-34',
        simplified: false,
        members: [memberBalance(ASH, '-10.00'), memberBalance(MEI, '10.00'), memberBalance(WEN, '0.00')],
        debts: [debt(ASH, MEI, '10.00')],
        my: { total_paid: '0.00', total_share: '10.00', net_balance: '-10.00', payments_sent: '0.00', payments_received: '0.00' },
      })
      const app = await openApp(page, { path: '/groups/12/balances', theme, api: api() })
      app.setApi('GET /api/groups/12/balances?simplified=false', RAW)
      await page.getByRole('button', { name: 'Change it here' }).click()
      await page.getByRole('dialog').getByText('All debts', { exact: true }).click()
      await page.getByRole('link', { name: /^Settle up with/ }).click()
      await expect(page).toHaveURL(/\/settle\?to=\d+&view=all$/)
      await expect(page.getByRole('textbox', { name: 'Amount' })).toHaveValue('10.00')
      await expect(main(page)).toHaveText('Record S$10.00 payment')
    })

    test('Settle up opens the view that was tapped when the default is All debts', async ({ page }) => {
      const ALL = balances({
        group_name: 'Flat 12-34',
        simplified: false,
        default_simplified: false,
        members: [memberBalance(ASH, '-10.00'), memberBalance(MEI, '10.00'), memberBalance(WEN, '0.00')],
        debts: [debt(ASH, MEI, '10.00')],
      })
      const SIMPLE = balances({ ...ALL, simplified: true, debts: [debt(ASH, WEN, '18.20')] })
      await openApp(page, {
        path: '/groups/12/balances', theme,
        api: api({
          'GET /api/groups/12/balances': ALL,
          'GET /api/groups/12/balances?simplified=false': ALL,
          'GET /api/groups/12/balances?simplified=true': SIMPLE,
        }),
      })
      const amount = page.getByRole('textbox', { name: 'Amount' })
      await page.getByRole('button', { name: 'Change it here' }).click()
      await page.getByRole('dialog').getByText('Simplified', { exact: true }).click()
      await page.getByRole('link', { name: 'Settle up with Wen' }).click()
      await expect(amount).toHaveValue('18.20')
      await expect(page).toHaveURL(/\/settle\?to=\d+&view=simplified$/)
      await expect(page.getByRole('radio', { name: /^Wen/ })).toBeChecked()
      await expect(main(page)).toHaveText('Record S$18.20 payment')

      // From the default view the link names none, so Settle up reuses what Balances already has.
      await page.getByTestId('back-button').click()
      await page.getByRole('link', { name: 'Settle up with Mei' }).click()
      await expect(amount).toHaveValue('10.00')
      await expect(page).toHaveURL(/\/settle\?to=\d+$/)
    })

    test('invalid amounts disable the button', async ({ page }) => {
      let posts = 0
      page.on('request', (r) => {
        if (r.method() === 'POST') posts += 1
      })
      await openApp(page, { path: '/groups/12/settle', theme, api: api() })
      const amount = page.getByRole('textbox', { name: 'Amount' })
      for (const bad of ['1.234', '0', '2000000000', 'abc', '18,50']) {
        await amount.fill(bad)
        await expect(main(page)).toBeDisabled()
        await main(page).click({ force: true })
      }
      await expect(page.getByText('Use a number like 18.20.')).toBeVisible()
      await expect(amount).toHaveAttribute('aria-invalid', 'true')
      await expect(amount).toHaveAccessibleDescription('Use a number like 18.20.')
      await amount.fill('2000000000')
      await expect(amount).toHaveAccessibleDescription('Max S$1,000,000,000.00 a bill')
      await amount.fill('1,234.5')
      await expect(main(page)).toHaveText('Record S$1,234.50 payment')
      expect(posts).toBe(0)
    })

    test('someone owes me: opens on "I got paid"', async ({ page }) => {
      await openApp(page, { path: '/groups/12/settle', theme, api: api({ 'GET /api/groups/12/balances': SAM_OWES_ME }) })
      await expect(page.getByRole('radio', { name: 'I got paid' })).toHaveAttribute('aria-checked', 'true')
      await expect(page.getByText('Paid by', { exact: true })).toBeVisible()
      await expect(page.getByRole('radio', { name: /^Sam/ })).toBeChecked()
      await expect(page.getByText('owes you S$7.50')).toHaveCSS('color', TONE_RGB.owed[theme])
      await expect(page.getByText('PayMeLah only keeps score. Record it once the money’s with you.')).toBeVisible()
      const req = page.waitForRequest((r) => r.url().endsWith('/api/groups/12/payments') && r.method() === 'POST')
      await main(page).click()
      expect((await req).postDataJSON()).toEqual({ from_user_id: 1006, to_user_id: 1001, amount: '7.50', currency: 'SGD' })
    })

    test('a duplicate (409) shows the reason and keeps the form', async ({ page }) => {
      const msg = 'An identical payment was just recorded. Please wait a moment before recording another.'
      await openApp(page, { path: '/groups/12/settle', theme, api: api({ 'POST /api/groups/12/payments': apiError(409, 'conflict', msg) }) })
      await main(page).click()
      await expect(page.getByRole('alert')).toHaveText(msg)
      await expect(main(page)).toHaveText('Record S$18.20 payment')
    })
  })
}
