import { activityItem, addExpenseApi, expensePage, groupDetail, groupList, groupSummary, homeApi, hoursAgo, me, paymentPage, TONE_RGB } from '../support/fixtures'
import { expect, openApp, test } from '../support/test'
import { compareShot, expectToneColours, mangoOnWhite } from '../support/theme'

for (const theme of ['light', 'dark'] as const) {
  test.describe(theme, () => {
    test('greets me and lists my groups with my net per group', async ({ page }) => {
      await openApp(page, { theme, api: homeApi() })
      await expect(page.getByText('Hey Ash,')).toBeVisible()
      await expect(page.getByRole('heading', { level: 1 })).toHaveText("you're owed S$108.20")
      await expect(page.getByTestId('standing-amount')).toHaveCSS('color', TONE_RGB.owed[theme])
      await expect(page.getByTestId('standing-sub')).toHaveText('Across 2 groups · 1 settled up')

      const bali = page.getByTestId('group-card').filter({ hasText: 'Bali Trip' })
      await expect(bali).toContainText('5 members · 2h ago')
      await expect(bali.getByTestId('amount')).toContainText("you're owed")
      await expect(bali.getByTestId('amount')).toContainText('S$126.40')
      await expect(bali.getByTestId('amount-value')).toHaveCSS('color', TONE_RGB.owed[theme])

      const flat = page.getByTestId('group-card').filter({ hasText: 'Flat 12-34' })
      await expect(flat).toContainText('3 members · yesterday')
      await expect(flat.getByTestId('amount')).toContainText('you owe')
      await expect(flat.getByTestId('amount-value')).toHaveCSS('color', TONE_RGB.owe[theme])

      const makan = page.getByTestId('group-card').filter({ hasText: 'Friday Makan' })
      // A settled row on Home drops the amount column; the subtitle says it instead.
      await expect(makan).toContainText('6 members · settled up · last week')
      await expect(makan.getByTestId('amount')).toHaveCount(0)

      await expectToneColours(page, theme, ['owed', 'owe', 'brand-text'])
      if (theme === 'light') expect(await mangoOnWhite(page)).toEqual([])
      else await compareShot(page, '01D-home')
    })

    test('settled groups quiet for a week fold into one row that opens in place', async ({ page }) => {
      const old = (id: number, name: string) =>
        groupSummary({ id, name, my_net: '0.00', last_activity_at: hoursAgo(24 * (10 + id)) })
      await openApp(page, {
        theme,
        api: {
          ...homeApi(),
          'GET /api/groups': groupList(
            [old(20, 'Penang'), groupSummary(), old(21, 'Croatia'), groupSummary({ id: 22, name: 'Fresh', my_net: '0.00', last_activity_at: hoursAgo(5) })],
            1,
          ),
        },
      })
      // Open balance first, then the recently settled group; the two quiet ones are folded away.
      await expect(page.locator('[data-testid=group-card]:not(#settled-groups *)')).toHaveText([/Bali Trip/, /Fresh/])
      const fold = page.getByTestId('settled-groups')
      const toggle = page.getByTestId('settled-toggle')
      await expect(toggle).toHaveText('2 settled groups')
      await expect(toggle).toHaveAttribute('aria-expanded', 'false')
      await expect(fold).toHaveAttribute('inert', '') // out of tab order and the a11y tree
      await expect(fold).toHaveJSProperty('offsetHeight', 0)

      await toggle.click()
      await expect(toggle).toHaveAttribute('aria-expanded', 'true')
      await expect(fold).not.toHaveAttribute('inert')
      await expect(fold.getByTestId('group-card')).toHaveText([/Penang/, /Croatia/])
      await expect.poll(() => fold.evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThan(100)

      await toggle.click()
      await expect(fold).toHaveAttribute('inert', '')
    })

    test('shows the archived row with its count', async ({ page }) => {
      await openApp(page, { theme, api: homeApi() })
      await expect(page.getByTestId('archived-row')).toContainText('Archived groups')
      await expect(page.getByTestId('archived-row')).toContainText('2')
    })

    test('recent activity says who paid and what I lent or borrowed', async ({ page }) => {
      await openApp(page, { theme, api: homeApi() })
      const grab = page.getByTestId('activity-row').filter({ hasText: 'Grab to airport' })
      await expect(grab).toContainText('Mei · Bali Trip')
      await expect(grab).toContainText('you borrowed')
      await expect(grab).toContainText('S$8.10')
      const rice = page.getByTestId('activity-row').filter({ hasText: 'Chicken rice & kopi' })
      await expect(rice).toContainText('You · Bali Trip')
      await expect(rice).toContainText('you lent')
      await expect(rice).toContainText('S$63.00')
    })

    test('a hovered row keeps owed/owe amounts readable', async ({ page }) => {
      await openApp(page, { theme, api: homeApi() })
      // the axe fixture checks contrast on the hover wash; #16875a owed green fell to 4.14:1 here
      await page.getByTestId('activity-row').filter({ hasText: 'Chicken rice & kopi' }).hover()
      await page.waitForTimeout(400) // let the wash transition finish
    })

    test('the headline sums nets per currency and never converts', async ({ page }) => {
      await openApp(page, {
        theme,
        api: {
          ...homeApi(),
          'GET /api/groups': groupList([
            groupSummary({ my_net: '-10.00' }),
            groupSummary({ id: 14, name: 'Oslo', currency: 'NOK', my_net: '-8.00' }),
          ]),
        },
      })
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('you owe S$10.00 and kr8.00')
      await expect(page.getByTestId('standing-amount')).toHaveCSS('color', TONE_RGB.owe[theme])
    })

    for (const width of [390, 320])
      test(`two currencies stack in the headline at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 })
        await openApp(page, {
          theme,
          api: {
            ...homeApi(),
            'GET /api/groups': groupList([
              groupSummary({ my_net: '1240.50' }),
              groupSummary({ id: 14, name: 'Jakarta', currency: 'IDR', my_net: '7200000.00' }),
            ]),
          },
        })
        const h1 = page.getByRole('heading', { level: 1 })
        // "and" is for screen readers only, so the stacked amounts never run together.
        await expect(h1).toHaveText("you're owed S$1,240.50 and Rp7,200,000")
        await expect(h1).toHaveAccessibleName("you're owed S$1,240.50 and Rp7,200,000")
        await expect(h1).toHaveCSS('font-size', '28px')
        await page.evaluate(() => document.fonts.ready)
        const sgd = (await h1.getByText('S$1,240.50', { exact: true }).boundingBox())!
        const idr = (await h1.getByText('Rp7,200,000', { exact: true }).boundingBox())!
        expect(idr.y).toBeGreaterThanOrEqual(sgd.y + sgd.height - 1)
        for (const box of [sgd, idr]) {
          expect(box.x).toBeGreaterThanOrEqual(0)
          expect(box.x + box.width).toBeLessThanOrEqual(width)
        }
        await expect(h1.locator('svg')).toHaveCount(1)
        await expect(h1.locator('svg').locator('xpath=..')).toHaveText('Rp7,200,000')
        expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false)
      })

    test('one currency keeps the large headline', async ({ page }) => {
      await openApp(page, { theme, api: homeApi() })
      const h1 = page.getByRole('heading', { level: 1 })
      await expect(h1).toHaveCSS('font-size', '34px')
      await expect(h1.locator('svg').locator('xpath=..')).toHaveText('S$108.20')
    })

    test('all settled reads as all square', async ({ page }) => {
      await openApp(page, {
        theme,
        api: { ...homeApi(), 'GET /api/groups': groupList([groupSummary({ my_net: '0.00' })]) },
      })
      await expect(page.getByRole('heading', { level: 1 })).toHaveText("you're all square.")
      await expect(page.getByTestId('standing-sub')).toHaveText("Everything's settled across 1 group.")
    })

    test('activity previews five rows by day, with See all for the rest', async ({ page }) => {
      const items = Array.from({ length: 8 }, (_, i) =>
        activityItem({ id: i + 1, description: `Item ${i + 1}`, created_at: hoursAgo(i * 6) }),
      )
      await openApp(page, { theme, api: { ...homeApi(), 'GET /api/activity': items } })
      await expect(page.getByTestId('activity-row')).toHaveCount(5)
      await expect(page.getByRole('heading', { level: 3 }).first()).toHaveText('Today')
      await page.getByTestId('activity-see-all').click()
      await expect(page).toHaveURL(/\/activity$/)
      await expect(page.getByRole('heading', { level: 1, name: 'Activity' })).toBeVisible()
    })

    test('five or fewer activity rows need no See all', async ({ page }) => {
      await openApp(page, { theme, api: homeApi() })
      await expect(page.getByTestId('activity-row').first()).toBeVisible()
      await expect(page.getByTestId('activity-see-all')).toHaveCount(0)
    })

    test('Home has no back button; its main button is Add expense', async ({ page }) => {
      await openApp(page, { theme, api: homeApi() })
      await expect(page.getByText('Hey Ash,')).toBeVisible()
      await expect(page.getByTestId('back-button')).toHaveCount(0)
      await expect(page.getByTestId('main-button')).toHaveText('Add expense')
    })

    test('no activity yet shows a friendly empty line', async ({ page }) => {
      await openApp(page, { theme, api: { ...homeApi(), 'GET /api/activity': [] } })
      await expect(page.getByTestId('activity-empty')).toBeVisible()
    })

    test('long names and big amounts never cause horizontal scroll', async ({ page }) => {
      const long = 'Very long group name that keeps going and going for a Bali trip 2026 edition'
      await openApp(page, {
        theme,
        api: {
          'GET /api/me': me({ first_name: 'Maximiliana-Alexandra' }),
          'GET /api/groups': groupList([groupSummary({ name: long, my_net: '999999.99' })]),
          'GET /api/activity': [activityItem({ description: long, group_name: long })],
        },
      })
      await expect(page.getByTestId('group-card')).toBeVisible()
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)
      expect(overflow).toBe(false)
    })

    test('brand-new user sees the first-run welcome (28)', async ({ page }) => {
      await openApp(page, {
        theme,
        api: { 'GET /api/me': me(), 'GET /api/groups': groupList([], 0), 'GET /api/activity': [] },
      })
      await expect(page.getByRole('heading', { name: 'Welcome to PayMeLah!' })).toBeVisible()
      await expect(page.getByText('Create a group')).toBeVisible()
      await expect(page.getByText('Pick your group chat')).toBeVisible()
      await expect(page.getByText('Add expenses')).toBeVisible()
      await expect(page.getByTestId('main-button')).toHaveText('Create your first group')
    })

    test('avatar opens Profile', async ({ page }) => {
      await openApp(page, { theme, api: homeApi() })
      await page.getByRole('link', { name: 'Your profile' }).click()
      await expect(page).toHaveURL(/\/profile$/)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    })

    test('Archived groups row opens Archived', async ({ page }) => {
      await openApp(page, { theme, api: homeApi() })
      await page.getByTestId('archived-row').click()
      await expect(page).toHaveURL(/\/archived$/)
    })

    test('archived-only user sees Home, not the welcome', async ({ page }) => {
      await openApp(page, {
        theme,
        api: { 'GET /api/me': me(), 'GET /api/groups': groupList([], 3), 'GET /api/activity': [] },
      })
      await expect(page.getByText('Hey Ash,')).toBeVisible()
      await expect(page.getByTestId('groups-empty')).toBeVisible()
      await expect(page.getByTestId('archived-row')).toContainText('3')
      await expect(page.getByRole('heading', { name: 'Welcome to PayMeLah!' })).toHaveCount(0)
    })

    test('load failure shows the error state (29) and Try again recovers', async ({ page }) => {
      const app = await openApp(page, {
        theme,
        api: { ...homeApi(), 'GET /api/groups': { status: 503, body: { error: { code: 'internal', message: 'down', details: null } } } },
      })
      await expect(page.getByRole('heading', { name: 'Alamak, something broke' })).toBeVisible()
      await expect(page.getByText(/Error 503/)).toBeVisible()
      await expect(page.getByText('Still stuck? /balances in the chat works too.')).toBeVisible()
      app.setApi('GET /api/groups', homeApi()['GET /api/groups'])
      await page.getByTestId('main-button').click()
      await expect(page.getByText('Hey Ash,')).toBeVisible()
      await expect(page.getByTestId('main-button')).toHaveText('Add expense')
    })

    test('network failure (no response) also shows the error state', async ({ page }) => {
      await openApp(page, { theme, api: homeApi() })
      await page.route('**/api/activity', (r) => r.abort('internetdisconnected'))
      await page.reload()
      await expect(page.getByRole('heading', { name: 'Alamak, something broke' })).toBeVisible()
    })
  })
}

test('Back shows while the group picker is open, closes it, then hides', async ({ page }) => {
  await openApp(page, { api: homeApi() })
  await page.getByTestId('main-button').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByTestId('back-button').dispatchEvent('click') // the sheet covers the mock header
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByTestId('back-button')).toHaveCount(0)
  await expect(page.getByText('Hey Ash,')).toBeVisible()
})

test('tapping a group card opens Group home', async ({ page }) => {
  await openApp(page, {
    api: {
      ...homeApi(),
      'GET /api/groups/12': groupDetail(),
      'GET /api/groups/12/expenses': expensePage([]),
      'GET /api/groups/12/payments*': paymentPage([]),
    },
  })

  await page.getByTestId('group-card').filter({ hasText: 'Bali Trip' }).click()

  await expect(page).toHaveURL(/\/groups\/12$/)
  await expect(page.getByRole('heading', { name: 'Bali Trip' })).toBeVisible()
})

test('opening a group from Home shows its header at once, before the detail loads', async ({ page }) => {
  await openApp(page, { api: homeApi() })
  // Detail never answers: the header still comes from the cached Home row.
  await page.route('**/api/groups/12', () => {})
  await page.getByTestId('group-card').filter({ hasText: 'Bali Trip' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Bali Trip' })).toBeVisible()
  await expect(page.getByText('5 members')).toBeVisible()
  await expect(page.getByRole('status', { name: 'Loading' })).toBeVisible()
})

test('a failed background refresh keeps the loaded groups on screen', async ({ page }) => {
  await page.clock.install()
  const app = await openApp(page, { api: homeApi() })
  const card = page.getByTestId('group-card').filter({ hasText: 'Bali Trip' })
  await expect(card).toBeVisible()

  app.setApi('GET /api/me', { status: 500, body: { error: { code: 'internal', message: 'down', details: null } } })
  await page.clock.fastForward('00:31') // past staleTime, so coming back to the app refetches
  let failures = 0
  page.on('response', (r) => void (r.url().endsWith('/api/me') && r.status() === 500 && failures++))
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
  await expect.poll(() => failures).toBe(2) // the call and its one retry
  await page.waitForTimeout(200) // let the failed result reach the screen

  await expect(card).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Alamak, something broke' })).toHaveCount(0)
})

const scrolled = (page: import('@playwright/test').Page) => page.evaluate(() => Math.round(window.scrollY))

for (const motion of ['no-preference', 'reduce'] as const) {
  test(`Add expense from the group picker opens the form at the top (motion: ${motion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: motion })
    await page.setViewportSize({ width: 390, height: 400 })
    await openApp(page, { api: { ...homeApi(), ...addExpenseApi() } })
    await expect(page.getByTestId('activity-row').first()).toBeVisible()
    await expect(page.getByTestId('group-card').first()).toBeVisible()
    await expect(async () => {
      await page.evaluate(() => window.scrollTo(0, 300)) // seen once in CI to settle at 260, cause unknown
      await page.waitForTimeout(100)
      expect(await scrolled(page)).toBe(300)
    }).toPass()
    await page.getByTestId('main-button').click()

    await page.getByRole('dialog').getByRole('button', { name: /Bali Trip/ }).click()

    await expect(page.getByLabel('What was it for?')).toBeVisible()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await page.waitForTimeout(300) // a sheet's scroll lock would restore Home's position late
    expect(await scrolled(page)).toBe(0)
  })
}

for (const away of ['00:00', '06:00']) test(`Back to Home returns to where I was (away ${away})`, async ({ page }) => {
  await page.clock.install()
  await page.setViewportSize({ width: 390, height: 400 })
  await openApp(page, {
    api: {
      ...homeApi(),
      'GET /api/groups/12': groupDetail(),
      'GET /api/groups/12/expenses': expensePage([]),
      'GET /api/groups/12/payments*': paymentPage([]),
    },
  })
  await expect(page.getByTestId('activity-row').first()).toBeVisible()
  await expect(page.getByTestId('group-card').first()).toBeVisible()
  await expect(async () => {
    await page.evaluate(() => window.scrollTo(0, 250))
    await page.waitForTimeout(100) // late content above would shift it (scroll anchoring)
    expect(await scrolled(page)).toBe(250)
  }).toPass()

  await page.getByTestId('group-card').filter({ hasText: 'Bali Trip' }).dispatchEvent('click')
  await expect(page).toHaveURL(/\/groups\/12$/)
  await expect.poll(() => scrolled(page)).toBe(0)
  await page.clock.fastForward(away)
  await page.getByTestId('back-button').click()

  await expect(page).toHaveURL(/\/$/)
  await expect.poll(() => scrolled(page)).toBe(250)
})
