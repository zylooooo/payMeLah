import { groupList, homeApi, me } from '../support/fixtures'
import { expect, openApp, test } from '../support/test'

const PENDING = { startgroup_url: 'https://t.me/payMeLahzDevBot?startgroup=cg_tok123' }

for (const theme of ['light', 'dark'] as const) {
  test.describe(`create group (${theme})`, () => {
    test.beforeEach(async ({ page }) => {
      // openLink() uses window.open in the mock env; record instead of leaving the app.
      await page.addInitScript(() => {
        window.open = ((url: string) => {
          ;(window as unknown as { __opened: string[] }).__opened = [
            ...((window as unknown as { __opened?: string[] }).__opened ?? []),
            url,
          ]
          return null
        }) as typeof window.open
      })
    })

    test('Home "New group" opens the form, not a group page (24)', async ({ page }) => {
      await openApp(page, { theme, api: homeApi() })
      await expect(page.getByTestId('secondary-button')).toHaveText('New group')
      await page.getByTestId('secondary-button').click()
      await expect(page).toHaveURL(/\/groups\/new$/)
      await expect(page.getByRole('textbox', { name: 'Group name' })).toBeVisible()
      await expect(page.getByText('Next, pick the Telegram group chat to link it to.')).toBeVisible()
      await expect(page.getByTestId('back-button')).toBeVisible()
    })

    test('first-run "Create your first group" opens the form (28)', async ({ page }) => {
      await openApp(page, {
        theme,
        api: { 'GET /api/me': me(), 'GET /api/groups': groupList([], 0), 'GET /api/activity': [] },
      })
      await expect(page.getByTestId('main-button')).toHaveText('Create your first group')
      await page.getByTestId('main-button').click()
      await expect(page).toHaveURL(/\/groups\/new$/)
    })

    test('Create group stays disabled until there is a name', async ({ page }) => {
      await openApp(page, { theme, path: '/groups/new', api: homeApi() })
      await expect(page.getByTestId('main-button')).toBeDisabled()
      await page.getByRole('textbox', { name: 'Group name' }).fill('   ')
      await expect(page.getByTestId('main-button')).toBeDisabled()
      await page.getByRole('textbox', { name: 'Group name' }).fill('Bali Trip')
      await expect(page.getByTestId('main-button')).toBeEnabled()
    })

    test('submits, opens the startgroup picker link and returns Home', async ({ page }) => {
      await openApp(page, { theme, path: '/groups/new', api: { ...homeApi(), 'POST /api/groups/pending': PENDING } })
      await page.getByRole('textbox', { name: 'Group name' }).fill('  Bali Trip ')
      await page.getByRole('textbox', { name: 'Description (optional)' }).fill('Villa, beach club')
      await page.getByRole('switch', { name: 'Simplify debts' }).click()
      const sent = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/groups/pending'))
      await page.getByTestId('main-button').click()
      expect((await sent).postDataJSON()).toEqual({
        name: 'Bali Trip',
        description: 'Villa, beach club',
        default_currency: 'SGD',
        simplify_debts: false,
      })
      await expect(page).toHaveURL(/\/$/)
      expect(await page.evaluate(() => (window as unknown as { __opened: string[] }).__opened)).toEqual([
        PENDING.startgroup_url,
      ])
    })

    test('double tap on Create group sends exactly one POST', async ({ page }) => {
      await openApp(page, { theme, path: '/groups/new', api: { ...homeApi(), 'POST /api/groups/pending': PENDING } })
      await page.getByRole('textbox', { name: 'Group name' }).fill('Bali Trip')
      let posts = 0
      page.on('request', (r) => {
        if (r.method() === 'POST' && r.url().endsWith('/api/groups/pending')) posts++
      })
      await page.getByTestId('main-button').evaluate((b: HTMLButtonElement) => {
        b.click()
        b.click() // second tap lands before React re-renders: the ref guard must drop it
      })
      await expect(page).toHaveURL(/\/$/)
      expect(posts).toBe(1)
      expect(await page.evaluate(() => (window as unknown as { __opened: string[] }).__opened)).toEqual([
        PENDING.startgroup_url,
      ])
    })

    test('empty description is omitted', async ({ page }) => {
      await openApp(page, { theme, path: '/groups/new', api: { ...homeApi(), 'POST /api/groups/pending': PENDING } })
      await page.getByRole('textbox', { name: 'Group name' }).fill('Flat')
      const sent = page.waitForRequest((r) => r.url().endsWith('/api/groups/pending'))
      await page.getByTestId('main-button').click()
      expect((await sent).postDataJSON()).toEqual({ name: 'Flat', default_currency: 'SGD', simplify_debts: true })
    })

    test('a server rejection is shown and the form stays', async ({ page }) => {
      await openApp(page, {
        theme,
        path: '/groups/new',
        api: {
          ...homeApi(),
          'POST /api/groups/pending': {
            status: 422,
            body: { error: { code: 'validation', message: 'name: String should have at most 255 characters', details: null } },
          },
        },
      })
      await page.getByRole('textbox', { name: 'Group name' }).fill('Bali')
      await page.getByTestId('main-button').click()
      await expect(page.getByRole('alert')).toContainText('at most 255 characters')
      await expect(page).toHaveURL(/\/groups\/new$/)
    })
  })
}
