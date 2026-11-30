import { activityItem, expensePage, groupDetail, groupList, groupSummary, homeApi, hoursAgo, me, paymentPage, TONE_RGB } from '../support/fixtures'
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
      await expect(makan).toContainText('last week')
      await expect(makan.getByTestId('amount')).toContainText('all settled')

      await expectToneColours(page, theme, ['owed', 'owe', 'brand-text'])
      if (theme === 'light') expect(await mangoOnWhite(page)).toEqual([])
      else await compareShot(page, '01D-home')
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
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('you owe S$10.00 + kr8.00')
      await expect(page.getByTestId('standing-amount')).toHaveCSS('color', TONE_RGB.owe[theme])
    })

    test('all settled reads as all square', async ({ page }) => {
      await openApp(page, {
        theme,
        api: { ...homeApi(), 'GET /api/groups': groupList([groupSummary({ my_net: '0.00' })]) },
      })
      await expect(page.getByRole('heading', { level: 1 })).toHaveText("you're all square.")
      await expect(page.getByTestId('standing-sub')).toHaveText("Everything's settled across 1 group.")
    })

    test('activity is grouped by day and capped at five until Show more', async ({ page }) => {
      const items = Array.from({ length: 8 }, (_, i) =>
        activityItem({ id: i + 1, description: `Item ${i + 1}`, created_at: hoursAgo(i * 6) }),
      )
      await openApp(page, { theme, api: { ...homeApi(), 'GET /api/activity': items } })
      await expect(page.getByTestId('activity-row')).toHaveCount(5)
      await expect(page.getByRole('heading', { level: 3 }).first()).toHaveText('Today')
      await page.getByTestId('activity-toggle').click()
      await expect(page.getByTestId('activity-row')).toHaveCount(8)
      await expect(page.getByTestId('activity-toggle')).toHaveText('Show less')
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
