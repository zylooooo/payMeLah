import type { Locator, Page } from '@playwright/test'
import { a11yViolations, smallTargets } from '../support/a11y'
import { BALI_MEMBERS, addExpenseApi, expenseDetail, memberOut, userRef } from '../support/fixtures'
import { expect, openApp, test } from '../support/test'

const PATH = '/groups/12/expenses/new'
const open = (page: Page, api = addExpenseApi()) => openApp(page, { path: PATH, api })

const amount = (page: Page) => page.getByLabel('Amount', { exact: true })
const calcPill = (page: Page) => page.getByRole('button', { name: /Calculat/ })
const part = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
const sentence = (page: Page) => part(page, /^Paid by .+, change$/).locator('xpath=ancestor::p')
const category = (page: Page) => page.getByRole('button', { name: /^Category / })
const dates = (page: Page) => page.getByRole('group', { name: 'Date' })
const describe = (page: Page, text: string) => page.getByLabel('What was it for?').fill(text)
// Sheets cover the mock header, so press the stand-in Back with a synthetic click.
const pressBack = (page: Page) => page.getByTestId('back-button').dispatchEvent('click')
const top = async (l: Locator) => (await l.boundingBox())!.y
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

test('the form runs amount, description, category, date, sentence', async ({ page }) => {
  await open(page)
  const blocks = [
    amount(page), calcPill(page), page.getByLabel('What was it for?'), category(page), dates(page), sentence(page),
  ]
  const tops = []
  for (const b of blocks) tops.push(await top(b))
  expect(tops).toEqual([...tops].sort((a, b) => a - b))
})

test('each part of the sentence opens its own thing', async ({ page }) => {
  await open(page)
  await expect(sentence(page)).toHaveText('Paid by You, split equally between 4 people')
  await part(page, 'Paid by you, change').click()
  await expect(page.getByRole('dialog', { name: 'Who paid?' })).toBeVisible()
  await pressBack(page)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  for (const name of ['Split equally, change', 'Between 4 people']) {
    await part(page, name).click()
    await expect(page.getByRole('heading', { name: 'Split' })).toBeVisible()
    await pressBack(page)
    await expect(page.getByRole('heading', { name: 'Add expense' })).toBeVisible()
  }
})

test('the sentence reads right in every mode, and for one person or nobody', async ({ page }) => {
  await open(page)
  await amount(page).fill('84')
  await expect(page.getByText('S$21.00 each', { exact: true })).toBeVisible()
  await part(page, 'Split equally, change').click()
  const back = () => pressBack(page)
  for (const [tab, words] of [['Exact', 'by exact amounts'], ['Percent', 'by percentage'], ['Shares', 'by shares'], ['Items', 'by items']]) {
    await page.getByRole('radio', { name: tab }).check({ force: true }) // sr-only radio inside its label chip
    await back()
    await expect(sentence(page)).toContainText(`split ${words} between`)
    await part(page, `Split ${words}, change`).click()
  }
  await page.getByRole('radio', { name: 'Equal' }).check({ force: true })
  await page.getByRole('button', { name: 'Clear' }).click()
  await back()
  await expect(sentence(page)).toHaveText('Paid by You, split equally between 0 people')
  await expect(page.getByText('Split doesn’t add up yet')).toBeVisible()
  await part(page, 'Between 0 people').click()
  await page.getByRole('checkbox', { name: /^Mei/ }).check()
  await back()
  await expect(sentence(page)).toHaveText('Paid by You, split equally between 1 person')
})

test('a 40-letter payer name stays inside a 320px screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  const word = 'Wolfeschlegelsteinhausenbergerdorffwelch'
  const members = { ...BALI_MEMBERS, members: [...BALI_MEMBERS.members, memberOut(userRef(1005, word))] }
  await open(page, addExpenseApi({ 'GET /api/groups/12/members': members }))
  await part(page, 'Paid by you, change').click()
  await page.getByRole('dialog').getByRole('button', { name: word }).click()
  const payer = part(page, `Paid by ${word}, change`)
  const box = (await payer.boundingBox())!
  const line = (await sentence(page).boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(line.x)
  expect(box.x + box.width).toBeLessThanOrEqual(line.x + line.width + 0.5)
  expect(await sideways(page)).toBe(0)
})

test('one calculator entry: the sum goes on to service charge, then Use, then Undo', async ({ page }) => {
  await open(page)
  await expect(calcPill(page)).toHaveCount(1)
  await expect(calcPill(page)).toHaveText('Calculator, service charge & GST')
  await amount(page).fill('50')
  await calcPill(page).click()
  const calc = page.getByRole('dialog', { name: 'Calculator' })
  for (const k of ['8', '0', 'plus', '8']) await calc.getByRole('button', { name: k, exact: true }).click()
  await calc.getByRole('button', { name: 'Add service charge & GST' }).click()
  const svc = page.getByRole('dialog', { name: 'Service charge & GST' })
  await expect(page.getByRole('dialog')).toHaveCount(1)
  await expect(svc.getByText('Service charge & GST', { exact: true })).toBeFocused()
  await expect(svc.getByLabel('Subtotal before service & tax')).toHaveValue('88.00')
  await expect(page.getByTestId('main-button')).toHaveCount(0)
  await svc.getByRole('button', { name: 'Use S$105.51' }).click()
  await expect(amount(page)).toHaveValue('105.51')
  await expect(calcPill(page)).toBeFocused()
  await expect(calcPill(page)).toHaveCount(1)
  const note = page.getByText('Incl. 10% service + 9% GST on S$88.00')
  expect(await top(note)).toBeLessThan(await top(calcPill(page)))
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(amount(page)).toHaveValue('50')
  await expect(note).toHaveCount(0)
})

for (const close of ['Back', 'Escape'])
  test(`${close} in the service charge view closes the sheet and returns to the pill`, async ({ page }) => {
    await open(page)
    await amount(page).fill('84')
    await calcPill(page).click()
    await page.getByRole('button', { name: 'Add service charge & GST' }).click()
    await expect(page.getByRole('dialog', { name: 'Service charge & GST' })).toBeVisible()
    if (close === 'Back') await pressBack(page)
    else await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page).toHaveURL(/\/expenses\/new$/)
    await expect(calcPill(page)).toBeFocused()
    await expect(amount(page)).toHaveValue('84')
    // the next opening starts at the keypad again
    await calcPill(page).click()
    await expect(page.getByRole('dialog', { name: 'Calculator' })).toBeVisible()
  })

for (const theme of ['light', 'dark'] as const)
  test(`both sheet views pass the checks at 320px (${theme})`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    await openApp(page, { path: PATH, theme, api: addExpenseApi() })
    await amount(page).fill('84')
    await calcPill(page).click()
    for (const view of ['Calculator', 'Service charge & GST']) {
      await expect(page.getByRole('dialog', { name: view })).toBeVisible()
      await page.waitForTimeout(500) // sheet slide-in
      expect(await a11yViolations(page), view).toEqual([])
      expect(await smallTargets(page), view).toEqual([])
      expect(await page.getByRole('dialog').evaluate((e) => e.scrollWidth - e.clientWidth), view).toBeLessThanOrEqual(0)
      // nothing to scroll for: the main button is on screen
      await expect(page.getByRole('button', { name: /^Use / }), view).toBeInViewport({ ratio: 1 })
      if (view === 'Calculator') await page.getByRole('button', { name: 'Add service charge & GST' }).click()
    }
  })

test('typing suggests a category, and a pick always wins', async ({ page }) => {
  await open(page)
  await expect(category(page)).toHaveAccessibleName('Category Choose')
  await expect(category(page)).toContainText('Choose')
  await describe(page, 'Grab to airport')
  await expect(category(page)).toHaveAccessibleName('Category Suggested Transport')
  await expect(category(page)).toContainText('Suggested')
  await describe(page, 'Kopi')
  await expect(category(page)).toContainText('Food & Drink')
  await describe(page, 'asdf')
  await expect(category(page)).toHaveAccessibleName('Category Choose')

  await category(page).click()
  await page.getByRole('dialog', { name: 'Category' }).getByRole('button', { name: 'Health' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(category(page)).toBeFocused()
  await describe(page, 'Grab to airport')
  await expect(category(page)).toHaveAccessibleName('Category Health')
  // it survives a trip to Split
  await part(page, 'Split equally, change').click()
  await pressBack(page)
  await expect(category(page)).toHaveAccessibleName('Category Health')
})

const CREATED = { 'POST /api/groups/12/expenses': { status: 201, body: { id: 99, group_id: 12 } } }
for (const [text, saved] of [['Grab to airport', 'transport'], ['asdf', 'other']])
  test(`"${text}" saves as ${saved} when nothing is picked`, async ({ page }) => {
    await open(page, addExpenseApi(CREATED))
    await amount(page).fill('84')
    await describe(page, text)
    const posted = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/expenses'))
    await page.getByTestId('main-button').click()
    expect((await posted).postDataJSON().category).toBe(saved)
  })

test('editing never suggests: the saved category stays until it is changed', async ({ page }) => {
  await openApp(page, {
    path: '/expenses/7/edit',
    api: {
      ...addExpenseApi(),
      'GET /api/expenses/7': expenseDetail({ category: 'other', currency: 'SGD', amount: '84.00', conversion: null }),
    },
  })
  await expect(category(page)).toHaveAccessibleName('Category Other')
  await describe(page, 'Grab to airport')
  await expect(category(page)).toHaveAccessibleName('Category Other')
})

for (const theme of ['light', 'dark'] as const)
  for (const width of [320, 390])
    test(`the details card and category sheet fit at ${width}px (${theme})`, async ({ page }) => {
      await page.setViewportSize({ width, height: 640 })
      await page.clock.setFixedTime(new Date('2026-09-26T04:00:00Z'))
      await openApp(page, { path: PATH, theme, api: addExpenseApi() })
      await describe(page, 'Airbnb') // the longest category name
      await page.getByLabel('Pick a date').fill('2025-12-28') // the longest date
      await expect(dates(page)).toContainText('28 Dec 2025')
      expect(await sideways(page)).toBe(0)
      const card = (await category(page).locator('..').boundingBox())!
      for (const el of [category(page).getByText('Accommodation'), dates(page)]) {
        const box = (await el.boundingBox())!
        expect(box.x).toBeGreaterThanOrEqual(card.x)
        expect(box.x + box.width).toBeLessThanOrEqual(card.x + card.width)
      }
      await page.screenshot({ path: `test-results/details-card-${width}-${theme}.png` })
      await category(page).click()
      const sheet = page.getByRole('dialog', { name: 'Category' })
      await expect(sheet.getByRole('button')).toHaveCount(9)
      await page.waitForTimeout(500) // sheet slide-in
      for (const b of await sheet.getByRole('button').all()) {
        await expect(b).toBeInViewport({ ratio: 1 })
        expect(await b.evaluate((e) => e.scrollWidth - e.clientWidth), (await b.textContent())!).toBeLessThanOrEqual(0)
      }
      await expect(sheet.getByRole('button', { name: 'Accommodation' })).toHaveAttribute('aria-current', 'true')
      expect(await a11yViolations(page)).toEqual([])
      expect(await smallTargets(page)).toEqual([])
      await page.screenshot({ path: `test-results/category-sheet-${width}-${theme}.png` })
    })

test('Today and Yesterday are one tap, and the calendar takes any other day', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-09-26T04:00:00Z'))
  await open(page)
  const today = dates(page).getByRole('button', { name: 'Today' })
  const yesterday = dates(page).getByRole('button', { name: 'Yesterday' })
  const input = page.getByLabel('Pick a date')
  await expect(today).toHaveAttribute('aria-pressed', 'true')
  await yesterday.click()
  await expect(yesterday).toHaveAttribute('aria-pressed', 'true')
  await expect(today).toHaveAttribute('aria-pressed', 'false')
  await expect(input).toHaveValue('2026-09-25')
  await expect(input).toHaveAttribute('max', '2026-09-26')
  await input.fill('2026-09-18')
  await expect(input.locator('..')).toHaveText('18 Sep')
  await expect(yesterday).toHaveAttribute('aria-pressed', 'false')
  await input.focus()
  await expect(input.locator('..')).toHaveCSS('outline-style', 'solid')
  await today.click()
  await expect(input).toHaveValue('2026-09-26')
  await expect(input.locator('..')).toHaveText('')
})

/** Two real presses on the same spot, `gap` ms apart, like an impatient thumb. */
async function doubleTap(page: Page, on: Locator, gap: number) {
  const box = (await on.boundingBox())!
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  await page.mouse.click(x, y)
  await page.waitForTimeout(gap)
  await page.mouse.click(x, y)
}

for (const gap of [100, 300])
  for (const from of ['Use', 'Use with service charge', 'Done'] as const)
    test(`a double tap on ${from} (${gap}ms) does not also save`, async ({ page }) => {
      await open(page, addExpenseApi(CREATED))
      let posts = 0
      page.on('request', (r) => { if (r.method() === 'POST') posts += 1 })
      const main = page.getByTestId('main-button')
      await amount(page).fill('84')
      let button = main
      if (from === 'Done') {
        await part(page, 'Split equally, change').click()
        await expect(page.getByRole('heading', { name: 'Split' })).toBeVisible()
        await expect(main).toBeEnabled()
      } else {
        await calcPill(page).click()
        if (from !== 'Use') await page.getByRole('button', { name: 'Add service charge & GST' }).click()
        button = page.getByRole('button', { name: /^Use S\$/ })
        await page.waitForTimeout(500) // sheet slide-in
      }
      await doubleTap(page, button, gap)
      await expect(main).toHaveText('Save expense')
      await expect(main).toBeEnabled() // ready again for a real press
      expect(posts).toBe(0)
      await expect(page).toHaveURL(/\/expenses\/new$/)
      await main.click()
      await expect(page).toHaveURL(/\/groups\/12$/)
      expect(posts).toBe(1)
    })
