import { a11yViolations, smallTargets } from '../support/a11y'
import { balances, me } from '../support/fixtures'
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
