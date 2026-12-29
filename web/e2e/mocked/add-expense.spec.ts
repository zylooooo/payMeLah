import type { Page } from '@playwright/test'
import { a11yViolations } from '../support/a11y'
import {
  BALI_MEMBERS, WEN, activityItem, addExpenseApi, apiError, expenseItem, expensePage, me, memberOut, userRef,
} from '../support/fixtures'
import { expect, openApp, test } from '../support/test'
import { compareShot, mangoOnWhite } from '../support/theme'

const PATH = '/groups/12/expenses/new'
const CREATED = { 'POST /api/groups/12/expenses': { status: 201, body: { id: 99, group_id: 12 } } }
const isPost = (r: { method(): string; url(): string }) => r.method() === 'POST' && r.url().endsWith('/api/groups/12/expenses')

/** Opens Add from Group home (so members are cached), then goes back. */
async function visitAddThenLeave(page: Page) {
  await page.clock.install()
  const app = await openApp(page, { path: '/groups/12', api: addExpenseApi() })
  await page.getByTestId('main-button').click()
  await expect(page.getByRole('button', { name: 'Between 4 people' })).toBeVisible()
  await page.getByTestId('back-button').click()
  await expect(page).toHaveURL(/\/groups\/12$/)
  return app
}
const WITH_WEN = { ...BALI_MEMBERS, members: [...BALI_MEMBERS.members, memberOut(WEN)] }

for (const [when, away] of [['1 minute', '01:00'], ['6 minutes', '06:00']] as const)
  test(`a member who joined ${when} ago is in the split`, async ({ page }) => {
    const app = await visitAddThenLeave(page)
    app.setApi('GET /api/groups/12/members', WITH_WEN)
    await page.clock.fastForward(away)
    await page.getByTestId('main-button').click()

    await expect(page.getByRole('button', { name: 'Between 5 people' })).toBeVisible()
    await expect(page.getByText('Split 5 ways')).toBeVisible()
  })

test('the form opens when the group goes stale while members are still loading', async ({ page }) => {
  await page.clock.install()
  await openApp(page, { path: '/groups/12', api: addExpenseApi() })
  await expect(page.getByTestId('main-button')).toBeVisible()
  let release = () => {}
  const held = new Promise<void>((done) => (release = done))
  await page.route('**/api/groups/12/members', async (route) => {
    await held
    return route.fallback()
  })
  await page.clock.fastForward('00:25') // the group is still fresh, so opening Add doesn't refetch it
  const asked = page.waitForRequest((r) => r.url().endsWith('/api/groups/12/members'))
  await page.getByTestId('main-button').click()
  await asked
  await page.clock.fastForward('00:10') // now it is stale, and nothing will fetch it again
  release()
  await expect(page.getByRole('button', { name: 'Between 4 people' })).toBeVisible()
})

test('offline with a stale member list shows loading, Back works, and reconnecting opens the form', async ({ page, context }) => {
  const app = await visitAddThenLeave(page)
  app.setApi('GET /api/groups/12/members', WITH_WEN)
  await page.clock.fastForward('01:00')
  await context.setOffline(true)
  await page.getByTestId('main-button').click()
  await expect(page.getByRole('status', { name: 'Loading' })).toBeVisible()
  await expect(page.getByLabel('Amount')).toHaveCount(0)
  await page.getByTestId('back-button').click()
  await expect(page).toHaveURL(/\/groups\/12$/)
  await page.getByTestId('main-button').click()
  await expect(page.getByRole('status', { name: 'Loading' })).toBeVisible()
  await context.setOffline(false)
  await expect(page.getByRole('button', { name: 'Between 5 people' })).toBeVisible()
})

test('the form waits for a stale member list, and Back works meanwhile', async ({ page }) => {
  await visitAddThenLeave(page)
  await page.clock.fastForward('01:00')
  await page.route('**/api/groups/12/members', () => new Promise<void>(() => {}))
  await page.getByTestId('main-button').click()
  await expect(page.getByRole('status', { name: 'Loading' })).toBeVisible()
  await expect(page.getByLabel('Amount')).toHaveCount(0)
  await page.getByTestId('back-button').click()
  await expect(page).toHaveURL(/\/groups\/12$/)
})

test('a stale member list that cannot be refreshed shows the error, not the form', async ({ page }) => {
  const app = await visitAddThenLeave(page)
  await page.clock.fastForward('01:00')
  app.setApi('GET /api/groups/12/members', apiError(500, 'internal'))
  await page.getByTestId('main-button').click()
  await expect(page.getByRole('status', { name: 'Loading' })).toBeVisible()
  await page.clock.runFor(2_000) // the one retry
  await expect(page.getByRole('heading', { name: 'Alamak, something broke' })).toBeVisible()
  await expect(page.getByLabel('Amount')).toHaveCount(0)

  app.setApi('GET /api/groups/12/members', WITH_WEN)
  await page.getByTestId('main-button').click() // Try again
  await expect(page.getByRole('button', { name: 'Between 5 people' })).toBeVisible()
})

test('an open form keeps what was typed when a later refetch fails', async ({ page }) => {
  await page.clock.install()
  const app = await openApp(page, { path: PATH, api: addExpenseApi() })
  await page.getByLabel('Amount').fill('84')
  app.setApi('GET /api/groups/12/members', apiError(500, 'internal'))
  await page.clock.fastForward('00:31')
  let failed = 0
  page.on('response', (r) => {
    if (r.status() === 500) failed += 1
  })
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange'))) // back to the app: refetch
  await expect.poll(() => failed).toBe(1)
  await page.clock.runFor(2_000)
  await expect.poll(() => failed).toBe(2)
  await expect(page.getByRole('heading', { name: 'Add expense' })).toBeVisible()
  await expect(page.getByLabel('Amount')).toHaveValue('84')
})

for (const [width, value] of [[390, '1000000000.00'], [320, '1000000000']] as const)
  test(`the largest amount is fully visible at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 })
    await openApp(page, { path: PATH, api: addExpenseApi() })
    const amount = page.getByLabel('Amount')
    await amount.fill(value)
    await page.evaluate(() => document.fonts.ready)
    expect(await amount.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1)
  })

test('the over-limit message fits under the amount at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 })
  await openApp(page, { path: PATH, api: addExpenseApi() })
  await page.getByLabel('Amount').fill('1000000001')
  await page.evaluate(() => document.fonts.ready)
  const message = (await page.getByText('Max S$1,000,000,000.00 a bill').boundingBox())!
  const phrase = (await page.getByText(/^Split /).first().boundingBox())!
  expect(message.y + message.height).toBeLessThanOrEqual(phrase.y)
  expect(message.x).toBeGreaterThanOrEqual(0)
  expect(message.x + message.width).toBeLessThanOrEqual(320)
  await expect(page.getByTestId('main-button')).toBeDisabled()
})

for (const theme of ['light', 'dark'] as const)
  test(`the over-limit message passes the contrast check (${theme})`, async ({ page }) => {
    await openApp(page, { path: PATH, theme, api: addExpenseApi() })
    await page.getByLabel('Amount').fill('1000000001')
    await expect(page.getByText('Max S$1,000,000,000.00 a bill')).toBeVisible()
    expect(await a11yViolations(page)).toEqual([])
  })

for (const [mode, field] of [['Exact','Amount for Mei Ling'], ['Items', 'Price of Item 1']] as const)
  test(`the over-limit message is fully visible in a narrow ${mode} field`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 })
    await openApp(page, { path: PATH, api: addExpenseApi() })
    await page.getByLabel('Amount').fill('84')
    await page.getByRole('button', { name: 'Split equally, change' }).click()
    await page.getByRole('radio', { name: mode }).check({ force: true })
    if (mode === 'Items') await page.getByRole('button', { name: '+ Add item' }).click()
    const input = page.getByLabel(field)
    await input.fill('1000000001')
    const message = page.getByText('Max S$1,000,000,000.00 a bill')
    await expect(message).toBeVisible()
    const box = (await message.boundingBox())!
    const label = (await input.locator('xpath=..').boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(label.x)
    expect(box.x + box.width).toBeLessThanOrEqual(label.x + label.width + 0.5)
    expect(await message.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1)
  })

for (const width of [390, 320])
  for (const [mode, field] of [['Exact', 'Amount for Mei Ling'], ['Items', 'Price of Item 1']] as const)
    test(`both “Did you mean” choices fit in the ${mode} field at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 700 })
      await openApp(page, { path: PATH, api: addExpenseApi() })
      await page.getByLabel('Amount').fill('84')
      await page.getByRole('button', { name: 'Split equally, change' }).click()
      await page.getByRole('radio', { name: mode }).check({ force: true })
      if (mode === 'Items') await page.getByRole('button', { name: '+ Add item' }).click()
      const input = page.getByLabel(field)
      for (const [typed, ...choices] of [['12,5', 'S$12.50', 'S$125.00'], ['12345678,5', 'S$12,345,678.50', 'S$123,456,785.00']]) {
        await input.fill(typed)
        for (const choice of choices) {
          const button = page.getByRole('button', { name: choice, exact: true })
          await expect(button).toBeVisible()
          const label = (await input.locator('xpath=..').boundingBox())!
          const box = (await button.boundingBox())!
          expect(box.x).toBeGreaterThanOrEqual(label.x)
          expect(box.x + box.width).toBeLessThanOrEqual(label.x + label.width + 0.5)
        }
      }
    })

test('a tap straight after an unclear amount still lands', async ({ page }) => {
  await openApp(page, { path: PATH, api: addExpenseApi() })
  const pill = page.getByRole('button', { name: /^Calculate with service charge/ })
  await page.getByLabel('Amount').fill('12,5')
  const before = (await pill.boundingBox())!
  // by hand: click() would re-aim if the prompt, shown as the field loses focus, moved the button
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2)
  await page.mouse.down()
  await page.mouse.up()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByText('Did you mean')).toBeVisible() // asked once the tap is through
})

test('both “Did you mean” choices for the big amount stay on a 320px screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 })
  await openApp(page, { path: PATH, api: addExpenseApi() })
  await page.getByLabel('Amount').fill('12345678,5')
  for (const choice of ['S$12,345,678.50', 'S$123,456,785.00']) {
    const button = page.getByRole('button', { name: choice, exact: true })
    await expect(button).toBeVisible()
    const box = (await button.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(320)
    expect(box.y + box.height).toBeLessThanOrEqual((await page.getByText(/^Split /).first().boundingBox())!.y)
  }
})

for (const width of [390, 320])
  for (const count of [4, 5, 12])
    test(`the Between row fits ${count} people at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 700 })
      const extra = Array.from({ length: count - 4 }, (_, i) => memberOut(userRef(1005 + i, `Friend ${i + 1}`)))
      const members = { ...BALI_MEMBERS, members: [...BALI_MEMBERS.members, ...extra] }
      await openApp(page, { path: PATH, api: addExpenseApi({ 'GET /api/groups/12/members': members }) })
      const row = page.getByRole('button', { name: `Between ${count} people`, exact: true })
      await expect(row.getByText(`${count} people`, { exact: true })).toBeVisible()
      // Very narrow screens drop the faces and keep the count.
      await expect(row.locator('span.rounded-full').filter({ visible: true })).toHaveCount(width < 360 ? 0 : 4)
      const more = row.getByText(/^\+\d+$/)
      if (count === 4) await expect(more).toHaveCount(0)
      else {
        await expect(more).toHaveText(`+${count - 4}`)
        await expect(more).toBeVisible({ visible: width >= 360 })
        await expect(row.locator('[aria-hidden="true"]').filter({ has: page.getByText(`+${count - 4}`, { exact: true }) })).toHaveCount(1)
      }
      expect(await row.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0)
      expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false)
    })

// Sheets cover the mock header, so press the stand-in Back with a synthetic click.
const pressBack = (page: Page) => page.getByTestId('back-button').dispatchEvent('click')

test('Back with a sheet open closes the sheet and keeps the form', async ({ page }) => {
  await openApp(page, { path: PATH, api: addExpenseApi() })
  await page.getByLabel('Amount').fill('84')
  await page.getByLabel('What was it for?').fill('Kopi')
  await page.getByRole('button', { name: 'Paid by you, change' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await pressBack(page)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).toHaveURL(/\/expenses\/new$/)
  await expect(page.getByLabel('Amount')).toHaveValue('84')
})

test('Back on a changed form asks; Cancel keeps it, OK leaves', async ({ page }) => {
  await openApp(page, { path: PATH, api: addExpenseApi() })
  await page.getByLabel('Amount').fill('84')
  const asked: string[] = []
  page.once('dialog', (d) => {
    asked.push(d.message())
    void d.dismiss()
  })
  await pressBack(page)
  await expect.poll(() => asked).toEqual(['Discard this expense?\n\nWhat you’ve typed will be lost.'])
  await expect(page).toHaveURL(/\/expenses\/new$/)
  await expect(page.getByLabel('Amount')).toHaveValue('84')
  page.once('dialog', (d) => void d.accept())
  await pressBack(page)
  await expect(page).toHaveURL(/\/groups\/12$/)
})

test('Back on an untouched form leaves without asking', async ({ page }) => {
  await openApp(page, { path: PATH, api: addExpenseApi() })
  let asked = 0
  page.on('dialog', (d) => {
    asked += 1
    void d.dismiss()
  })
  await expect(page.getByRole('heading', { name: 'Add expense' })).toBeVisible()
  await pressBack(page)
  await expect(page).toHaveURL(/\/groups\/12$/)
  expect(asked).toBe(0)
})

test('nothing can be changed while a save is running; a failure unlocks it all', async ({ page }) => {
  await openApp(page, { path: PATH, api: addExpenseApi({ 'POST /api/groups/12/expenses': apiError(400, 'bad_request') }) })
  let release = () => {}
  const held = new Promise<void>((done) => (release = done))
  await page.route('**/api/groups/12/expenses', async (route) => {
    if (route.request().method() === 'POST') await held
    return route.fallback()
  })
  await page.getByLabel('Amount').fill('84')
  await page.getByLabel('What was it for?').fill('Kopi')
  await page.getByTestId('main-button').click()

  const controls = [
    page.getByLabel('Amount'),
    page.getByLabel('What was it for?'),
    page.getByRole('button', { name: 'Paid by you, change' }),
    page.getByRole('button', { name: 'Currency SGD, change' }),
    page.getByRole('button', { name: 'Calculator' }),
    page.getByRole('button', { name: /^Calculate with service charge/ }),
    page.getByRole('radio', { name: 'Food & Drink' }),
    page.getByLabel('Date'),
  ]
  for (const control of controls) await expect(control).toBeDisabled()

  release()
  await expect(page.getByRole('alert')).toBeVisible()
  for (const control of controls) await expect(control).toBeEnabled()
  await expect(page.getByLabel('Amount')).toHaveValue('84')
  await expect(page.getByLabel('What was it for?')).toHaveValue('Kopi')
  await expect(page.getByRole('button', { name: 'Paid by you, change' })).toBeVisible()
})

test('Save is not offered under an open payer or currency sheet', async ({ page }) => {
  await openApp(page, { path: PATH, api: addExpenseApi() })
  await page.getByLabel('Amount').fill('84')
  const main = page.getByTestId('main-button')
  for (const opener of ['Paid by you, change', 'Currency SGD, change']) {
    await expect(main).toBeEnabled()
    await page.getByRole('button', { name: opener }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await expect(main).toHaveCount(0)
    await pressBack(page)
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
})

for (const theme of ['light', 'dark'] as const) {
  test.describe(`Add expense (${theme})`, () => {
    test('"Split by items" nudge opens Items once, then stays gone on this device', async ({ page }) => {
      await openApp(page, { path: PATH, theme, api: addExpenseApi() })
      const nudge = page.getByRole('button', { name: 'Split by items' })
      await expect(nudge).toHaveCount(0) // no amount yet
      await page.getByLabel('Amount').fill('84')
      await expect(page.getByText('Ordered different things?')).toBeVisible()
      await nudge.click()
      await expect(page.getByRole('radio', { name: 'Items' })).toBeChecked()
      await expect(page.getByText(/Tax, service and discounts are spread for you/)).toBeVisible()
      await page.getByRole('radio', { name: 'Equal' }).check({ force: true })
      await page.getByTestId('main-button').click() // Done: back on the form, same visit
      await expect(page.getByText('Ordered different things?')).toHaveCount(0)
      await page.reload()
      await page.goto(page.url().replace(/\?step=split$/, ''))
      await page.getByLabel('Amount').fill('84')
      await expect(page.getByText('Ordered different things?')).toHaveCount(0)
    })

    test('fresh form: everyone in, me paying, Save disabled until an amount (03)', async ({ page }) => {
      await openApp(page, { path: PATH, theme, api: addExpenseApi() })
      const main = page.getByTestId('main-button')
      await expect(page.getByRole('heading', { name: 'Add expense' })).toBeVisible()
      await expect(page.getByText('Bali Trip')).toBeVisible()
      await expect(main).toHaveText('Save expense')
      await expect(main).toBeDisabled()
      await expect(page.getByTestId('back-button')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Currency SGD, change' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Paid by you, change' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Split equally, change' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Between 4 people' })).toBeVisible()
      await expect(page.getByRole('radio', { name: 'Other' })).toBeChecked()
      await expect(page.locator('html')).toHaveAttribute('data-closing-confirmation', 'false')

      await page.getByLabel('Amount').fill('84')
      await expect(page.getByText('Split 4 ways ≈ S$21.00 each')).toBeVisible()
      await expect(main).toBeEnabled()
      await expect(page.locator('html')).toHaveAttribute('data-closing-confirmation', 'true')
      await page.screenshot({ path: `test-results/03-add-expense-${theme}.png`, fullPage: true })

      if (theme === 'light') expect(await mangoOnWhite(page)).toEqual([])
      else await compareShot(page, '03D-add-expense')
    })

    test('saves the Figma 03 expense and lands on Group home', async ({ page }) => {
      await openApp(page, { path: PATH, theme, api: addExpenseApi(CREATED) })
      await page.getByLabel('Amount').fill('84.00')
      await page.getByLabel('What was it for?').fill('Chicken rice & kopi')
      await page.getByRole('radio', { name: 'Food & Drink' }).check({ force: true }) // sr-only radio inside its label chip
      const posted = page.waitForRequest(isPost)
      await page.getByTestId('main-button').click()
      expect((await posted).postDataJSON()).toEqual({
        description: 'Chicken rice & kopi', amount: '84.00', currency: 'SGD', category: 'food_and_drink',
        expense_date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), payer_id: 1001, split_type: 'equal',
        participants: [{ user_id: 1001 }, { user_id: 1002 }, { user_id: 1003 }, { user_id: 1004 }],
      })
      await expect(page).toHaveURL(/\/groups\/12$/)
      await expect(page.locator('html')).toHaveAttribute('data-closing-confirmation', 'false')
    })

    test('someone else paid', async ({ page }) => {
      await openApp(page, { path: PATH, theme, api: addExpenseApi(CREATED) })
      await page.getByRole('button', { name: 'Paid by you, change' }).click()
      await page.getByRole('dialog').getByRole('button', { name: /Mei Ling/ }).click()
      await expect(page.getByRole('button', { name: 'Paid by Mei Ling, change' })).toBeVisible()
      await page.getByLabel('Amount').fill('30')
      const posted = page.waitForRequest(isPost)
      await page.getByTestId('main-button').click()
      expect((await posted).postDataJSON().payer_id).toBe(1002)
    })

    test('a double-fired Save creates exactly one expense', async ({ page }) => {
      await openApp(page, { path: PATH, theme, api: addExpenseApi() })
      let posts = 0
      await page.route('**/api/groups/12/expenses', async (route) => {
        if (route.request().method() !== 'POST') return route.fallback()
        posts += 1
        await new Promise((r) => setTimeout(r, 300))
        return route.fulfill({ status: 201, json: { id: 99, group_id: 12 } })
      })
      await page.getByLabel('Amount').fill('84')
      // Two clicks in one task, before React re-renders: what a native MainButton double-fire looks like.
      await page.getByTestId('main-button').evaluate((b: HTMLButtonElement) => { b.click(); b.click() })
      await expect(page).toHaveURL(/\/groups\/12$/)
      expect(posts).toBe(1)
    })

    test('a failed save explains and keeps everything', async ({ page }) => {
      await openApp(page, {
        path: PATH, theme,
        api: addExpenseApi({ 'POST /api/groups/12/expenses': apiError(422, 'validation', 'Payer and participants must be members of this group.') }),
      })
      await page.getByLabel('Amount').fill('84')
      await page.getByTestId('main-button').click()
      await expect(page.getByRole('alert')).toHaveText('Something doesn’t add up. Check the amount and the split, then try again.')
      await expect(page.getByLabel('Amount')).toHaveValue('84')
      await expect(page).toHaveURL(/\/expenses\/new$/)
      await expect(page.locator('html')).toHaveAttribute('data-closing-confirmation', 'true')
    })

    test('a pasted amount keeps the number the user meant', async ({ page }) => {
      await openApp(page, { path: PATH, theme, api: addExpenseApi() })
      await page.getByLabel('Amount').fill('S$1,234.50')
      await expect(page.getByLabel('Amount')).toHaveValue('1234.50')
    })

    test('unknown group shows the not-found view', async ({ page }) => {
      await openApp(page, {
        path: '/groups/404/expenses/new', theme,
        api: { 'GET /api/me': me(), 'GET /api/groups/404': apiError(404, 'not_found'), 'GET /api/groups/404/members': apiError(404, 'not_found') },
      })
      await expect(page.getByRole('heading', { name: 'Can’t find this group' })).toBeVisible()
      await expect(page.getByLabel('Amount')).toHaveCount(0) // Plan 2's NotFoundView, not a dead form
      await expect(page.getByRole('heading', { name: 'Add expense' })).toHaveCount(0)
    })
  })
}

const UNCONFIRMED = 'We couldn’t confirm that saved. Check the group before trying again.'
const OFFLINE_BANNER = 'You’re offline. We’ll refresh when you’re back.'

/** The POST gets no answer; everything else is mocked as usual. */
const dropPost = (page: Page) =>
  page.route('**/api/groups/12/expenses', (route) =>
    route.request().method() === 'POST' ? route.abort() : route.fallback(),
  )

test.describe('a bad connection', () => {
  test('dropped save that did not land keeps the form and says so', async ({ page }) => {
    const app = await openApp(page, { path: '/groups/12', api: addExpenseApi({ 'GET /api/activity': [] }) })
    await page.getByTestId('main-button').click() // Group home is now cached, without the expense
    await dropPost(page)
    await page.getByLabel('Amount').fill('84')
    await page.getByLabel('What was it for?').fill('Late supper')
    const looked = page.waitForRequest((r) => r.url().includes('/api/activity'))
    await page.getByTestId('main-button').click()
    expect(new URL((await looked).url()).searchParams.get('group_id')).toBe('12')
    await expect(page.getByRole('alert')).toHaveText(UNCONFIRMED)
    await expect(page.getByLabel('Amount')).toHaveValue('84')
    await expect(page.getByLabel('What was it for?')).toHaveValue('Late supper')

    // It lands late: the group must be fetched again, not served from the 30 s cache.
    app.setApi('GET /api/groups/12/expenses*', expensePage([expenseItem({ id: 99, description: 'Late supper' })]))
    page.once('dialog', (d) => void d.accept())
    await pressBack(page)
    await expect(page).toHaveURL(/\/groups\/12$/)
    await expect(page.getByText('Late supper')).toBeVisible()
  })

  test('dropped save that did land goes to the group', async ({ page }) => {
    await openApp(page, { path: PATH, api: addExpenseApi() })
    await dropPost(page)
    await page.route('**/api/activity?*', (route) =>
      route.fulfill({
        json: [activityItem({
          description: 'Kopi', amount: '84.00', payer: { id: 1001, display_name: 'Ash Loo', username: 'ash' },
          created_at: new Date().toISOString(),
        })],
      }),
    )
    await page.getByLabel('Amount').fill('84')
    await page.getByLabel('What was it for?').fill('Kopi')
    await page.getByTestId('main-button').click()
    await expect(page).toHaveURL(/\/groups\/12$/)
  })

  test('a save that hangs gives up after 30 seconds and Back works again', async ({ page }) => {
    await page.clock.install()
    await openApp(page, { path: PATH, api: addExpenseApi({ 'GET /api/activity': [] }) })
    await page.route('**/api/groups/12/expenses', (route) =>
      route.request().method() === 'POST' ? new Promise<void>(() => {}) : route.fallback(),
    )
    await page.getByLabel('Amount').fill('84')
    const posted = page.waitForRequest(isPost)
    await page.getByTestId('main-button').click()
    await posted
    await page.clock.fastForward(30_000)
    await expect(page.getByRole('alert')).toHaveText(UNCONFIRMED)
    await expect(page.getByLabel('Amount')).toHaveValue('84')
    page.once('dialog', (d) => void d.accept())
    await pressBack(page)
    await expect(page).toHaveURL(/\/groups\/12$/)
  })

  for (const theme of ['light', 'dark'] as const)
    test(`offline shows the banner and Save fails at once (${theme})`, async ({ page, context }) => {
      await openApp(page, { path: PATH, theme, api: addExpenseApi() })
      let posts = 0
      page.on('request', (r) => {
        if (isPost(r)) posts += 1
      })
      await page.getByLabel('Amount').fill('84')
      const banner = page.getByText(OFFLINE_BANNER)
      await expect(banner).toHaveCount(0)
      await context.setOffline(true)
      await expect(banner).toBeVisible()
      const title = (await page.getByRole('heading', { name: 'Add expense' }).boundingBox())!
      const box = (await banner.boundingBox())!
      expect(box.y + box.height).toBeLessThanOrEqual(title.y)
      await expect(page.getByTestId('back-button')).toBeInViewport()
      await page.getByTestId('main-button').click()
      await expect(page.getByRole('alert')).toHaveText('You’re offline, so nothing was saved.')
      await expect(page.getByLabel('Amount')).toHaveValue('84')
      expect(await a11yViolations(page)).toEqual([])
      await context.setOffline(false)
      await expect(banner).toHaveCount(0)
      await page.waitForTimeout(500) // a paused save would be sent now
      expect(posts).toBe(0)
    })
})

test.describe('a failed save on a short screen', () => {
  test.use({ viewport: { width: 390, height: 600 } })

  // A 4xx: a refusal shows at once. A 5xx would be looked up first.
  const failing = () => addExpenseApi({ 'POST /api/groups/12/expenses': apiError(400, 'bad_request') })
  const scrollY = (page: Page) => page.evaluate(() => window.scrollY)

  /** In view, and not under the fixed bottom bar. */
  async function expectSeen(page: Page) {
    const alert = page.getByRole('alert')
    await expect(alert).toBeInViewport({ ratio: 1 })
    const box = (await alert.boundingBox())!
    expect(box.y + box.height).toBeLessThanOrEqual((await page.getByTestId('main-button').boundingBox())!.y)
  }

  async function failSave(page: Page) {
    await openApp(page, { path: PATH, api: failing() })
    await page.getByLabel('Amount').fill('84')
    await page.evaluate(() => window.scrollTo(0, 0))
    expect(await scrollY(page)).toBe(0) // the message goes last, below the fold from here
    await page.getByTestId('main-button').click()
    await expect(page.getByRole('alert')).toBeAttached()
  }

  test('scrolls its message into view and leaves focus alone', async ({ page }) => {
    await openApp(page, { path: PATH, api: failing() })
    let release = () => {}
    const held = new Promise<void>((done) => (release = done))
    await page.route('**/api/groups/12/expenses', async (route) => {
      if (route.request().method() === 'POST') await held
      return route.fallback()
    })
    const amount = page.getByLabel('Amount')
    await amount.fill('84')
    await page.evaluate(() => window.scrollTo(0, 0))
    // Telegram's native Save leaves focus in the field; a click on the stand-in would move it.
    await page.getByTestId('main-button').dispatchEvent('click')
    const lock = page.locator('fieldset[role="none"]')
    await expect(amount).toBeDisabled()
    await expect(lock).toHaveCSS('opacity', '0.6')
    await expect(amount).not.toBeFocused() // the lock took it
    release()
    await expectSeen(page)
    expect(await scrollY(page)).toBeGreaterThan(0)
    await expect(amount).toBeFocused() // given back, without scrolling away from the message
    await expect(lock).toHaveCSS('opacity', '1')
    await expectSeen(page)
  })

  test('the same failure again is a new message, scrolled to again', async ({ page }) => {
    await failSave(page)
    await expectSeen(page)
    await page.getByRole('alert').evaluate((e) => e.setAttribute('data-first', ''))
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.getByTestId('main-button').click()
    await expect(page.locator('[role=alert]:not([data-first])')).toHaveCount(1)
    await expectSeen(page)
  })

  test('Split does not open while saving, so a failure is seen', async ({ page }) => {
    await openApp(page, { path: PATH, api: failing() })
    let release = () => {}
    const held = new Promise<void>((done) => (release = done))
    await page.route('**/api/groups/12/expenses', async (route) => {
      if (route.request().method() === 'POST') await held
      return route.fallback()
    })
    await page.getByLabel('Amount').fill('84')
    await page.getByTestId('main-button').click()
    await expect(page.getByTestId('main-button')).toBeDisabled() // saving

    for (const name of ['Split equally, change', 'Between 4 people', 'Split by items']) {
      await page.getByRole('button', { name }).click({ force: true }) // locked: the tap must do nothing
      await expect(page.getByRole('heading', { name: 'Add expense' })).toBeVisible()
      await expect(page).toHaveURL(/\/expenses\/new$/)
    }
    // the nudge must not have switched the split type either
    await expect(page.getByRole('button', { name: 'Split equally, change' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Split by items' })).toBeVisible()

    await page.evaluate(() => window.scrollTo(0, 0))
    release()
    await expectSeen(page)
  })

  test('back from Split returns to your place, not to the message', async ({ page }) => {
    await failSave(page)
    await expectSeen(page)
    const errorY = await scrollY(page)
    const split = page.getByRole('button', { name: 'Split equally, change' })
    await split.evaluate((e) => window.scrollBy(0, e.getBoundingClientRect().top - 450))
    const y = await scrollY(page)
    expect(y).not.toBe(errorY)
    await split.click()
    await expect(page.getByRole('heading', { name: 'Split' })).toBeVisible()
    await page.getByTestId('back-button').click()
    await expect(page.getByRole('alert')).toBeAttached()
    await expect.poll(() => scrollY(page)).toBe(y)
  })
})

// The form is its own file, fetched ahead of time so tapping Add expense doesn't wait for it.
const FORM_FILE = '**/src/screens/expense/ExpenseFormScreen.tsx*'

test('Add expense from a group opens with no skeleton once the form file is prefetched', async ({ page }) => {
  await page.clock.install() // nothing below goes stale
  await openApp(page, { path: '/groups/12', api: addExpenseApi() })
  await page.waitForLoadState('networkidle') // the prefetch
  await expect(page.getByTestId('main-button')).toBeVisible()
  const go = (path: string) => page.evaluate((p) => history.pushState(null, '', p), path)
  await go('/groups/12/members') // caches the member list, so only the form file could show a skeleton
  await expect(page.getByText('Mei Ling')).toBeVisible()
  await go('/groups/12')
  await expect(page.getByTestId('main-button')).toHaveText('Add expense')
  await page.evaluate(() => {
    new MutationObserver(() => {
      if (document.querySelector('[aria-label="Loading"]')) document.documentElement.dataset.skeleton = 'seen'
    }).observe(document.body, { childList: true, subtree: true })
  })
  await page.getByTestId('main-button').click()
  await expect(page.getByLabel('Amount')).toBeVisible()
  await expect(page.locator('html')).not.toHaveAttribute('data-skeleton')
})

test('a form file that fails to load shows the error, Back works, and Try again reloads it', async ({ page }) => {
  await page.route(FORM_FILE, (route) => route.abort())
  await openApp(page, { path: '/groups/12', api: addExpenseApi() })
  await page.getByTestId('main-button').click()
  await expect(page.getByRole('heading', { name: 'Alamak, something broke' })).toBeVisible()
  await expect(page.getByText("We couldn't load the expense form just now.")).toBeVisible()
  await page.getByTestId('back-button').click()
  await expect(page).toHaveURL(/\/groups\/12$/)

  await page.getByTestId('main-button').click()
  await expect(page.getByRole('heading', { name: 'Alamak, something broke' })).toBeVisible()
  await page.unroute(FORM_FILE)
  await page.getByTestId('main-button').click() // Try again
  await expect(page.getByRole('heading', { name: 'Add expense' })).toBeVisible()
  await expect(page).toHaveURL(/\/groups\/12\/expenses\/new$/)
})

/** From Group home, taps Add expense while the form file is blocked. */
async function openBrokenForm(page: Page) {
  await page.route(FORM_FILE, (route) => route.abort())
  await openApp(page, { path: '/groups/12', api: addExpenseApi() })
  await page.getByTestId('main-button').click()
  await expect(page.getByRole('heading', { name: 'Alamak, something broke' })).toBeVisible()
}

test('Try again while offline keeps the app on screen', async ({ page, context }) => {
  await openBrokenForm(page)
  await page.evaluate(() => ((window as { __samePage?: boolean }).__samePage = true))
  await context.setOffline(true)
  await page.getByTestId('main-button').click() // Try again
  await page.waitForTimeout(1_000) // let a wrong reload happen
  await expect(page.getByRole('heading', { name: 'Alamak, something broke' })).toBeVisible()
  expect(await page.evaluate(() => (window as { __samePage?: boolean }).__samePage)).toBe(true)
})

test('a slow form file shows loading, Back works, then the form appears', async ({ page }) => {
  let release = () => {}
  const held = new Promise<void>((done) => (release = done))
  await page.route(FORM_FILE, async (route) => {
    await held
    return route.continue()
  })
  await openApp(page, { path: '/groups/12', api: addExpenseApi() })
  await page.getByTestId('main-button').click()
  await expect(page.getByRole('status', { name: 'Loading' })).toBeVisible()
  await page.getByTestId('back-button').click()
  await expect(page).toHaveURL(/\/groups\/12$/)

  await page.getByTestId('main-button').click()
  await expect(page.getByRole('status', { name: 'Loading' })).toBeVisible()
  release()
  await expect(page.getByRole('heading', { name: 'Add expense' })).toBeVisible()
})

test('typed input survives coming back to the app', async ({ page }) => {
  await page.clock.install()
  await openApp(page, { path: PATH, api: addExpenseApi() })
  await page.getByLabel('Amount').fill('84')
  await page.clock.fastForward('00:31')
  const refetched = page.waitForResponse((r) => r.url().endsWith('/api/groups/12/members'))
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
  await refetched
  await expect(page.getByLabel('Amount')).toHaveValue('84')
})
