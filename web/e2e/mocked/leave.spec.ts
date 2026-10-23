import { BALI_MEMBERS, groupDetail, homeApi, memberOut, userRef } from '../support/fixtures'
import { expect, openApp, test } from '../support/test'
import { compareShot, expectToneColours, mangoOnWhite } from '../support/theme'

const flat = groupDetail({
  id: 34, name: 'Flat 12-34', description: 'Rent, utilities and the aircon guy.',
  currency: 'SGD', simplify_debts: true, is_archived: false, created_at: '2026-01-10T08:00:00Z',
})
const flatMembers = (myBalance: string) => ({
  ...BALI_MEMBERS,
  invite_link: 'https://t.me/payMeLahzDevBot/app?startapp=j34',
  members: [
    memberOut(userRef(1002, 'Wen', 'wen'), 'owner', { balance: String(-Number(myBalance)) }),
    memberOut(userRef(1001, 'Ash Loo', 'ashloo'), 'member', { is_me: true, balance: myBalance }),
  ],
})
const notFound = { status: 404, body: { error: { code: 'not_found', message: 'Not found', details: null } } }
const api = (myBalance: string, extra: Record<string, unknown> = {}) => ({
  ...homeApi(),
  'GET /api/groups/34': flat,
  'GET /api/groups/34/members': flatMembers(myBalance),
  'GET /api/groups/34/*': notFound, // Plan 4 screens we navigate to; this spec only checks the URL
  ...extra,
})

for (const theme of ['light', 'dark'] as const) {
  test.describe(`leave (${theme})`, () => {
    test('owing: settle-first sheet (21 / 21D) with Settle up in the bottom bar', async ({ page }) => {
      await openApp(page, { theme, path: '/groups/34/settings', api: api('-18.20') })
      await page.getByRole('button', { name: 'Leave group' }).click()
      const sheet = page.getByRole('dialog')
      await expect(sheet.getByRole('heading', { name: 'Settle up first, can?' })).toBeVisible()
      await expect(sheet.getByText('You still owe S$18.20 in Flat 12-34. Clear it before leaving so nobody’s left hanging.')).toBeVisible()
      await expect(sheet.getByText('You owe S$18.20')).toBeVisible()
      await expect(page.getByTestId('secondary-button')).toHaveText('Not now')
      await expect(page.getByTestId('main-button')).toHaveText('Settle up S$18.20')

      await expectToneColours(page, theme, ['owe', 'brand-text'])
      if (theme === 'light') expect(await mangoOnWhite(page)).toEqual([])
      else await compareShot(page, '21D-leave-blocked')

      await page.getByTestId('main-button').click()
      await expect(page).toHaveURL(/\/groups\/34\/settle$/)
    })

    test('owed: sheet points to balances instead', async ({ page }) => {
      await openApp(page, { theme, path: '/groups/34/settings', api: api('5.00') })
      await page.getByRole('button', { name: 'Leave group' }).click()
      await expect(page.getByRole('dialog').getByText('You’re owed S$5.00')).toBeVisible()
      await page.getByTestId('main-button').click()
      await expect(page).toHaveURL(/\/groups\/34\/balances$/)
    })

    test('Not now closes the sheet and clears the bottom bar', async ({ page }) => {
      await openApp(page, { theme, path: '/groups/34/settings', api: api('-18.20') })
      await page.getByRole('button', { name: 'Leave group' }).click()
      await page.getByTestId('secondary-button').click()
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await expect(page.getByTestId('main-button')).toHaveCount(0)
      await expect(page.getByTestId('secondary-button')).toHaveCount(0)
    })

    test('settled (18b): confirm (22), leave, land Home', async ({ page }) => {
      await openApp(page, { theme, path: '/groups/34/settings', api: api('0.00', { 'POST /api/groups/34/leave': { status: 204, body: null } }) })
      let message = ''
      page.once('dialog', (d) => {
        message = d.message()
        void d.accept()
      })
      const sent = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/groups/34/leave'))
      await page.getByRole('button', { name: 'Leave group' }).click()
      await sent
      expect(message).toContain('Leave Flat 12-34?')
      expect(message).toContain('You’re all square here.')
      await expect(page).toHaveURL(/\/$/)
    })

    test('balance changed since loading: the server 409 still shows the sheet', async ({ page }) => {
      const conflict = { status: 409, body: { error: { code: 'outstanding_balance', message: 'Member has an outstanding balance of -7.50 SGD.', details: { amount: '-7.50', currency: 'SGD' } } } }
      await openApp(page, { theme, path: '/groups/34/settings', api: api('0.00', { 'POST /api/groups/34/leave': conflict }) })
      page.once('dialog', (d) => d.accept())
      await page.getByRole('button', { name: 'Leave group' }).click()
      await expect(page.getByRole('dialog').getByText('You owe S$7.50')).toBeVisible()
      await expect(page).toHaveURL(/\/groups\/34\/settings$/)
    })
  })
}
