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
const categories = (page: Page) => page.getByRole('group', { name: 'Category' })
// Sheets cover the mock header, so press the stand-in Back with a synthetic click.
const pressBack = (page: Page) => page.getByTestId('back-button').dispatchEvent('click')
const top = async (l: Locator) => (await l.boundingBox())!.y
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

test('the form runs amount, description, sentence, category, date', async ({ page }) => {
  await open(page)
  const blocks = [
    amount(page), calcPill(page), page.getByLabel('What was it for?'), sentence(page), categories(page), page.getByLabel('Date'),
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

/** Wholly inside the row's box, so it isn't cut off by the scroller. */
async function inRow(page: Page, label: string) {
  const row = categories(page).getByTestId('category-row')
  await expect
    .poll(async () => {
      const r = (await row.boundingBox())!
      const c = (await row.locator('label', { hasText: label }).boundingBox())!
      return c.x >= r.x + 3 && c.x + c.width <= r.x + r.width - 3
    })
    .toBe(true)
}

for (const width of [320, 390])
  test(`the category row scrolls sideways and follows the keyboard at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 500 })
    await open(page)
    const row = page.getByTestId('category-row')
    expect(await row.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true)
    const tops = await row.locator('label').evaluateAll((ls) => new Set(ls.map((l) => (l as HTMLElement).offsetTop)).size)
    expect(tops).toBe(1)
    await page.getByRole('radio', { name: 'Food & Drink' }).focus()
    await page.getByRole('radio', { name: 'Food & Drink' }).press('Space')
    const y = await page.evaluate(() => window.scrollY)
    for (const label of ['Groceries', 'Transport', 'Accommodation', 'Entertainment', 'Shopping']) {
      await page.keyboard.press('ArrowRight')
      await expect(page.getByRole('radio', { name: label })).toBeChecked()
      await inRow(page, label)
    }
    await page.keyboard.press('ArrowLeft')
    await inRow(page, 'Entertainment')
    expect(await page.evaluate(() => window.scrollY)).toBe(y)
    expect(await sideways(page)).toBe(0)
    // the ring has room: a sideways scroller clips top and bottom too
    const outer = (await row.boundingBox())!
    const chip = (await row.locator('label', { hasText: 'Entertainment' }).boundingBox())!
    expect(chip.y - outer.y).toBeGreaterThanOrEqual(4)
    expect(outer.y + outer.height - chip.y - chip.height).toBeGreaterThanOrEqual(4)
  })

test('add opens with the category row at its start, not at the default at its end', async ({ page }) => {
  await open(page)
  await expect(page.getByRole('radio', { name: 'Other' })).toBeChecked()
  await page.evaluate(() => document.fonts.ready)
  await inRow(page, 'Food & Drink')
  // a chosen one is still shown after a trip to Split
  await page.getByRole('radio', { name: 'Health' }).check({ force: true })
  await part(page, 'Split equally, change').click()
  await pressBack(page)
  await inRow(page, 'Health')
})

test('edit opens with the chosen category chip in view and the page at the top', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await openApp(page, {
    path: '/expenses/7/edit',
    api: {
      ...addExpenseApi(),
      'GET /api/expenses/7': expenseDetail({ category: 'health', currency: 'SGD', amount: '84.00', conversion: null }),
    },
  })
  await expect(page.getByRole('radio', { name: 'Health' })).toBeChecked()
  await inRow(page, 'Health')
  expect(await page.evaluate(() => window.scrollY)).toBe(0)
})

test('the date chip says the day and takes a new one', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-09-26T04:00:00Z'))
  await open(page)
  const date = page.getByLabel('Date')
  const chip = date.locator('..')
  await expect(chip).toHaveText('Today')
  await date.fill('2026-09-18')
  await expect(chip).toHaveText('18 Sep')
  await date.focus()
  await expect(chip).toHaveCSS('outline-style', 'solid')
  expect((await chip.boundingBox())!.height).toBeGreaterThanOrEqual(24)
})
