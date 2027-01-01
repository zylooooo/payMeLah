import type { Page } from '@playwright/test'
import { expect, openApp, test } from '../support/test'
import { a11yViolations } from '../support/a11y'
import { compareShot, expectToneColours, mangoOnWhite } from '../support/theme'
import {
  ASH, JUN, KAI, MEI, PRIYA, TONE_RGB, WEN, apiError, balances, categoryBill, debt, expenseDetail, expensePage, groupDetail, homeApi, me, memberBalance, paymentPage,
  userRef,
} from '../support/fixtures'

// Figma 11: Ash is owed by four people; Jun was nudged 6h ago (18h left).
const SIMPLIFIED = balances({
  members: [
    memberBalance(ASH, '126.40'), memberBalance(MEI, '-30.00'), memberBalance(JUN, '-42.40'),
    memberBalance(KAI, '-42.00'), memberBalance(PRIYA, '-12.00'),
  ],
  debts: [debt(MEI, ASH, '30.00'), debt(JUN, ASH, '42.40', 64800), debt(KAI, ASH, '42.00'), debt(PRIYA, ASH, '12.00')],
  simplified_count: 4,
  my: { total_paid: '200.00', total_share: '73.60', net_balance: '126.40', payments_sent: '0.00', payments_received: '0.00' },
})
// Figma 12: the same group, raw (five debts, so simplifying would cut it to 4).
const ALL_DEBTS = balances({
  ...SIMPLIFIED,
  simplified: false,
  debts: [
    debt(MEI, ASH, '30.00'), debt(JUN, ASH, '54.40', 64800), debt(KAI, ASH, '42.00'),
    debt(PRIYA, JUN, '12.00'), debt(PRIYA, MEI, '5.00'),
  ],
})
const api = (o: Record<string, unknown> = {}) => ({
  'GET /api/me': me(),
  'GET /api/groups/12/balances': SIMPLIFIED,
  ...o,
})
const row = (page: import('@playwright/test').Page, name: string) => page.getByRole('listitem').filter({ hasText: name })
const changeView = (page: Page) => page.getByRole('button', { name: 'Change it here' })
const viewSheet = (page: Page) => page.getByRole('dialog', { name: 'How debts are shown' })
/** A tap on an option's row; the radio itself is hidden under it. */
const tapOption = (page: Page, name: 'Simplified' | 'All debts') =>
  viewSheet(page).locator('label').getByText(name, { exact: true }).click()
async function pickView(page: Page, name: 'Simplified' | 'All debts') {
  await changeView(page).click()
  await tapOption(page, name)
  await expect(viewSheet(page)).toHaveCount(0)
}
const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true })
const section = (page: Page, name: string) => page.locator('section').filter({ has: heading(page, name) })
const openWorking = (page: Page) => page.getByText('How this is worked out').click()
/** Counts balances requests from now on. */
function countBalanceGets(page: Page) {
  const seen: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'GET' && /\/api\/groups\/12\/balances(\?.*)?$/.test(r.url())) seen.push(r.url())
  })
  return seen
}

test('people come before the working', async ({ page }) => {
  const both = {
    ...SIMPLIFIED,
    debts: [debt(ASH, WEN, '5.00'), debt(MEI, ASH, '30.00'), debt(PRIYA, JUN, '4.00')],
    categories: [{ category: 'transport', total: '60.00', my_share: '12.00' }],
  }
  await openApp(page, { path: '/groups/12/balances', api: api({ 'GET /api/groups/12/balances': both }) })
  const title = page.getByRole('heading', { level: 1, name: 'You get back S$126.40', exact: true })
  await expect(title.locator('[aria-hidden]')).toHaveText('You get back S$126.40') // after the count-up, and no "+"
  // The final amount is real text for screen readers, not only a label.
  await expect(title.locator('.sr-only')).toHaveText('You get back S$126.40')
  await expect(title).not.toHaveAttribute('aria-label')
  const lefts: number[] = []
  for (const name of ['You owe', 'Owes you', 'Between others', 'Where it went'])
    lefts.push((await heading(page, name).boundingBox())!.x)
  expect(lefts).toEqual(Array(4).fill(lefts[0]))
  const order = [
    page.getByText('Bali Trip', { exact: true }),
    title,
    page.getByText('Showing simplified debts.'),
    heading(page, 'You owe'),
    heading(page, 'Owes you'),
    heading(page, 'Between others'),
    page.getByText('How this is worked out'),
    heading(page, 'Where it went'),
  ]
  const tops: number[] = []
  for (const el of order) tops.push((await el.boundingBox())!.y)
  expect(tops).toEqual([...tops].sort((a, b) => a - b))

  await expect(page.getByText('You paid', { exact: true })).toBeHidden()
  await openWorking(page)
  await expect(page.getByText('You paid', { exact: true })).toBeVisible()
  await expect(page.getByRole('term').filter({ hasText: /^Net$/ })).toBeVisible()
  await expect(page.getByText('Your share 37% of what you paid · 63% comes back')).toBeVisible()
  await expect(page.getByRole('radio', { name: 'Simplified' })).toHaveCount(0)
})

test('a section total shows only for more than one person', async ({ page }) => {
  const one = { ...SIMPLIFIED, debts: [debt(ASH, WEN, '5.00'), debt(MEI, ASH, '30.00')] }
  const app = await openApp(page, { path: '/groups/12/balances', api: api({ 'GET /api/groups/12/balances': one }) })
  await expect(section(page, 'Owes you').getByRole('listitem')).toHaveCount(1)
  await expect(section(page, 'Owes you').getByTestId('section-total')).toHaveCount(0)
  await expect(section(page, 'You owe').getByText('S$5.00', { exact: true })).toHaveCount(1) // the row only

  app.setApi('GET /api/groups/12/balances', {
    ...SIMPLIFIED,
    debts: [debt(ASH, WEN, '5.00'), debt(ASH, KAI, '3.00'), debt(MEI, ASH, '30.00'), debt(JUN, ASH, '12.00')],
  })
  await page.reload()
  await expect(section(page, 'Owes you').getByTestId('section-total')).toHaveText('S$42.00')
  await expect(section(page, 'You owe').getByText('S$8.00', { exact: true })).toBeVisible()
})

test('Change it here switches the view', async ({ page }) => {
  const app = await openApp(page, { path: '/groups/12/balances', api: api() })
  app.setApi('GET /api/groups/12/balances?simplified=false', ALL_DEBTS)
  await expect(page.getByText('Showing simplified debts.')).toBeVisible()
  const gets = countBalanceGets(page)

  await changeView(page).click()
  await expect(viewSheet(page).getByRole('radio', { name: 'Simplified' })).toBeChecked()
  // The option already chosen just closes the sheet.
  await tapOption(page, 'Simplified')
  await expect(viewSheet(page)).toHaveCount(0)
  await expect(changeView(page)).toBeFocused()
  expect(gets).toEqual([])

  await pickView(page, 'All debts')
  await expect(page.getByText('Showing all debts.')).toBeVisible()
  await expect(changeView(page)).toBeFocused()
  expect(gets).toHaveLength(1)
  expect(gets[0]).toMatch(/\?simplified=false$/)
})

test('a slow switch says it is loading', async ({ page }) => {
  await openApp(page, { path: '/groups/12/balances', api: api() })
  await expect(page.getByText('Showing simplified debts.')).toBeVisible()
  let release!: () => void
  const gate = new Promise<void>((r) => (release = r))
  await page.route(/\/balances\?simplified=false$/, async (route) => {
    await gate
    return route.fulfill({ json: ALL_DEBTS })
  })
  await pickView(page, 'All debts')
  await expect(page.getByText('Loading all debts…')).toBeVisible()
  await expect(row(page, 'Jun Wei').getByText('S$42.40', { exact: true })).toBeVisible() // the old view's rows
  await expect(page.getByRole('heading', { name: 'Between others' })).toHaveCount(0)
  await expect(changeView(page)).toHaveAttribute('aria-disabled', 'true')
  await expect(changeView(page)).toBeFocused()
  await changeView(page).click({ force: true })
  await expect(page.getByRole('dialog')).toHaveCount(0)

  release()
  await expect(page.getByText('Showing all debts.')).toBeVisible()
  await expect(row(page, 'Jun Wei').first().getByText('S$54.40', { exact: true })).toBeVisible()
  await expect(changeView(page)).toHaveAttribute('aria-disabled', 'false')
  await expect(changeView(page)).toBeFocused()
})

test('Back closes the view sheet, not the screen', async ({ page }) => {
  await openApp(page, { path: '/groups/12/balances', api: api() })
  await changeView(page).click()
  await expect(viewSheet(page)).toBeVisible()
  // The sheet covers the mock header, so press the stand-in Back with a synthetic click.
  await page.getByTestId('back-button').dispatchEvent('click')
  await expect(viewSheet(page)).toHaveCount(0)
  await expect(page).toHaveURL(/\/groups\/12\/balances$/)
  await expect(changeView(page)).toBeFocused()
})

test('all square in simplified can still show all debts', async ({ page }) => {
  const square = balances({ members: [memberBalance(ASH, '0.00'), memberBalance(MEI, '0.00'), memberBalance(WEN, '0.00')] })
  const app = await openApp(page, { path: '/groups/12/balances', api: api({ 'GET /api/groups/12/balances': square }) })
  app.setApi('GET /api/groups/12/balances?simplified=false', {
    ...square,
    simplified: false,
    debts: [debt(ASH, MEI, '5.00'), debt(MEI, WEN, '5.00'), debt(WEN, ASH, '5.00')],
  })
  await expect(heading(page, 'Steady lah, all square!')).toBeVisible()
  await pickView(page, 'All debts')
  await expect(page.getByRole('heading', { level: 1, name: 'All square', exact: true }).locator('[aria-hidden]')).toHaveText('All square')
  await expect(page.getByRole('listitem')).toHaveCount(3)
  await expect(changeView(page)).toBeFocused() // the line stayed put while the page around it changed
})

test('a missing exchange rate is still mentioned', async ({ page }) => {
  const missing = { ...SIMPLIFIED, conversion_warnings: ['IDR'] }
  await openApp(page, { path: '/groups/12/balances', api: api({ 'GET /api/groups/12/balances': missing }) })
  await expect(page.getByText('Couldn’t get rates for IDR. Those amounts may be off.')).toBeVisible()
})

test('the rows never move while the amount counts up', async ({ page }) => {
  // S$1,234.50 is one the title wraps for at 360px, but only once the count has grown.
  const big = { ...SIMPLIFIED, my: { ...SIMPLIFIED.my, net_balance: '1234.50' } }
  await page.setViewportSize({ width: 360, height: 844 })
  await page.addInitScript(() => {
    const seen: { top: number; title: string }[] = []
    Object.assign(window, { seen })
    const sample = () => {
      const first = document.querySelector('section') // offsetTop ignores the rows' entrance translate
      const title = document.querySelector('h1 [aria-hidden]')
      if (first && title && document.fonts.status === 'loaded') seen.push({ top: first.offsetTop, title: title.textContent! })
      requestAnimationFrame(sample)
    }
    requestAnimationFrame(sample)
  })
  await openApp(page, { path: '/groups/12/balances', api: api({ 'GET /api/groups/12/balances': big }) })
  await expect(page.locator('h1 [aria-hidden]')).toHaveText('You get back S$1,234.50')
  const seen = await page.evaluate(() => (window as unknown as { seen: { top: number; title: string }[] }).seen)
  expect(new Set(seen.map((s) => s.title)).size, 'sampled during the count').toBeGreaterThan(1)
  expect([...new Set(seen.map((s) => s.top))]).toHaveLength(1)
})

for (const [sign, label] of [['', 'You get back'], ['-', 'You owe']] as const)
  test(`the title is not cut at 320px (${label})`, async ({ page }) => {
    const groupName = 'A'.repeat(40)
    const big = {
      ...SIMPLIFIED,
      group_name: groupName,
      my: { ...SIMPLIFIED.my, net_balance: `${sign}1000000000.00` },
    }
    await page.setViewportSize({ width: 320, height: 844 })
    await openApp(page, { path: '/groups/12/balances', api: api({ 'GET /api/groups/12/balances': big }) })
    const title = page.getByRole('heading', { level: 1, name: `${label} S$1,000,000,000.00`, exact: true })
    await expect(title.locator('[aria-hidden]')).toHaveText(`${label} S$1,000,000,000.00`)
    await page.evaluate(() => document.fonts.ready)
    for (const el of [page.getByText(groupName, { exact: true }), title.getByText('S$1,000,000,000.00', { exact: true })]) {
      const box = await textBox(el)
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(320)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  })

test('the largest group total fits inside the donut', async ({ page }) => {
  const categories = [{ category: 'transport', total: '1000000000.00', my_share: '12.00' }]
  await openApp(page, { path: '/groups/12/balances', api: api({ 'GET /api/groups/12/balances': { ...SIMPLIFIED, categories } }) })
  const label = page.getByTestId('donut-centre').getByText('S$1,000,000,000.00')
  await label.scrollIntoViewIfNeeded()
  await expect(label).toBeVisible() // after the count-up
  await page.evaluate(() => document.fonts.ready)
  expect((await label.boundingBox())!.width).toBeLessThanOrEqual(106)
})

type Box = { x: number; y: number; width: number; height: number }
const inside = (a: Box, b: Box) => a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width + 0.5 && a.y + a.height <= b.y + b.height + 0.5
// The drawn text, not the element's box: an amount that spills out of a squeezed column keeps a narrow box.
const textBox = (el: import('@playwright/test').Locator) =>
  el.evaluate((e) => {
    const r = document.createRange()
    r.selectNodeContents(e)
    const { x, y, width, height } = r.getBoundingClientRect()
    return { x, y, width, height }
  })

for (const width of [390, 320])
  for (const name of ['Wei Ling Tan', 'Christopher Balasubramaniam', 'A'.repeat(40)])
    test(`"${name.slice(0, 12)}" is not cut at ${width}px`, async ({ page }) => {
      const them = { ...MEI, id: 2001, display_name: name }
      const simplified = balances({
        debts: [
          debt(them, ASH, '1000000000.00', 64800), debt({ ...them, id: 2002 }, ASH, '30.00'),
          debt(ASH, them, '1000.90'), debt(them, MEI, '1000000000.00'),
        ],
        simplified_count: 4,
      })
      await page.setViewportSize({ width, height: 844 })
      const app = await openApp(page, { path: '/groups/12/balances', api: api({ 'GET /api/groups/12/balances': simplified }) })
      app.setApi('GET /api/groups/12/balances?simplified=false', { ...simplified, simplified: false })
      const rows = page.getByRole('listitem').filter({ hasText: name })
      for (const view of ['Simplified', 'All debts'] as const) {
        await pickView(page, view)
        await expect(rows).toHaveCount(4)
        if (view === 'All debts') await expect(page.getByRole('button', { name: /^See bills with/ })).toHaveCount(3)
        await page.evaluate(() => document.fonts.ready)
        await page.waitForTimeout(800) // rows rise in

        const named = rows.getByText(name)
        for (const el of await named.all()) {
          expect(await el.evaluate((e) => e.scrollWidth <= e.clientWidth && getComputedStyle(e).textOverflow !== 'ellipsis')).toBe(true)
        }
        await expect(named).toHaveCount(4) // once per row
        let dropped = 0
        for (const li of await rows.all()) {
          const card = (await li.boundingBox())!
          const amount = li.getByText(/^S\$[\d,]+\.\d\d$/)
          const amountBox = await textBox(amount)
          expect(inside(amountBox, card)).toBe(true)
          expect(amountBox.height).toBeLessThan(32) // one line
          const action = li.getByText('Nudged · 18h')
            .or(li.getByRole('button', { name: /^Nudge / }))
            .or(li.getByRole('link', { name: /^Settle up with/ }))
          const betweenOthers = (await li.textContent())!.includes(`${name} owes Mei Ling`)
          await expect(action).toHaveCount(betweenOthers ? 0 : 1)
          if (betweenOthers) continue
          const actionBox = (await action.boundingBox())!
          expect(inside(actionBox, card)).toBe(true)
          const column = (await amount.locator('..').boundingBox())!
          if (actionBox.y >= column.y + column.height) {
            dropped += 1 // second line: starts at the name's left edge
            const nameBox = (await li.getByText(name, { exact: true }).boundingBox())!
            expect(Math.abs(actionBox.x - nameBox.x)).toBeLessThanOrEqual(1)
          } else {
            // Beside: the amount ends before the action starts, even where their heights don't meet.
            expect(amountBox.x + amountBox.width, 'amount runs into the action').toBeLessThanOrEqual(actionBox.x)
          }
        }
        if (width === 320) expect(dropped).toBeGreaterThan(0) // S$1bn can't sit beside "Nudged · 18h"
        // The words stay at narrow widths.
        await expect(page.getByRole('button', { name: /^Nudge / })).toHaveText('Nudge', { useInnerText: true })
        const settle = page.getByRole('link', { name: /^Settle up with/ })
        await expect(settle).toHaveText('Settle up', { useInnerText: true })
        // An ordinary amount keeps Settle up beside it.
        const ordinary = await textBox(page.getByRole('listitem').getByText('S$1,000.90', { exact: true }))
        expect((await settle.boundingBox())!.x).toBeGreaterThanOrEqual(ordinary.x + ordinary.width)
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
      }
    })

test('a row reads as one sentence to a screen reader', async ({ page }) => {
  await openApp(page, { path: '/groups/12/balances', api: api() })
  await expect(row(page, 'Mei Ling')).toContainText('Mei Ling, owes you S$30.00')
  expect((await row(page, 'Mei Ling').getByText('owes you').boundingBox())!.width).toBe(1) // not drawn
})

// ---------- Long lists in a steady order ----------
// The server sends smallest first here, so the screen's own order shows.
const folk = (i: number) => userRef(2000 + i, `Person ${i}`)
const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1)
/** `n` people who each owe me; person i owes S$i.00 unless `amount` says otherwise. */
const owing = (n: number, amount: (i: number) => number = (i) => i, o: Record<string, unknown> = {}) =>
  balances({ debts: range(n).map((i) => debt(folk(i), ASH, `${amount(i)}.00`)), simplified_count: n, ...o })
const rowsOf = (page: Page, title: string) => section(page, title).getByRole('listitem')
const named = (...ids: number[]) => ids.map((i) => new RegExp(`Person ${i}(?!\\d)`))
const goTo = (page: Page, path: string) => page.evaluate((p) => history.pushState(null, '', p), path)
/** Back to the app after a while: stale queries refetch. */
async function comeBack(page: Page) {
  await page.clock.fastForward('00:31')
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
}

test('six people all show; seven show five and Show all 7', async ({ page }) => {
  const app = await openApp(page, { path: '/groups/12/balances', api: api({ 'GET /api/groups/12/balances': owing(6) }) })
  const rows = rowsOf(page, 'Owes you')
  await expect(rows).toHaveText(named(6, 5, 4, 3, 2, 1))
  await expect(page.getByRole('button', { name: /^Show / })).toHaveCount(0)

  app.setApi('GET /api/groups/12/balances', owing(7))
  await page.reload()
  await expect(rows).toHaveText(named(7, 6, 5, 4, 3))
  await expect(section(page, 'Owes you').getByTestId('section-total')).toHaveText('S$28.00') // all seven
  await expect(rows.nth(4)).toHaveClass(/animate-rise/)
  await expect(rows.nth(4)).toHaveCSS('animation-delay', '0.16s')

  const more = page.getByRole('button', { name: 'Show all 7' })
  await expect(more).toHaveAttribute('aria-expanded', 'false')
  await more.click()
  await expect(rows).toHaveText(named(7, 6, 5, 4, 3, 2, 1))
  for (const i of [5, 6]) await expect(rows.nth(i)).not.toHaveClass(/animate-rise/)
  const fewer = page.getByRole('button', { name: 'Show fewer' })
  await expect(fewer).toHaveAttribute('aria-expanded', 'true')
  await expect(fewer).toBeFocused()
  await fewer.click()
  await expect(rows).toHaveText(named(7, 6, 5, 4, 3))
  await expect(more).toBeFocused()
})

test('a nudged person stays put, then moves down on the next visit', async ({ page }) => {
  const before = owing(3)
  const app = await openApp(page, {
    path: '/groups/12/balances',
    api: api({
      'GET /api/groups/12/balances': before,
      'POST /api/groups/12/nudges': { status: 204, body: null },
      'GET /api/groups/12': groupDetail(),
      'GET /api/groups/12/expenses*': expensePage([]),
      'GET /api/groups/12/payments*': paymentPage([]),
    }),
  })
  const rows = rowsOf(page, 'Owes you')
  await expect(rows).toHaveText(named(3, 2, 1))
  app.setApi('GET /api/groups/12/balances', {
    ...before,
    debts: before.debts.map((d) => (d.from_user.id === folk(3).id ? { ...d, nudge_retry_after_seconds: 86400 } : d)),
  })
  await page.getByRole('button', { name: 'Nudge Person 3' }).click()
  await expect(rows.first().getByText('Nudged · 24h')).toBeVisible()
  await expect(rows).toHaveText(named(3, 2, 1))

  await page.getByTestId('back-button').click()
  await page.getByRole('link', { name: 'Balances' }).click()
  await expect(rows).toHaveText(named(2, 1, 3))
})

test('a refresh with new amounts does not move rows; a new debt goes last', async ({ page }) => {
  await page.clock.install()
  const app = await openApp(page, { path: '/groups/12/balances', api: api({ 'GET /api/groups/12/balances': owing(3) }) })
  const rows = rowsOf(page, 'Owes you')
  await expect(rows).toHaveText(named(3, 2, 1))
  // Person 1 now owes the most, and Person 4 is new and owes even more.
  app.setApi('GET /api/groups/12/balances', owing(4, (i) => [50, 2, 3, 90][i - 1]))
  await comeBack(page)
  await expect(rows.filter({ hasText: 'S$50.00' })).toHaveCount(1)
  await expect(rows).toHaveText(named(3, 2, 1, 4))
})

test('each view keeps its own order for the visit, and Show all closes on a switch', async ({ page }) => {
  const app = await openApp(page, { path: '/groups/12/balances', api: api({ 'GET /api/groups/12/balances': owing(7) }) })
  app.setApi('GET /api/groups/12/balances?simplified=false', owing(7, (i) => 8 - i, { simplified: false }))
  const rows = rowsOf(page, 'Owes you')
  await page.getByRole('button', { name: 'Show all 7' }).click()
  await expect(rows).toHaveText(named(7, 6, 5, 4, 3, 2, 1))

  const hold = async (re: RegExp) => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    await page.route(re, async (route) => {
      await gate
      return route.fallback()
    })
    return release
  }
  const releaseAll = await hold(/\/balances\?simplified=false$/)
  await pickView(page, 'All debts')
  await expect(page.getByText('Loading all debts…')).toBeVisible()
  await expect(rows).toHaveText(named(7, 6, 5, 4, 3, 2, 1)) // still the old view's rows, order and length
  releaseAll()
  await expect(page.getByText('Showing all debts.')).toBeVisible()
  await expect(rows).toHaveText(named(1, 2, 3, 4, 5))

  // Simplified comes back with the amounts turned round: the order held from earlier in the visit wins.
  app.setApi('GET /api/groups/12/balances?simplified=true', owing(7, (i) => 80 - i))
  const releaseSimplified = await hold(/\/balances\?simplified=true$/)
  await pickView(page, 'Simplified')
  await expect(page.getByText('Loading simplified debts…')).toBeVisible()
  await expect(rows).toHaveText(named(1, 2, 3, 4, 5))
  releaseSimplified()
  await expect(page.getByText('Showing simplified debts.')).toBeVisible()
  await expect(rows.filter({ hasText: 'S$73.00' })).toHaveCount(1)
  await expect(rows).toHaveText(named(7, 6, 5, 4, 3))
})

test('another group starts afresh', async ({ page }) => {
  const app = await openApp(page, { path: '/groups/12/balances', api: api({ 'GET /api/groups/12/balances': owing(7) }) })
  app.setApi('GET /api/groups/12/balances?simplified=false', owing(7, (i) => i, { simplified: false }))
  app.setApi('GET /api/groups/13/balances', owing(7, (i) => 8 - i, { group_id: 13, group_name: 'Flat' }))
  app.setApi('GET /api/groups/13/balances?simplified=false', owing(7, (i) => i, { group_id: 13, simplified: false }))
  await pickView(page, 'All debts')
  await expect(page.getByText('Showing all debts.')).toBeVisible()
  await page.getByRole('button', { name: 'Show all 7' }).click()
  await expect(rowsOf(page, 'Owes you')).toHaveText(named(7, 6, 5, 4, 3, 2, 1))

  await goTo(page, '/groups/13/balances')
  await expect(page.getByText('Flat', { exact: true })).toBeVisible()
  await expect(page.getByText('Showing simplified debts.')).toBeVisible()
  await expect(rowsOf(page, 'Owes you')).toHaveText(named(1, 2, 3, 4, 5))
  await expect(page.getByRole('button', { name: 'Show all 7' })).toHaveAttribute('aria-expanded', 'false')
})

test('Between others follows the same rules', async ({ page }) => {
  await page.clock.install()
  const others = (amount: (i: number) => number) =>
    balances({ debts: range(7).map((i) => debt(folk(i), WEN, `${amount(i)}.00`)), simplified_count: 7 })
  const app = await openApp(page, {
    path: '/groups/12/balances',
    api: api({ 'GET /api/groups/12/balances': others((i) => i) }),
  })
  const rows = rowsOf(page, 'Between others')
  await expect(rows).toHaveText(named(7, 6, 5, 4, 3))
  await expect(section(page, 'Between others').getByTestId('section-total')).toHaveCount(0)
  await page.getByRole('button', { name: 'Show all 7' }).click()
  await expect(rows).toHaveText(named(7, 6, 5, 4, 3, 2, 1))
  app.setApi('GET /api/groups/12/balances', others((i) => 80 - i))
  await comeBack(page)
  await expect(rows.filter({ hasText: 'S$79.00' })).toHaveCount(1)
  await expect(rows).toHaveText(named(7, 6, 5, 4, 3, 2, 1)) // same order, still expanded
})

test('a list that opened in full stays in full when a seventh person arrives', async ({ page }) => {
  await page.clock.install()
  const app = await openApp(page, { path: '/groups/12/balances', api: api({ 'GET /api/groups/12/balances': owing(6) }) })
  const rows = rowsOf(page, 'Owes you')
  await expect(rows).toHaveText(named(6, 5, 4, 3, 2, 1))
  const sixth = page.getByRole('button', { name: 'Nudge Person 1' })
  await sixth.focus()
  app.setApi('GET /api/groups/12/balances', owing(7))
  await comeBack(page)
  await expect(page.getByRole('button', { name: 'Show fewer' })).toBeVisible()
  await expect(rows).toHaveText(named(6, 5, 4, 3, 2, 1, 7))
  await expect(sixth).toBeFocused()

  // And it still folds when asked, including after shrinking and growing again.
  await page.getByRole('button', { name: 'Show fewer' }).click()
  await expect(rows).toHaveText(named(6, 5, 4, 3, 2))
  app.setApi('GET /api/groups/12/balances', owing(6))
  await comeBack(page)
  await expect(rows).toHaveText(named(6, 5, 4, 3, 2, 1))
  app.setApi('GET /api/groups/12/balances', owing(7))
  await comeBack(page)
  await expect(rows).toHaveText(named(6, 5, 4, 3, 2, 1, 7))
})

test('rows already on screen do not replay their entrance when the list shrinks', async ({ page }) => {
  await page.clock.install()
  const app = await openApp(page, { path: '/groups/12/balances', api: api({ 'GET /api/groups/12/balances': owing(8) }) })
  const rows = rowsOf(page, 'Owes you')
  await page.getByRole('button', { name: 'Show all 8' }).click()
  await expect(rows).toHaveText(named(8, 7, 6, 5, 4, 3, 2, 1))
  const motion = () =>
    rows.evaluateAll((els) =>
      els.map((e) => ({
        rise: e.classList.contains('animate-rise'),
        running: e.getAnimations().some((a) => a.playState === 'running'),
      })),
    )
  const still = (...rise: boolean[]) => rise.map((r) => ({ rise: r, running: false }))
  await expect.poll(motion).toEqual(still(true, true, true, true, true, false, false, false))

  app.setApi('GET /api/groups/12/balances', owing(7)) // the top row is paid off, so the rest move up one place
  await comeBack(page)
  await expect(rows).toHaveText(named(7, 6, 5, 4, 3, 2, 1))
  expect(await motion()).toEqual(still(true, true, true, true, false, false, false))

  app.setApi('GET /api/groups/12/balances', owing(6))
  await comeBack(page)
  await expect(rows).toHaveText(named(6, 5, 4, 3, 2, 1))
  expect(await motion()).toEqual(still(true, true, true, false, false, false))
})

test('a failed view switch shows the error, and Try again lands on the view asked for', async ({ page }) => {
  const app = await openApp(page, { path: '/groups/12/balances', api: api() })
  app.setApi('GET /api/groups/12/balances?simplified=false', apiError(500, 'internal', 'boom'))
  await pickView(page, 'All debts')
  await expect(heading(page, 'Alamak, something broke')).toBeVisible()
  app.setApi('GET /api/groups/12/balances?simplified=false', ALL_DEBTS)
  await page.getByTestId('main-button').click()
  await expect(page.getByText('Showing all debts.')).toBeVisible()
})

test('the rate warning sits right under the view line, above the first section', async ({ page }) => {
  const missing = { ...SIMPLIFIED, conversion_warnings: ['IDR'] }
  await openApp(page, { path: '/groups/12/balances', api: api({ 'GET /api/groups/12/balances': missing }) })
  const warning = page.getByText('Couldn’t get rates for IDR. Those amounts may be off.')
  await expect(warning).toBeVisible()
  const line = (await page.getByText('Showing simplified debts.').locator('..').boundingBox())!
  const warn = (await warning.boundingBox())!
  const first = (await heading(page, 'Owes you').boundingBox())!
  expect(warn.y - (line.y + line.height)).toBeGreaterThanOrEqual(0)
  expect(warn.y - (line.y + line.height)).toBeLessThanOrEqual(16) // the column's gap: nothing in between
  expect(warn.y + warn.height).toBeLessThanOrEqual(first.y)
})

test('the settled screen is not cut at 320px', async ({ page }) => {
  const groupName = 'A'.repeat(40)
  await page.setViewportSize({ width: 320, height: 844 })
  await openApp(page, {
    path: '/groups/12/balances',
    api: api({ 'GET /api/groups/12/balances': balances({ group_name: groupName }) }),
  })
  const text = page.getByText(`Nobody owes anybody in ${groupName}.`)
  await expect(text).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  const box = await textBox(text)
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(320)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
})

for (const theme of ['light', 'dark'] as const) {
  test.describe(`Balances (${theme})`, () => {
    test('simplified view (11)', async ({ page }) => {
      await openApp(page, { path: '/groups/12/balances', theme, api: api() })
      await expect(page.getByText('Showing simplified debts.')).toBeVisible()
      await expect(heading(page, 'Owes you')).toBeVisible()
      await expect(section(page, 'Owes you').getByTestId('section-total')).toHaveText('S$126.40')
      await expect(row(page, 'Mei Ling').getByText('S$30.00', { exact: true })).toHaveCSS('color', TONE_RGB.owed[theme])
      await expect(row(page, 'Mei Ling').getByRole('button', { name: 'Nudge Mei Ling' })).toBeVisible()
      await expect(row(page, 'Jun Wei').getByText('Nudged · 18h')).toBeVisible()
      await expect(row(page, 'Jun Wei').getByRole('button')).toHaveCount(0)
      const title = page.getByRole('heading', { level: 1, name: 'You get back S$126.40', exact: true })
      await expect(title.getByText('S$126.40', { exact: true })).toHaveCSS('color', TONE_RGB.owed[theme])
      await openWorking(page)
      const dl = page.locator('dl')
      await expect(dl.locator('div').filter({ has: page.getByRole('term').filter({ hasText: 'Your share of bills' }) }).getByRole('definition'))
        .toHaveText('−S$73.60')
      await expect(dl.locator('div').filter({ has: page.getByRole('term').filter({ hasText: /^Net$/ }) }).getByRole('definition'))
        .toHaveText('+S$126.40')
      await expect(page.getByText('Payments you made')).toHaveCount(0)
      await expect(
        page.getByText('Your share 37% of what you paid · 63% comes back'),
      ).toBeVisible()
      await expect(page.getByText('Everyone’s net')).toHaveCount(0)
      await expect(page.getByTestId('main-button')).toHaveText('Record a payment')
      await page.screenshot({ path: `test-results/11-balances-${theme}.png`, fullPage: true })

      await expectToneColours(page, theme, ['owed', 'brand-text'])
      if (theme === 'light') expect(await mangoOnWhite(page)).toEqual([])
      else await compareShot(page, '11D-balances')
    })

    test('all debts view (12)', async ({ page }) => {
      const app = await openApp(page, { path: '/groups/12/balances', theme, api: api() })
      app.setApi('GET /api/groups/12/balances?simplified=false', ALL_DEBTS)
      await pickView(page, 'All debts')
      await expect(page.getByText('Showing all debts.')).toBeVisible()
      await expect(page.getByText('Between others', { exact: true })).toBeVisible()
      await expect(row(page, 'Priya owes Jun Wei')).toContainText('S$12.00')
      await expect(page.getByText('Everyone’s net')).toHaveCount(0)
      await page.screenshot({ path: `test-results/12-all-debts-${theme}.png`, fullPage: true })
      // Ends with the sheet open, so axe checks it too.
      await changeView(page).click()
      await expect(viewSheet(page).getByRole('radio', { name: 'All debts' })).toBeChecked()
      await expect(viewSheet(page).getByRole('radio', { name: 'All debts' }))
        .toHaveAccessibleDescription('Every debt as recorded. You can open the bills behind each one.')
      await expect(viewSheet(page).getByRole('radio', { name: 'Simplified' }))
        .toHaveAccessibleDescription('Fewest payments, same totals. Simplifying would cut this to 4 payments.')
    })

    const item = (id: number, amount: string, o: Record<string, unknown> = {}) =>
      ({ kind: 'expense', id, amount, date: '2026-12-01', description: `Dinner ${id}`, category: 'food_and_drink', ...o })
    const PAIR = {
      currency: 'SGD', total: '30.00',
      items: [
        item(1, '6.00'), item(2, '6.00'), item(3, '6.00'), item(4, '6.00'), item(5, '5.00'), item(6, '6.00', { description: null }),
        item(9, '-5.00', { kind: 'payment', description: null, category: null }),
      ],
    }
    const allDebtsApp = async (page: import('@playwright/test').Page, theme: 'light' | 'dark', pair: unknown) => {
      const app = await openApp(page, { path: '/groups/12/balances', theme, api: api() })
      app.setApi('GET /api/groups/12/balances?simplified=false', ALL_DEBTS)
      app.setApi('GET /api/groups/12/balances/with/1002', pair)
      await pickView(page, 'All debts')
      return page.getByRole('button', { name: /Mei Ling/, expanded: false })
    }

    test('all debts: a row expands to its bills and payments', async ({ page }) => {
      const trigger = await allDebtsApp(page, theme, PAIR)
      await trigger.click()
      await expect(page.getByRole('button', { name: /Mei Ling/, expanded: true })).toBeVisible()
      await expect(page.getByTestId('pair-item')).toHaveCount(5)
      await expect(row(page, 'Mei Ling').getByText('See 6 bills · 1 payment')).toBeVisible()
      await page.getByRole('button', { name: 'Show 2 more' }).click()
      await expect(page.getByTestId('pair-item')).toHaveCount(7)
      const pay = page.getByTestId('pair-item').filter({ hasText: 'Payment' })
      await expect(pay.getByText('−S$5.00')).toHaveCSS('color', TONE_RGB.owe[theme])
      await expect(pay).toHaveAttribute('href', '/payments/9')
      await expect(page.getByTestId('pair-item').first()).toHaveAttribute('href', '/expenses/1')
      await expect(page.getByTestId('pair-item').first().getByText('+S$6.00')).toHaveCSS('color', TONE_RGB.owed[theme])
      await expect(page.getByText('Rounding')).toHaveCount(0)
    })

    test('all debts: See bills opens the bills', async ({ page }) => {
      await allDebtsApp(page, theme, PAIR)
      const see = page.getByRole('button', { name: 'See bills with Mei Ling' })
      await expect(see).toHaveAttribute('aria-expanded', 'false')
      await see.click()
      await expect(page.getByTestId('pair-item')).toHaveCount(5)
      const opened = page.getByRole('button', { name: 'See 6 bills · 1 payment with Mei Ling' })
      await expect(opened).toHaveAttribute('aria-expanded', 'true')
      await opened.click()
      await expect(opened).toHaveAttribute('aria-expanded', 'false')
      await expect(opened).toHaveText('See 6 bills · 1 payment')
    })

    test('all debts: a Rounding line reconciles items with the total, even collapsed', async ({ page }) => {
      const pair = { currency: 'SGD', total: '10.00', items: [item(1, '2.00'), item(2, '2.00'), item(3, '2.00'), item(4, '2.00'), item(5, '2.00'), item(6, '0.01')] }
      const trigger = await allDebtsApp(page, theme, pair)
      await trigger.click()
      await expect(page.getByTestId('pair-item')).toHaveCount(5)
      const rounding = page.getByTestId('pair-rounding')
      await expect(rounding).toHaveText(/Rounding\s*−S\$0\.01/)
      await expect(rounding.getByText('−S$0.01')).toHaveCSS('color', TONE_RGB.owe[theme])
      await expect(row(page, 'Mei Ling').getByText('See 6 bills', { exact: true })).toBeVisible()
      await page.getByRole('button', { name: 'Show 1 more' }).click()
      await expect(page.getByTestId('pair-item')).toHaveCount(6)
      await expect(rounding).toHaveText(/Rounding\s*−S\$0\.01/)
      await expect(rounding.getByText('−S$0.01')).toHaveCSS('color', TONE_RGB.owe[theme])
    })

    test('all debts: a failed load can be retried', async ({ page }) => {
      const trigger = await allDebtsApp(page, theme, apiError(500, 'internal', 'boom'))
      await trigger.click()
      await expect(page.getByText('Couldn’t load these bills.')).toBeVisible()
      await page.route('**/api/groups/12/balances/with/1002', (r) => r.fulfill({ json: PAIR }))
      await page.getByRole('button', { name: 'Retry' }).click()
      await expect(page.getByTestId('pair-item')).toHaveCount(5)
    })

    test('simplified view rows are not expandable', async ({ page }) => {
      await openApp(page, { path: '/groups/12/balances', theme, api: api() })
      await expect(row(page, 'Mei Ling').getByRole('button', { name: 'Nudge Mei Ling' })).toBeVisible()
      await expect(page.locator('[aria-expanded]').filter({ hasText: 'Mei Ling' })).toHaveCount(0)
    })

    const withCats = (categories: { category: string; total: string; my_share: string }[]) =>
      api({ 'GET /api/groups/12/balances': { ...SIMPLIFIED, categories } })
    const CATS = [
      { category: 'food_and_drink', total: '240.00', my_share: '62.50' },
      { category: 'accommodation', total: '180.00', my_share: '45.00' },
      { category: 'transport', total: '60.00', my_share: '12.00' },
      { category: 'entertainment', total: '28.00', my_share: '8.00' },
      { category: 'shopping', total: '8.00', my_share: '0.00' },
      { category: 'health', total: '4.00', my_share: '0.00' },
    ]

    const BILLS = {
      currency: 'SGD',
      categories: CATS,
      items: [
        categoryBill({ id: 1, description: 'Satay supper', payer: KAI, amount: '22.00', my_share: '5.50', original: { currency: 'MYR', amount: '74.80' } }),
        categoryBill({ id: 2, amount: '146.00', my_share: '57.00' }),
        categoryBill({ id: 3, description: 'Seafood', payer: ASH, amount: '72.00', my_share: '0.00' }),
        categoryBill({ id: 4, description: 'Villa', category: 'accommodation', payer: ASH, amount: '180.00', my_share: '45.00' }),
        categoryBill({ id: 5, description: 'Car', category: 'transport', payer: null, amount: '60.00', my_share: '12.00' }),
        categoryBill({ id: 6, description: 'Arcade', category: 'entertainment', amount: '28.00', my_share: '8.00' }),
        categoryBill({ id: 7, description: 'Sunscreen', category: 'shopping', amount: '8.00', my_share: '0.00' }),
        categoryBill({ id: 8, description: 'Plasters', category: 'health', amount: '4.00', my_share: '0.00' }),
      ],
    }
    const chartApi = { ...withCats(CATS), 'GET /api/groups/12/balances/bills': BILLS }
    const chart = (page: Page) => page.locator('svg[role="img"]')
    const centre = (page: Page) => page.getByTestId('donut-centre')
    const legend = (page: Page, name: RegExp) => section(page, 'Where it went').getByRole('button', { name })
    const sheet = (page: Page, name: string) => page.getByRole('dialog', { name })
    const seeBills = (page: Page) => page.getByRole('button', { name: /^See / })
    /** A point on a category's slice. Every circle spans the whole ring but only its dash is painted, so ask the browser. */
    async function onSlice(page: Page, category: string) {
      await chart(page).evaluate((el) => el.scrollIntoView({ block: 'center' })) // clear of the bottom button
      await page.waitForTimeout(1200) // let the slices draw in
      const at = await chart(page).evaluate((svg, category) => {
        const r = svg.getBoundingClientRect()
        const rad = (r.width * 15.9) / 42
        const hits = []
        for (let deg = 0; deg < 360; deg += 2) {
          const t = ((deg - 90) * Math.PI) / 180
          const [x, y] = [r.x + r.width / 2 + rad * Math.cos(t), r.y + r.height / 2 + rad * Math.sin(t)]
          if ((document.elementFromPoint(x, y) as HTMLElement | null)?.dataset.category === category) hits.push({ x, y })
        }
        return hits[Math.floor(hits.length / 2)] ?? null
      }, category)
      expect(at).not.toBeNull()
      return at!
    }
    const hole = async (page: Page) => {
      const r = (await chart(page).boundingBox())!
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
    }

    test('category chart: every row opens its bills, in Group and You', async ({ page }) => {
      await openApp(page, { path: '/groups/12/balances', theme, api: chartApi })
      await expect(centre(page)).toHaveText(/^S\$520\.00\s*group spend$/)
      await legend(page, /Food & Drink/).click()
      const food = sheet(page, 'Food & Drink')
      await expect(food).toHaveCSS('outline-style', 'none') // focused for screen readers, not a control
      await expect(food).toContainText('3 bills, biggest first')
      await expect(food).toContainText('S$240.00')
      await expect(food).toContainText('46% of group spend · your share S$62.50')
      await expect(food.getByTestId('category-bill')).toHaveText([
        /Hotpot dinner\s*S\$146\.00\s*Mei paid/, /Seafood\s*S\$72\.00\s*You paid/, /Satay supper\s*S\$22\.00\s*Kai paid.*RM74\.80/,
      ])
      expect(await a11yViolations(page)).toEqual([])
      await food.getByRole('button', { name: 'Close' }).click()
      await expect(food).toHaveCount(0)

      await page.getByRole('radio', { name: 'You' }).click()
      await expect(legend(page, /Other/)).toHaveCount(0) // none of those bills are mine
      await legend(page, /Food & Drink/).click()
      await expect(food).toContainText('49% of your share')
      await expect(food.getByTestId('category-bill')).toHaveText([
        /Hotpot dinner\s*S\$57\.00.*of S\$146\.00/, /Satay supper\s*S\$5\.50.*of S\$22\.00/,
      ])
    })

    test('category chart: Other lists its small categories', async ({ page }) => {
      await openApp(page, { path: '/groups/12/balances', theme, api: chartApi })
      await legend(page, /Other\s*2%/).click()
      const other = sheet(page, 'Other')
      await expect(other.getByRole('heading', { name: 'Shopping' })).toBeVisible()
      await expect(other.getByRole('heading', { name: 'Health' })).toBeVisible()
      await expect(other.getByTestId('category-bill')).toHaveText([/Sunscreen/, /Plasters/])
    })

    test('category chart: a bill opens its detail', async ({ page }) => {
      await openApp(page, { path: '/groups/12/balances', theme, api: { ...chartApi, 'GET /api/expenses/4': expenseDetail({ description: 'Villa' }) } })
      await legend(page, /Accommodation/).click()
      await sheet(page, 'Accommodation').getByRole('link', { name: /Villa/ }).click()
      await expect(page).toHaveURL(/\/expenses\/4$/)
      await expect(page.getByRole('dialog')).toHaveCount(0)
    })

    test('category chart: a mouse focuses on hover, opens on click, and resets on leaving', async ({ page }) => {
      await openApp(page, { path: '/groups/12/balances', theme, api: chartApi })
      const at = await onSlice(page, 'transport')
      await page.mouse.move(at.x, at.y)
      await expect(centre(page)).toHaveText(/Transport\s*S\$60\.00\s*12% of group/)
      await expect(seeBills(page)).toHaveText('See 1 bill')
      // The rest falls back, list included.
      await expect(legend(page, /Transport/)).toHaveCSS('opacity', '1')
      await expect(legend(page, /Food & Drink/)).toHaveCSS('opacity', '0.42')
      await expect(page.locator('circle[data-category="food_and_drink"]')).toHaveCSS('opacity', '0.2')
      await page.mouse.move(2, 2)
      await expect(centre(page)).toHaveText(/group spend/)
      await expect(seeBills(page)).toHaveCount(0)
      await page.mouse.click(at.x, at.y)
      await expect(sheet(page, 'Transport')).toContainText('Someone paid')
    })

    test('category chart: rounding is its own line, and a failed load can be retried', async ({ page }) => {
      const app = await openApp(page, { path: '/groups/12/balances', theme, api: { ...chartApi, 'GET /api/groups/12/balances/bills': apiError(400, 'bad', 'No') } })
      await legend(page, /Transport/).click()
      const s = sheet(page, 'Transport')
      await expect(s.getByRole('alert')).toContainText('Couldn’t load these bills.')
      app.setApi('GET /api/groups/12/balances/bills', { ...BILLS, categories: [{ category: 'transport', total: '60.01', my_share: '12.00' }] })
      await s.getByRole('button', { name: 'Retry' }).click()
      await expect(s.getByText('Rounding')).toBeVisible()
      await expect(s.getByText('S$0.01')).toBeVisible()
    })

    test.describe('by touch', () => {
      test.use({ hasTouch: true })

      test('category chart: the first tap focuses, the second opens, the centre resets', async ({ page }) => {
        await openApp(page, { path: '/groups/12/balances', theme, api: chartApi })
        const food = await onSlice(page, 'food_and_drink')
        const stay = await onSlice(page, 'accommodation')
        await page.touchscreen.tap(food.x, food.y)
        await expect(centre(page)).toHaveText(/Food & Drink\s*S\$240\.00\s*46% of group/)
        await page.touchscreen.tap(stay.x, stay.y)
        await expect(centre(page)).toHaveText(/Accommodation/)
        await expect(page.getByRole('dialog')).toHaveCount(0)
        const mid = await hole(page)
        await page.touchscreen.tap(mid.x, mid.y)
        await expect(centre(page)).toHaveText(/group spend/)
        await page.touchscreen.tap(stay.x, stay.y)
        await page.touchscreen.tap(stay.x, stay.y)
        await expect(sheet(page, 'Accommodation')).toBeVisible()
        await page.getByRole('button', { name: 'Close' }).tap()
        await expect(page.getByRole('dialog')).toHaveCount(0)
        await seeBills(page).tap()
        await expect(sheet(page, 'Accommodation')).toBeVisible()
      })

      test('category chart: a touch that turns into a scroll puts the focus back', async ({ page }) => {
        await openApp(page, { path: '/groups/12/balances', theme, api: chartApi })
        const { x, y } = await onSlice(page, 'food_and_drink')
        const cdp = await page.context().newCDPSession(page)
        const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', dy = 0) =>
          cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: y + dy }] })
        await touch('touchStart')
        await expect(centre(page)).toHaveText(/Food & Drink/)
        for (const dy of [20, 40, 60, 80]) await touch('touchMove', dy)
        await touch('touchEnd')
        await expect(centre(page)).toHaveText(/group spend/)
      })

      test('category chart: a tap leaves no highlight box over the chart', async ({ page }) => {
        await openApp(page, { path: '/groups/12/balances', theme, api: chartApi })
        await expect(chart(page)).toHaveCSS('-webkit-tap-highlight-color', 'rgba(0, 0, 0, 0)')
        await expect(chart(page)).toHaveCSS('user-select', 'none')
      })
    })

    test('category donut: a sliver that rounds to 0% reads <1%', async ({ page }) => {
      const tiny = [
        { category: 'food_and_drink', total: '500.00', my_share: '100.00' },
        { category: 'transport', total: '0.10', my_share: '0.00' },
      ]
      await openApp(page, { path: '/groups/12/balances', theme, api: withCats(tiny) })
      await expect(page.getByRole('listitem').filter({ hasText: /Transport\s*<1%\s*S\$0\.10/ })).toHaveCount(1)
    })

    test('category donut: hidden with no categories', async ({ page }) => {
      await openApp(page, { path: '/groups/12/balances', theme, api: withCats([]) })
      await expect(changeView(page)).toBeVisible()
      await expect(page.getByRole('radiogroup', { name: 'Breakdown' })).toHaveCount(0)
    })

    test('category donut: You view when I am in no bills', async ({ page }) => {
      const mine0 = CATS.map((c) => ({ ...c, my_share: '0.00' }))
      await openApp(page, { path: '/groups/12/balances', theme, api: withCats(mine0) })
      await page.getByRole('radio', { name: 'You' }).click()
      await expect(page.getByText("You're not in any bills yet.")).toBeVisible()
    })

    test('net card when I owe: owe tone, no payback bar', async ({ page }) => {
      const owe = balances({
        members: [memberBalance(ASH, '-12.00'), memberBalance(WEN, '12.00')],
        debts: [debt(ASH, WEN, '12.00')],
        my: { total_paid: '0.00', total_share: '12.00', net_balance: '-12.00', payments_sent: '0.00', payments_received: '0.00' },
      })
      await openApp(page, { path: '/groups/12/balances', theme, api: api({ 'GET /api/groups/12/balances': owe }) })
      const title = page.getByRole('heading', { level: 1, name: 'You owe S$12.00', exact: true })
      await expect(title.getByText('S$12.00', { exact: true })).toHaveCSS('color', TONE_RGB.owe[theme])
      await openWorking(page)
      await expect(page.getByRole('term').filter({ hasText: /^Net$/ })).toBeVisible()
      await expect(page.getByText('of what you paid')).toHaveCount(0)
      await expectToneColours(page, theme, ['owe'])
    })

    test('net card when debts exist but my net is zero: all square, no caption', async ({ page }) => {
      const sq = balances({
        members: [memberBalance(ASH, '0.00'), memberBalance(MEI, '-5.00'), memberBalance(WEN, '5.00')],
        debts: [debt(MEI, WEN, '5.00')],
        my: { total_paid: '10.00', total_share: '10.00', net_balance: '0.00', payments_sent: '0.00', payments_received: '0.00' },
      })
      await openApp(page, { path: '/groups/12/balances', theme, api: api({ 'GET /api/groups/12/balances': sq }) })
      await expect(page.getByRole('heading', { level: 1, name: 'All square', exact: true }).locator('[aria-hidden]')).toHaveText('All square')
      await openWorking(page)
      await expect(page.getByRole('term').filter({ hasText: /^Net$/ })).toBeVisible()
      await expect(page.getByText('of what you paid')).toHaveCount(0)
    })

    test('all settled (16)', async ({ page }) => {
      await openApp(page, {
        path: '/groups/12/balances', theme,
        api: api({ 'GET /api/groups/12/balances': balances({ group_name: 'Friday Makan', members: [memberBalance(ASH, '0.00')] }) }),
      })
      await expect(page.getByRole('heading', { name: 'Steady lah, all square!' })).toBeVisible()
      await expect(page.getByText('Nobody owes anybody in Friday Makan. Go makan again, then add it here.')).toBeVisible()
      await expect(page.getByText('All settled', { exact: true })).toBeVisible()
      await expect(page.getByTestId('main-button')).toHaveCount(0)
      await page.screenshot({ path: `test-results/16-all-settled-${theme}.png`, fullPage: true })
    })

    test('I owe someone: Settle up is prefilled', async ({ page }) => {
      const owe = balances({ members: [memberBalance(ASH, '-18.20'), memberBalance(WEN, '18.20')], debts: [debt(ASH, WEN, '18.20')] })
      await openApp(page, { path: '/groups/12/balances', theme, api: api({ 'GET /api/groups/12/balances': owe }) })
      await expect(heading(page, 'You owe')).toBeVisible()
      await expect(row(page, 'Wen').getByText('S$18.20', { exact: true })).toHaveCSS('color', TONE_RGB.owe[theme])
      // Task 11 builds the settle screen; here we only pin the prefill link.
      await expect(row(page, 'Wen').getByRole('link', { name: 'Settle up with Wen' })).toHaveAttribute(
        'href', '/groups/12/settle?to=1005',
      )
    })

    test('a failed nudge shows the error under the row', async ({ page }) => {
      await openApp(page, {
        path: '/groups/12/balances', theme, api: api({ 'POST /api/groups/12/nudges': apiError(500, 'internal', 'Could not nudge') }),
      })
      await page.getByRole('button', { name: 'Nudge Mei Ling' }).click()
      await expect(row(page, 'Mei Ling').getByRole('alert')).toHaveText('Could not nudge')
    })

    test('nudge posts and shows the cooldown', async ({ page }) => {
      const app = await openApp(page, {
        path: '/groups/12/balances', theme, api: api({ 'POST /api/groups/12/nudges': { status: 204, body: null } }),
      })
      await expect(page.getByRole('button', { name: 'Nudge Mei Ling' })).toBeVisible()
      app.setApi('GET /api/groups/12/balances', {
        ...SIMPLIFIED,
        debts: SIMPLIFIED.debts.map((d) => (d.from_user.id === MEI.id ? { ...d, nudge_retry_after_seconds: 86400 } : d)),
      })
      const req = page.waitForRequest((r) => r.url().endsWith('/api/groups/12/nudges') && r.method() === 'POST')
      await page.getByRole('button', { name: 'Nudge Mei Ling' }).click()
      expect((await req).postDataJSON()).toEqual({ user_id: 1002, simplified: true })
      await expect(row(page, 'Mei Ling').getByText('Nudged · 24h')).toBeVisible()
    })

    test('nudge on a stale row shows the reason', async ({ page }) => {
      await openApp(page, {
        path: '/groups/12/balances', theme,
        api: api({ 'POST /api/groups/12/nudges': apiError(422, 'validation', 'They don’t owe you anything in this group right now.') }),
      })
      await expect(page.getByRole('button', { name: 'Nudge Kai' })).toBeVisible()
      // Count balances GETs from here on (the initial load is already done), so only the refetch can satisfy it.
      let refetches = 0
      page.on('request', (r) => {
        if (r.method() === 'GET' && /\/api\/groups\/12\/balances(\?.*)?$/.test(r.url())) refetches += 1
      })
      await page.getByRole('button', { name: 'Nudge Kai' }).click()
      await expect(row(page, 'Kai').getByRole('alert')).toHaveText('They don’t owe you anything in this group right now.')
      await expect.poll(() => refetches).toBe(1)
    })

    test('two rows nudge independently: the first keeps its lock and its error', async ({ page }) => {
      await openApp(page, { path: '/groups/12/balances', theme, api: api() })
      await expect(page.getByRole('button', { name: 'Nudge Mei Ling' })).toBeVisible()
      let release!: () => void
      const gate = new Promise<void>((r) => (release = r))
      // Registered after openApp, so it takes precedence over the mock for this URL.
      await page.route('**/api/groups/12/nudges', async (route) => {
        if (route.request().postDataJSON().user_id === MEI.id) {
          await gate
          return route.fulfill({ status: 422, json: { error: { code: 'validation', message: 'Mei is square with you now.', details: null } } })
        }
        return route.fulfill({ status: 204 })
      })
      const mei = row(page, 'Mei Ling').getByRole('button', { name: 'Nudge Mei Ling' })
      await mei.click()
      await expect(mei).toBeDisabled()
      await page.getByRole('button', { name: 'Nudge Kai' }).click()
      await expect(mei).toBeDisabled() // still locked after another row was tapped
      release()
      await expect(row(page, 'Mei Ling').getByRole('alert')).toHaveText('Mei is square with you now.')
    })

    test('a 429 just shows the cooldown, no error', async ({ page }) => {
      const app = await openApp(page, {
        path: '/groups/12/balances', theme,
        api: api({ 'POST /api/groups/12/nudges': { status: 429, body: { error: { code: 'rate_limited', message: 'You nudged them recently.', details: { retry_after_seconds: 3600 } } } } }),
      })
      await expect(page.getByRole('button', { name: 'Nudge Kai' })).toBeVisible()
      app.setApi('GET /api/groups/12/balances', {
        ...SIMPLIFIED,
        debts: SIMPLIFIED.debts.map((d) => (d.from_user.id === KAI.id ? { ...d, nudge_retry_after_seconds: 3600 } : d)),
      })
      await page.getByRole('button', { name: 'Nudge Kai' }).click()
      await expect(row(page, 'Kai').getByText('Nudged · 1h')).toBeVisible()
      await expect(row(page, 'Kai').getByRole('alert')).toHaveCount(0)
    })

    test('the general request limit is shown, not mistaken for the cooldown', async ({ page }) => {
      const message = "You're going too fast. Wait a minute and try again."
      await openApp(page, {
        path: '/groups/12/balances', theme,
        api: api({ 'POST /api/groups/12/nudges': apiError(429, 'too_many_requests', message) }),
      })
      await page.getByRole('button', { name: 'Nudge Kai' }).click()
      await expect(row(page, 'Kai').getByRole('alert')).toHaveText(message)
    })

    test('errors and not-found', async ({ page }) => {
      await openApp(page, { path: '/groups/12/balances', theme, api: api({ 'GET /api/groups/12/balances': apiError(500, 'internal', 'boom') }) })
      await expect(page.getByRole('heading', { name: 'Alamak, something broke' })).toBeVisible()
    })

    test('404 is a calm not-found screen', async ({ page }) => {
      await openApp(page, { path: '/groups/12/balances', theme, api: api({ 'GET /api/groups/12/balances': apiError(404, 'not_found') }) })
      await expect(page.getByRole('heading', { name: 'Can’t find this group' })).toBeVisible()
    })

    test('a bad group id is not-found without calling the API', async ({ page }) => {
      await openApp(page, { path: '/groups/abc/balances', theme, api: { 'GET /api/me': me() } })
      await expect(page.getByRole('heading', { name: 'Can’t find this group' })).toBeVisible()
    })

    test('deep link g12_bal opens Balances, Back goes to the group', async ({ page }) => {
      await openApp(page, { startParam: 'g12_bal', theme, api: { ...homeApi(), ...api() } })
      await expect(page).toHaveURL(/\/groups\/12\/balances$/)
      await expect(page.getByTestId('back-button')).toBeVisible()
    })
  })
}
