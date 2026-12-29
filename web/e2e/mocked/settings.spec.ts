import type { Page } from '@playwright/test'
import { BALI_MEMBERS, currenciesOut, groupDetail, homeApi, memberOut, userRef } from '../support/fixtures'
import { expect, openApp, test } from '../support/test'

const bali = groupDetail({
  id: 12, name: 'Bali Trip', description: 'Villa, beach club, too much nasi goreng.',
  currency: 'SGD', simplify_debts: true, is_archived: false, created_at: '2026-09-12T08:00:00Z',
})
const baliMembers = (myRole: 'owner' | 'admin' | 'member') => ({
  ...BALI_MEMBERS,
  members: [
    memberOut(userRef(1001, 'Ash Loo', 'ashloo'), myRole, { is_me: true, balance: '126.40' }),
    memberOut(userRef(1002, 'Mei Ling', 'meiling'), myRole === 'owner' ? 'admin' : 'owner', { balance: '-30.00' }),
    memberOut(userRef(1003, 'Jun Wei', 'junwei'), 'member', { balance: '-42.40' }),
    memberOut(userRef(1004, 'Kai', 'kai.tan'), 'member', { balance: '-42.00' }),
    memberOut(userRef(1005, 'Priya', 'priya'), 'member', { balance: '-12.00' }),
  ],
})
const api = (myRole: 'owner' | 'admin' | 'member', group = bali) => ({
  ...homeApi(),
  'GET /api/groups/12': group,
  'GET /api/groups/12/members': baliMembers(myRole),
})
const noContent = { status: 204, body: null }

test('Back with the Currency sheet open closes it and stays on Settings', async ({ page }) => {
  await openApp(page, { path: '/groups/12/settings', api: { ...api('owner'), 'GET /api/currencies': currenciesOut() } })
  await page.getByRole('button', { name: 'Default currency SGD' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByTestId('back-button').dispatchEvent('click') // the sheet covers the mock header
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page).toHaveURL(/\/groups\/12\/settings$/)
})

for (const theme of ['light', 'dark'] as const) {
  test.describe(`settings (${theme})`, () => {
    test.describe('in Singapore', () => {
      test.use({ timezoneId: 'Asia/Singapore' })
      test('since uses the local calendar day, not UTC', async ({ page }) => {
        await openApp(page, {
          theme,
          path: '/groups/12/settings',
          api: api('owner', { ...bali, created_at: '2026-09-12T20:00:00Z' }),
        })
        // 20:00 UTC is already 13 Sep in Singapore.
        await expect(page.getByText(/^SGD default · 5 members · since 13 Sep( 2026)?$/)).toBeVisible()
      })
    })

    test('owner sees the owner zone and no leave (17)', async ({ page }) => {
      await openApp(page, { theme, path: '/groups/12/settings', api: api('owner') })
      await expect(page.getByRole('heading', { name: 'Bali Trip' })).toBeVisible()
      await expect(page.getByText('Villa, beach club, too much nasi goreng.')).toBeVisible()
      await expect(page.getByText(/^SGD default · 5 members · since 12 Sep( 2026)?$/)).toBeVisible()
      await expect(page.getByTestId('invite-link')).toHaveText('t.me/payMeLahzDevBot/app?startapp=j12')
      await expect(page.getByRole('switch', { name: 'Simplify debts' })).toBeEnabled()
      await expect(page.getByRole('button', { name: 'Archive group' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Delete group' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Leave group' })).toHaveCount(0)
      await expect(page.getByText(/You’re the owner\. To leave, make someone else owner first/)).toBeVisible()
      await expect(page.getByTestId('back-button')).toBeVisible()
    })

    test('member cannot toggle simplify and can leave (18)', async ({ page }) => {
      await openApp(page, { theme, path: '/groups/12/settings', api: api('member') })
      await expect(page.getByRole('switch', { name: 'Simplify debts' })).toBeDisabled()
      await expect(page.getByText('Only the owner or admins can change this.')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Leave group' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Archive group' })).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Delete group' })).toHaveCount(0)
    })

    test('admin can toggle simplify but has no owner zone', async ({ page }) => {
      await openApp(page, { theme, path: '/groups/12/settings', api: { ...api('admin'), 'PATCH /api/groups/12': noContent } })
      const sent = page.waitForRequest((r) => r.method() === 'PATCH' && r.url().endsWith('/api/groups/12'))
      await page.getByRole('switch', { name: 'Simplify debts' }).click()
      expect((await sent).postDataJSON()).toEqual({ simplify_debts: false })
      await expect(page.getByRole('button', { name: 'Delete group' })).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Leave group' })).toBeVisible()
    })

    test('owner renames the group from the Edit sheet', async ({ page }) => {
      await openApp(page, { theme, path: '/groups/12/settings', api: { ...api('owner'), 'PATCH /api/groups/12': noContent } })
      await page.getByRole('button', { name: 'Edit group name and description' }).click()
      const name = page.getByLabel('Group name', { exact: true })
      await expect(name).toHaveValue('Bali Trip')
      await name.fill('   ')
      await expect(page.getByText('Give the group a name.')).toBeVisible()
      await expect(page.getByTestId('main-button')).toBeDisabled()
      await name.fill('Bali 2026')
      const sent = page.waitForRequest((r) => r.method() === 'PATCH' && r.url().endsWith('/api/groups/12'))
      await page.getByTestId('main-button').click()
      expect((await sent).postDataJSON()).toEqual({ name: 'Bali 2026' })
      await expect(page.getByLabel('Group name', { exact: true })).toHaveCount(0) // sheet closed
    })

    test('members get no Edit button', async ({ page }) => {
      await openApp(page, { theme, path: '/groups/12/settings', api: api('member') })
      await expect(page.getByRole('heading', { name: 'Bali Trip' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Edit group name and description' })).toHaveCount(0)
    })

    test('simplify note explains what on and off mean for you', async ({ page }) => {
      await openApp(page, { theme, path: '/groups/12/settings', api: api('admin') })
      await expect(page.getByText('Everyone sees the fewest payments needed to settle. Totals stay the same.')).toBeVisible()
    })

    test('with the group setting off, the note points at your own preference', async ({ page }) => {
      await openApp(page, { theme, path: '/groups/12/settings', api: api('admin', { ...bali, simplify_debts: false }) })
      await expect(page.getByRole('switch', { name: 'Simplify debts' })).not.toBeChecked()
      await expect(page.getByText(/^Off: each member’s own preference decides\. Yours is (on|off) \(change it in Profile\)\.$/)).toBeVisible()
    })

    test('owner archives after confirming, then lands Home', async ({ page }) => {
      await openApp(page, { theme, path: '/groups/12/settings', api: { ...api('owner'), 'POST /api/groups/12/archive': noContent } })
      page.once('dialog', (d) => d.accept())
      const sent = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/archive'))
      await page.getByRole('button', { name: 'Archive group' }).click()
      await sent
      await expect(page).toHaveURL(/\/$/)
    })

    test('archived group offers Unarchive without a confirm', async ({ page }) => {
      await openApp(page, {
        theme, path: '/groups/12/settings',
        api: { ...api('owner', { ...bali, is_archived: true }), 'POST /api/groups/12/unarchive': noContent },
      })
      const sent = page.waitForRequest((r) => r.url().endsWith('/unarchive'))
      await page.getByRole('button', { name: 'Unarchive group' }).click()
      await sent
      await expect(page).toHaveURL(/\/groups\/12\/settings$/)
    })

    test('double tap on Unarchive sends one request', async ({ page }) => {
      await openApp(page, {
        theme, path: '/groups/12/settings',
        api: { ...api('owner', { ...bali, is_archived: true }), 'POST /api/groups/12/unarchive': noContent },
      })
      const posts: string[] = []
      page.on('request', (r) => r.url().endsWith('/unarchive') && posts.push(r.url()))
      await page.getByRole('button', { name: 'Unarchive group' }).dblclick()
      await page.waitForTimeout(300)
      expect(posts).toHaveLength(1)
    })

    test('owner deletes only after confirming', async ({ page }) => {
      await openApp(page, { theme, path: '/groups/12/settings', api: { ...api('owner'), 'DELETE /api/groups/12': noContent } })
      const deletes: string[] = []
      page.on('request', (r) => r.method() === 'DELETE' && deletes.push(r.url()))
      page.once('dialog', (d) => d.dismiss())
      await page.getByRole('button', { name: 'Delete group' }).click()
      await expect(page).toHaveURL(/\/settings$/)
      expect(deletes).toEqual([])
      page.once('dialog', (d) => d.accept())
      await page.getByRole('button', { name: 'Delete group' }).click()
      await expect(page).toHaveURL(/\/$/)
      expect(deletes).toHaveLength(1)
    })

    test('owner switches the group currency after confirming', async ({ page }) => {
      await openApp(page, {
        theme, path: '/groups/12/settings',
        api: { ...api('owner'), 'GET /api/currencies': currenciesOut(), 'PATCH /api/groups/12': noContent },
      })
      const patches: unknown[] = []
      page.on('request', (r) => r.method() === 'PATCH' && patches.push(r.postDataJSON()))
      await page.getByRole('button', { name: 'Default currency SGD' }).click()
      const sheet = page.getByRole('dialog')
      await sheet.getByRole('button', { name: /SGD/ }).first().click() // same currency: no-op
      await expect(sheet).toBeHidden()
      await page.getByRole('button', { name: 'Default currency SGD' }).click()
      page.once('dialog', (d) => {
        expect(d.message()).toContain('All balances convert from SGD to IDR at today’s rate.')
        expect(d.message()).toContain('Rounding leftovers under half a cent (0.005 SGD) are ignored and count as settled.')
        void d.accept()
      })
      const sent = page.waitForRequest((r) => r.method() === 'PATCH' && r.url().endsWith('/api/groups/12'))
      await page.getByRole('dialog').getByRole('button', { name: /IDR/ }).first().click()
      expect((await sent).postDataJSON()).toEqual({ default_currency: 'IDR' })
      expect(patches).toHaveLength(1)
    })

    test('only the owner gets the currency switch', async ({ page }) => {
      await openApp(page, { theme, path: '/groups/12/settings', api: api('admin') })
      await expect(page.getByRole('heading', { name: 'Bali Trip' })).toBeVisible()
      await expect(page.getByRole('button', { name: /Default currency/ })).toHaveCount(0)
    })

    test('rate API down: currency switch shows the server message', async ({ page }) => {
      await openApp(page, {
        theme, path: '/groups/12/settings',
        api: {
          ...api('owner'), 'GET /api/currencies': currenciesOut(),
          'PATCH /api/groups/12': { status: 503, body: { error: { code: 'rate_unavailable', message: 'Exchange rates are unavailable right now. Try again in a bit.', details: null } } },
        },
      })
      await page.getByRole('button', { name: 'Default currency SGD' }).click()
      page.once('dialog', (d) => void d.accept())
      await page.getByRole('dialog').getByRole('button', { name: /IDR/ }).first().click()
      await expect(page.getByRole('alert')).toHaveText('Exchange rates are unavailable right now. Try again in a bit.')
    })

    test('a refused write shows the server message', async ({ page }) => {
      await openApp(page, {
        theme, path: '/groups/12/settings',
        api: { ...api('admin'), 'PATCH /api/groups/12': { status: 403, body: { error: { code: 'forbidden', message: 'Only admins and owners can change group settings.', details: null } } } },
      })
      await page.getByRole('switch', { name: 'Simplify debts' }).click()
      await expect(page.getByRole('alert')).toHaveText('Only admins and owners can change group settings.')
    })

    test('Share invite link opens Telegram’s share sheet', async ({ page }) => {
      await page.addInitScript(() => {
        window.open = ((url: string) => {
          ;(window as unknown as { __opened: string }).__opened = url
          return null
        }) as typeof window.open
      })
      await openApp(page, { theme, path: '/groups/12/settings', api: api('member') })
      await page.getByRole('button', { name: 'Share invite link' }).click()
      expect(await page.evaluate(() => (window as unknown as { __opened: string }).__opened)).toContain(
        'https://t.me/share/url?url=https%3A%2F%2Ft.me%2FpayMeLahzDevBot%2Fapp%3Fstartapp%3Dj12',
      )
    })
  })
}

test.describe('errors on a short screen', () => {
  test.use({ viewport: { width: 390, height: 600 } })
  const refused = { status: 500, body: { error: { code: 'internal', message: 'Could not save', details: null } } }

  async function expectSeen(page: Page) {
    const alert = page.getByRole('alert')
    await expect(alert).toBeInViewport({ ratio: 1 })
    const box = (await alert.boundingBox())!
    expect(box.y + box.height).toBeLessThanOrEqual(600 - 64) // where the bottom bar would be
  }

  test('a failed Simplify toggle scrolls its message into view', async ({ page }) => {
    await openApp(page, { path: '/groups/12/settings', api: { ...api('owner'), 'PATCH /api/groups/12': refused } })
    const toggle = page.getByRole('switch', { name: 'Simplify debts' })
    await expect(toggle).toBeVisible()
    expect(await page.evaluate(() => window.scrollY)).toBe(0)
    await toggle.click()
    await expectSeen(page)
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  })

  test('copying twice with no clipboard scrolls to the message both times', async ({ page }) => {
    // Older WebViews have no clipboard at all: it throws at once, in the same tick as the click.
    await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }))
    await openApp(page, { path: '/groups/12/settings', api: api('owner') })
    const copy = page.getByRole('button', { name: 'Copy invite link' })
    await copy.click()
    await expectSeen(page)
    await page.getByRole('alert').evaluate((e) => e.setAttribute('data-first', ''))
    await page.evaluate(() => window.scrollTo(0, 0))
    await copy.click()
    await expect(page.locator('[role=alert]:not([data-first])')).toHaveCount(1) // a new one, so it is announced again
    await expectSeen(page)
  })

  test('an empty group name is described by its message, only while shown', async ({ page }) => {
    await openApp(page, { path: '/groups/12/settings', api: api('owner') })
    await page.getByRole('button', { name: 'Edit group name and description' }).click()
    const name = page.getByLabel('Group name', { exact: true })
    await expect(name).not.toHaveAttribute('aria-describedby')
    const live = page.getByRole('dialog').locator('[aria-live="polite"]')
    await expect(live).toHaveText('') // already there, so the message is announced when it arrives
    expect((await live.boundingBox())?.height ?? 0).toBe(0)
    await name.fill('')
    await expect(name).toHaveAccessibleDescription('Give the group a name.')
    await expect(live).toHaveText('Give the group a name.')
    await name.fill('Bali')
    await expect(name).not.toHaveAttribute('aria-describedby')
    await expect(live).toHaveText('')
  })

  test('saving the description alone never sends the name, even after someone renamed the group', async ({ page }) => {
    await page.clock.install()
    const app = await openApp(page, { path: '/groups/12/settings', api: { ...api('owner'), 'PATCH /api/groups/12': noContent } })
    await page.getByRole('button', { name: 'Edit group name and description' }).click()
    await page.getByLabel('Description (optional)').fill('Now with more satay')
    app.setApi('GET /api/groups/12', { ...bali, name: 'Bali Reloaded' })
    await page.clock.fastForward('00:31')
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange'))) // back to the app: refetch
    await expect(page.getByText('Bali Reloaded')).toBeAttached()
    const sent = page.waitForRequest((r) => r.method() === 'PATCH')
    await page.getByTestId('main-button').click()
    expect((await sent).postDataJSON()).toEqual({ description: 'Now with more satay' })
  })

  test('clearing the description sends it empty, and an untouched sheet cannot be saved', async ({ page }) => {
    await openApp(page, { path: '/groups/12/settings', api: { ...api('owner'), 'PATCH /api/groups/12': noContent } })
    await page.getByRole('button', { name: 'Edit group name and description' }).click()
    await expect(page.getByTestId('main-button')).toBeDisabled()
    await page.getByLabel('Description (optional)').fill('')
    const sent = page.waitForRequest((r) => r.method() === 'PATCH')
    await page.getByTestId('main-button').click()
    expect((await sent).postDataJSON()).toEqual({ description: '' })
  })

  test('a failed rename shows its message inside the sheet', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 320 })
    await openApp(page, { path: '/groups/12/settings', api: { ...api('owner'), 'PATCH /api/groups/12': refused } })
    await page.getByRole('button', { name: 'Edit group name and description' }).click()
    await page.getByLabel('Group name', { exact: true }).fill('Bali 2026')
    await page.getByTestId('main-button').click()
    const alert = page.getByRole('dialog').getByRole('alert')
    await expect(alert).toBeInViewport({ ratio: 1 })
    const box = (await alert.boundingBox())!
    expect(box.y + box.height).toBeLessThanOrEqual((await page.getByTestId('main-button').boundingBox())!.y)
  })
})
