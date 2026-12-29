import type { Page } from '@playwright/test'
import { a11yViolations, smallTargets } from '../support/a11y'
import { BALI_MEMBERS, MEI, addExpenseApi, balances, expenseDetail, expenseItem, expensePage, groupDetail, homeApi, invitePreview, me, memberOut, payment, paymentPage } from '../support/fixtures'
import { expect, openApp, test } from '../support/test'

test('a11yViolations flags an unnamed icon button', async ({ page }) => {
  test.info().annotations.push({ type: 'skip-axe' })
  await page.setContent('<html lang="en"><main><button><svg width="24" height="24"></svg></button></main></html>')
  expect(await a11yViolations(page)).toContainEqual(expect.stringMatching(/^button-name:/))
})

test('a11yViolations checks Telegram-coloured text only once Appearance forces our palette', async ({ page }) => {
  test.info().annotations.push({ type: 'skip-axe' })
  await page.setContent('<html lang="en"><title>t</title><main><p class="text-hint" style="color:#ccc">faint</p></main></html>')
  expect(await a11yViolations(page)).toEqual([])
  for (const appearance of ['light', 'dark']) {
    await page.evaluate((a) => (document.documentElement.dataset.appearance = a), appearance)
    expect(await a11yViolations(page)).toContainEqual(expect.stringMatching(/^color-contrast:/))
  }
})

test('smallTargets flags small controls, not inline links, text-block buttons or a switch in a tall label', async ({ page }) => {
  test.info().annotations.push({ type: 'skip-axe' })
  await page.setContent(`
    <button style="width:20px;height:20px">x</button>
    <p>Read the <a href="#l">licence</a>.</p>
    <p>Couldn't load. <button>Try again</button></p>
    <label style="display:flex;min-height:44px;width:300px">
      <button role="switch" aria-checked="true" style="width:51px;height:31px"></button>Simplify
    </label>`)
  expect(await smallTargets(page)).toEqual(['button "x" 20x20'])
})

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`transitions honour prefers-reduced-motion: ${reducedMotion}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion })
    await openApp(page, { path: '/profile', api: { 'GET /api/me': me() } })
    const s = parseFloat(await page.getByRole('switch').evaluate((e) => getComputedStyle(e).transitionDuration))
    expect(s < 0.001).toBe(reducedMotion === 'reduce')
  })
}

test('donut slices are drawn at once under reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openApp(page, {
    path: '/groups/12/balances',
    api: {
      'GET /api/me': me(),
      'GET /api/groups/12/balances': balances({ categories: [{ category: 'transport', total: '60.00', my_share: '12.00' }] }),
    },
  })
  const dash = await page.locator('svg[aria-label^="Group spend"] circle').nth(2).evaluate((e) => getComputedStyle(e).strokeDasharray)
  expect(parseFloat(dash)).toBeGreaterThan(0)
})

test('profile focus order follows the visual order, with a visible ring', async ({ page }) => {
  await openApp(page, { path: '/profile', api: { 'GET /api/me': me() } })
  await page.getByRole('button', { name: /Preferred currency/ }).focus()
  const next = [
    page.getByRole('switch', { name: 'Simplify debts by default' }),
    page.getByRole('radio', { name: 'Auto' }),
    page.getByRole('radio', { name: 'Light' }),
    page.getByRole('radio', { name: 'Dark' }),
    page.getByRole('button', { name: 'Open the chat bot' }),
    page.getByRole('button', { name: 'Commands & help' }),
    page.getByRole('button', { name: 'About & credits' }),
  ]
  for (const el of next) {
    await page.keyboard.press('Tab')
    await expect(el).toBeFocused()
  }
  for (let i = 0; i < next.length - 1; i++) await page.keyboard.press('Shift+Tab')
  await expect(next[0]).toBeFocused()
  expect(await next[0].evaluate((e) => getComputedStyle(e).outlineStyle)).not.toBe('none')
})

// A forced palette puts our own colours on screen, so axe judges them. The snow canvas would hide page text from axe.
async function forcePalette(page: Page, appearance: 'light' | 'dark') {
  await page.addInitScript((a) => localStorage.setItem('pml-appearance', a), appearance)
  await page.route('**/src/lib/features.ts*', (r) => r.fulfill({ contentType: 'text/javascript', body: 'export const SNOW_ENABLED = false' }))
}

/** A custom Telegram theme's text colour. Waits out the fade: mid-way, a label still reads as white. */
async function customTextColour(page: Page) {
  await page.evaluate(async () => {
    document.documentElement.style.setProperty('--tg-theme-text-color', '#93a1a1')
    await new Promise(requestAnimationFrame)
    await Promise.allSettled(document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished))
  })
}

async function openSplit(page: Page, theme: 'light' | 'dark') {
  await openApp(page, { path: '/groups/12/expenses/new', theme, api: addExpenseApi() })
  await page.getByLabel('Amount').fill('84.00')
  await page.getByRole('button', { name: 'Split equally, change' }).click()
}

test('dark segmented controls mark the selection with a visible thumb', async ({ page }) => {
  await openApp(page, { path: '/profile', theme: 'dark', api: { 'GET /api/me': me() } })
  const thumb = page.getByRole('radiogroup').locator('span[aria-hidden]')
  await expect(thumb).toHaveCSS('background-color', 'rgb(99, 99, 102)')
  // the thumb is ours, so its label can't be left to a custom Telegram theme's text colour
  await customTextColour(page)
  await expect(page.getByRole('radio', { checked: true })).toHaveCSS('color', 'rgb(255, 255, 255)')
})

test('the light thumb follows Telegram on Auto, and is white once Light is forced', async ({ page }) => {
  await openApp(page, { path: '/profile', api: { 'GET /api/me': me() } })
  const thumb = page.getByRole('radiogroup').locator('span[aria-hidden]')
  await page.evaluate(() => document.documentElement.style.setProperty('--tg-theme-section-bg-color', '#ffeedd'))
  await expect(thumb).toHaveCSS('background-color', 'rgb(255, 238, 221)')
  await page.getByRole('radio', { name: 'Light' }).click()
  await expect(thumb).toHaveCSS('background-color', 'rgb(255, 255, 255)')
})

test('dark split tabs mark the selection, and the status bar is opaque', async ({ page }) => {
  await openSplit(page, 'dark')
  const tab = page.locator('label', { has: page.getByRole('radio', { name: 'Equal' }) })
  await expect(tab).toHaveCSS('background-color', 'rgb(99, 99, 102)')
  await customTextColour(page)
  await expect(tab).toHaveCSS('color', 'rgb(255, 255, 255)')
  // the bar sticks over the rows, so anything see-through prints them behind its text
  const bar = page.getByRole('status').filter({ hasText: /\S/ })
  await expect(bar).toHaveCSS('background-color', 'rgb(42, 42, 42)')
  await page.getByRole('button', { name: 'Clear' }).click() // the owe tone, too
  await expect(bar).toContainText('Nobody')
  await expect(bar).toHaveCSS('background-color', 'rgb(42, 42, 42)')
})

test('keyboard focus on a list row draws our focus ring', async ({ page }) => {
  await openApp(page, { path: '/', api: homeApi() })
  const row = page.getByTestId('group-card').first()
  await row.focus()
  await expect(row).toHaveCSS('outline-color', 'rgb(27, 106, 168)')
  await expect(row).toHaveCSS('outline-style', 'solid')
  await expect(row).toHaveCSS('outline-offset', '-2px') // inside the card, which would clip it
})

test('the category filter leaves room for its chips’ focus ring', async ({ page }) => {
  await openApp(page, {
    path: '/groups/12',
    api: {
      'GET /api/me': me(),
      'GET /api/groups/12': groupDetail(),
      'GET /api/groups/12/members': BALI_MEMBERS,
      'GET /api/groups/12/expenses*': expensePage([expenseItem({ id: 1 })]),
      'GET /api/groups/12/payments*': paymentPage([]),
    },
  })
  // a sideways scroller clips top and bottom too
  const row = page.getByRole('group', { name: 'Filter by category' })
  const chip = row.getByRole('button', { name: 'All' })
  await chip.focus()
  const outer = (await row.boundingBox())!
  const inner = (await chip.boundingBox())!
  expect(inner.y - outer.y).toBeGreaterThanOrEqual(2)
  expect(outer.y + outer.height - (inner.y + inner.height)).toBeGreaterThanOrEqual(2)
})

test('a focused Exact amount field draws our focus ring', async ({ page }) => {
  await openSplit(page, 'light')
  await page.getByRole('radio', { name: 'Exact' }).check({ force: true }) // sr-only radio inside its label chip
  const input = page.getByLabel('Amount for You')
  await input.focus()
  await expect(input.locator('..')).toHaveCSS('box-shadow', /rgb\(27, 106, 168\) 0px 0px 0px 2px/)
  await expect(input).toHaveCSS('outline-style', 'none') // the field's ring is the only one
})

test('an invalid split field keeps its red ring while focused', async ({ page }) => {
  await openSplit(page, 'light')
  await page.getByRole('radio', { name: 'Percent' }).check({ force: true })
  const input = page.getByLabel('Percent for You')
  await input.fill('150')
  await expect(input).toBeFocused()
  await expect(input.locator('..')).toHaveCSS('box-shadow', /rgb\(200, 56, 90\) 0px 0px 0px 2px/)
})

test('the delete dialog keeps Cancel’s focus ring inside its card', async ({ page }) => {
  await openApp(page, { path: '/expenses/7', api: { 'GET /api/me': me(), 'GET /api/expenses/7': expenseDetail() } })
  await page.getByRole('button', { name: 'Delete' }).focus()
  await page.keyboard.press('Enter')
  const cancel = page.getByRole('button', { name: 'Cancel' })
  await expect(cancel).toBeFocused()
  await expect(cancel).toHaveCSS('outline-offset', '-2px')
})

test('dark Show older keeps its pill while pressed', async ({ page }) => {
  await openApp(page, {
    path: '/groups/12',
    theme: 'dark',
    api: {
      'GET /api/me': me(),
      'GET /api/groups/12': groupDetail(),
      'GET /api/groups/12/members': BALI_MEMBERS,
      'GET /api/groups/12/expenses*': expensePage([expenseItem({ id: 1 })], 2),
      'GET /api/groups/12/payments*': paymentPage([]),
    },
  })
  const older = page.getByRole('button', { name: 'Show older' })
  await older.hover()
  await page.mouse.down()
  await page.waitForTimeout(300) // past the 150ms wash
  await expect(older).toHaveCSS('background-color', 'rgb(42, 42, 42)')
  await page.mouse.move(0, 0)
  await page.mouse.up()
})

test('switch states stand out: full grey off, ringed mango on', async ({ page }) => {
  await openApp(page, { path: '/profile', api: { 'GET /api/me': me({ simplify_debts: false }), 'PATCH /api/me': me() } })
  const toggle = page.getByRole('switch')
  await expect(toggle).toHaveCSS('background-color', 'rgb(99, 104, 108)')
  await toggle.click()
  await expect(toggle).toHaveCSS('box-shadow', /rgb\(168, 90, 0\) 0px 0px 0px 1px inset/)
})

test('“Did you mean” choices sit on the brand tint', async ({ page }) => {
  await openSplit(page, 'light')
  await page.getByRole('radio', { name: 'Exact' }).check({ force: true })
  await page.getByLabel('Amount for You').fill('12,5')
  await expect(page.getByRole('button', { name: 'S$12.50' })).toHaveCSS('background-color', 'rgb(255, 244, 230)')
})

test('a pressed expense row keeps its red text readable in light', async ({ page }) => {
  await forcePalette(page, 'light')
  await openApp(page, {
    path: '/groups/12',
    api: {
      'GET /api/me': me(),
      'GET /api/groups/12': groupDetail(),
      'GET /api/groups/12/members': BALI_MEMBERS,
      'GET /api/groups/12/expenses*': expensePage([expenseItem({ id: 1, my_net: '-12.00' })]),
      'GET /api/groups/12/payments*': paymentPage([]),
    },
  })
  const row = page.getByTestId('expense-row')
  await row.hover()
  await page.mouse.down()
  expect(await a11yViolations(page)).toEqual([])
  await page.mouse.move(0, 0)
  await page.mouse.up()
})

// Rows carrying faint text: a member's @handle and the archived count (hint), a group row (subtitle, owe).
for (const [name, path, api, row] of [
  ['member', '/groups/12/members', { ...homeApi(), 'GET /api/groups/12': groupDetail(), 'GET /api/groups/12/members': { ...BALI_MEMBERS, members: [memberOut(MEI, 'member', { actions: ['remove'] })] } }, 'member-row'],
  ['group', '/', homeApi(), 'group-card'],
  ['archived', '/', homeApi(), 'archived-row'],
] as const)
  for (const appearance of ['light', 'dark'] as const)
    test(`${appearance} ${name} rows stay readable while hovered and pressed`, async ({ page }) => {
      await forcePalette(page, appearance)
      await openApp(page, { path, api })
      const rows = page.getByTestId(row)
      const target = name === 'group' ? rows.nth(1) : rows // the second group is one you owe
      await target.hover()
      await expect(target).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
      expect(await a11yViolations(page)).toEqual([])
      await page.mouse.down()
      expect(await a11yViolations(page)).toEqual([])
      // dimming fades the text too, and axe can't judge all of it past the list's hairline.
      // Read after the scan, which waits for the press transition to finish.
      await expect(target).toHaveCSS('opacity', '1')
      await page.mouse.move(0, 0) // release off the row, so it isn't clicked
      await page.mouse.up()
    })

/** Every route's fixtures at once. */
const everyRoute = () => ({
  ...homeApi(),
  ...addExpenseApi(),
  'GET /api/activity': homeApi()['GET /api/activity'],
  'GET /api/groups/12/balances*': balances(),
  'GET /api/groups/12/invite': invitePreview(),
  'GET /api/expenses/7': expenseDetail(),
  'GET /api/payments/55': payment(),
})

const heading = (page: Page) => page.locator('h1')

/** The one heading holds focus, quietly: no ring, no scroll. So no field has it and no keyboard opens. */
async function expectLanded(page: Page, name?: string) {
  await expect(heading(page)).toHaveCount(1)
  if (name) await expect(heading(page)).toHaveText(name)
  await expect(heading(page)).toBeFocused()
  await expect(heading(page)).toHaveCSS('outline-style', 'none')
}

for (const [path, title] of [
  ['/'], ['/groups/new', 'New group'], ['/groups/12'], ['/groups/12/settings'], ['/groups/12/members', 'Members'],
  ['/groups/12/balances'], ['/groups/12/settle', 'Settle up'], ['/groups/12/expenses/new', 'Add expense'], ['/join/12'],
  ['/expenses/7'], ['/expenses/7/edit'], ['/payments/55'], ['/profile'], ['/archived'], ['/activity'],
] as const)
  test(`${path} opens on its one heading`, async ({ page }) => {
    await openApp(page, { path, api: everyRoute() })
    await expectLanded(page, title)
    expect(await page.evaluate(() => window.scrollY)).toBe(0)
    // Archived draws its title for screen readers only; the named ones are on screen.
    if (title) expect((await heading(page).boundingBox())!.height).toBeGreaterThan(20)
  })

const LONG_GROUP = () => ({
  'GET /api/me': me(),
  'GET /api/groups/12': groupDetail(),
  'GET /api/groups/12/members': BALI_MEMBERS,
  'GET /api/groups/12/expenses*': expensePage(Array.from({ length: 20 }, (_, i) => expenseItem({ id: i + 1, description: `Item ${i + 1}` }))),
  'GET /api/groups/12/payments*': paymentPage([]),
  'GET /api/expenses/*': expenseDetail({ description: 'Villa' }),
})

for (const input of ['mouse', 'keyboard', 'touch'] as const)
  test.describe(`by ${input}`, () => {
    test.use({ hasTouch: input === 'touch' })

    test('an expense and Back land on the heading, with no ring and the list where it was', async ({ page }) => {
      await openApp(page, { path: '/groups/12', api: LONG_GROUP() })
      await expectLanded(page, 'Bali Trip')
      const row = page.getByTestId('expense-row').filter({ hasText: 'Item 15' })
      await row.scrollIntoViewIfNeeded()
      const y = await page.evaluate(() => window.scrollY)
      expect(y).toBeGreaterThan(100)

      if (input === 'mouse') await row.click()
      else if (input === 'touch') await row.tap()
      else {
        await row.focus()
        await page.keyboard.press('Enter')
      }
      await expectLanded(page, 'Villa')
      expect(await page.evaluate(() => window.scrollY)).toBe(0)

      const back = page.getByTestId('back-button')
      if (input === 'mouse') await back.click()
      else if (input === 'touch') await back.tap()
      else {
        // A button the person is on keeps focus: only the mock draws Back in the page, Telegram's is outside it.
        await back.focus()
        await page.keyboard.press('Enter')
        await expect(heading(page)).toHaveText('Bali Trip')
        await expect(back).toBeFocused()
        await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(y)
        return
      }
      await expectLanded(page, 'Bali Trip')
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(y)
    })
  })

test('a background refetch doesn’t take focus from Amount', async ({ page }) => {
  await openApp(page, { path: '/groups/12/expenses/new', api: addExpenseApi() })
  await expectLanded(page, 'Add expense')
  const amount = page.getByLabel('Amount')
  await amount.fill('84')
  const again = page.waitForResponse('**/api/groups/12/members')
  await page.clock.install({ time: Date.now() + 60_000 }) // past staleTime
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
  await again
  await expect(amount).toBeFocused()
})

test('late data moves focus from the loading screen to the heading', async ({ page }) => {
  await openApp(page, { path: '/expenses/7', api: { 'GET /api/me': me(), 'GET /api/expenses/7': expenseDetail() } })
  let release = () => {}
  const held = new Promise<void>((done) => (release = done))
  await page.route('**/api/expenses/7', async (route) => {
    await held
    await route.fallback()
  })
  await page.reload()
  await expect(page.locator('main')).toBeFocused()
  await expect(page.locator('main')).toHaveCSS('outline-style', 'none')
  await page.setViewportSize({ width: 390, height: 250 }) // short enough to scroll past where the heading will be
  await page.evaluate(() => window.scrollTo(0, 200))
  release()
  await expectLanded(page, 'Villa (3 nights)')
  // focusing it must not pull the page back up to it
  const { y, height } = (await heading(page).boundingBox())!
  expect(y + height).toBeLessThanOrEqual(0)
})

test('Split focuses its heading, and leaving it focuses the form’s', async ({ page }) => {
  await openApp(page, { path: '/groups/12/expenses/new', api: addExpenseApi() })
  await page.getByLabel('Amount').fill('84.00')
  await page.getByRole('button', { name: 'Split equally, change' }).click()
  await expectLanded(page, 'Split')
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
  // a screen reader only speaks on a new focus: the same heading with new words would stay silent
  await page.evaluate(() => {
    document.addEventListener('focusin', (e) => (document.body.dataset.heard = (e.target as HTMLElement).textContent ?? ''))
  })
  await page.getByTestId('main-button').click()
  await expectLanded(page, 'Add expense')
  await expect(page.locator('body')).toHaveAttribute('data-heard', 'Add expense')
})

for (const appearance of ['light', 'dark'] as const)
  test(`the form and both calculator views keep contrast on forced ${appearance}`, async ({ page }) => {
    await forcePalette(page, appearance)
    await openApp(page, { path: '/groups/12/expenses/new', theme: appearance, api: addExpenseApi() })
    await page.getByLabel('Amount').fill('84')
    expect(await a11yViolations(page), 'form').toEqual([])
    await page.getByRole('button', { name: /^Calculator/ }).click()
    for (const name of ['Calculator', 'Service charge & GST']) {
      await expect(page.getByRole('dialog', { name })).toBeVisible()
      await page.waitForTimeout(500) // sheet slide-in
      expect(await a11yViolations(page), name).toEqual([])
      if (name === 'Calculator') await page.getByRole('button', { name: 'Add service charge & GST' }).click()
    }
  })
