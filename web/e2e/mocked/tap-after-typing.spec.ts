import type { Page } from '@playwright/test'
import { addExpenseApi } from '../support/fixtures'
import { expect, openApp, test } from '../support/test'

// Leaving a price field tidies it, which changes its height. The tap that left it must still land.
// Raw presses throughout: click() would re-aim if the chip moved.
test.use({ hasTouch: true })

async function typePrice(page: Page, price: string) {
  await openApp(page, { path: '/groups/12/expenses/new', api: addExpenseApi() })
  await page.getByLabel('Amount', { exact: true }).fill('84')
  await page.getByRole('button', { name: 'Split equally, change' }).click()
  await page.getByRole('radio', { name: 'Items' }).check({ force: true }) // sr-only radio inside its label chip
  await page.getByRole('button', { name: '+ Add item' }).click()
  const chip = page.getByRole('group', { name: 'Who had Item 1' }).getByRole('button', { name: 'Mei' })
  await page.getByLabel('Price of Item 1').fill(price)
  return chip
}

async function point(page: Page, price: string, edge: 'upper' | 'lower') {
  const chip = await typePrice(page, price)
  const box = (await chip.boundingBox())!
  return { chip, x: box.x + box.width / 2, y: edge === 'upper' ? box.y + 3 : box.y + box.height - 3 }
}

/** What the field shows once it has tidied up. */
async function expectTidied(page: Page, price: string) {
  if (price === '12+3') await expect(page.getByLabel('Price of Item 1')).toHaveValue('15.00')
  else await expect(page.getByText('Did you mean')).toBeVisible()
}

for (const price of ['12,5', '12+3'])
  for (const edge of ['upper', 'lower'] as const) {
    test(`a click near a chip’s ${edge} edge lands after ${price}`, async ({ page }) => {
      const { chip, x, y } = await point(page, price, edge)
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.up()
      await expect(chip).toHaveAttribute('aria-pressed', 'true')
      await expectTidied(page, price)
    })

    test(`a touch near a chip’s ${edge} edge lands after ${price}`, async ({ page }) => {
      const { chip, x, y } = await point(page, price, edge)
      await page.touchscreen.tap(x, y)
      await expect(chip).toHaveAttribute('aria-pressed', 'true')
      await expectTidied(page, price)
    })
  }

for (const input of ['mouse', 'touch'] as const)
  test(`a ${input} press held across the typing pause still lands`, async ({ page }) => {
    await page.clock.install()
    const chip = await typePrice(page, '12,5')
    await page.clock.pauseAt(Date.now() + 500) // before the pause is up
    await page.getByLabel('Price of Item 1').fill('13,5')
    const box = (await chip.boundingBox())!
    const at = { x: box.x + box.width / 2, y: box.y + 3 }
    const cdp = await page.context().newCDPSession(page)
    if (input === 'mouse') {
      await page.mouse.move(at.x, at.y)
      await page.mouse.down()
    } else await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] })
    await page.clock.runFor(1000)
    if (input === 'mouse') await page.mouse.up()
    else await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.clock.runFor(100)
    await expect(chip).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByText('Did you mean')).toBeVisible()
    await page.clock.resume() // the a11y scan after the test needs timers
  })
