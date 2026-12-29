import { expensePage, groupDetail, groupList, homeApi, me, paymentPage } from '../support/fixtures'
import { expect, openApp, test } from '../support/test'

// chat_button_id null: Telegram couldn't prepare the in-app picker, so the startgroup link is used.
const PENDING = { token: 'tok123', startgroup_url: 'https://t.me/payMeLahzDevBot?startgroup=cg_tok123', chat_button_id: null }
const PICKER = { ...PENDING, chat_button_id: 'btn42' }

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

// Telegram 9.6+: the in-app chat picker (requestChat). Bot replies are mocked via the status poll.
test.describe('create group via the in-app chat picker', () => {
  const opened = (page: import('@playwright/test').Page) =>
    page.evaluate(() => (window as unknown as { __opened?: string[] }).__opened ?? [])
  const chatRequests = (page: import('@playwright/test').Page) =>
    page.evaluate(() => (window as unknown as { __chatRequests?: unknown[] }).__chatRequests ?? [])

  async function submit(
    page: import('@playwright/test').Page,
    outcome: 'sent' | 'cancelled' | 'error',
    api: Record<string, unknown> = {},
    version = '9.6',
  ) {
    await page.addInitScript(
      ({ version, outcome }) => {
        Object.assign(window, { __PML_TG_VERSION__: version, __PML_REQUEST_CHAT__: outcome })
        window.open = ((url: string) => {
          const w = window as unknown as { __opened?: string[] }
          w.__opened = [...(w.__opened ?? []), url]
          return null
        }) as typeof window.open
      },
      { version, outcome },
    )
    await openApp(page, { path: '/groups/new', api: { ...homeApi(), 'POST /api/groups/pending': PICKER, ...api } })
    await page.getByRole('textbox', { name: 'Group name' }).fill('Bali Trip')
    await page.getByTestId('main-button').click()
  }

  test('bot already in the picked chat: opens the new group', async ({ page }) => {
    await submit(page, 'sent', {
      'GET /api/groups/pending/tok123': { status: 'created', group_id: 12 },
      'GET /api/groups/12': groupDetail(),
      'GET /api/groups/12/expenses*': expensePage([]),
      'GET /api/groups/12/payments*': paymentPage([]),
    })
    await expect(page).toHaveURL(/\/groups\/12$/)
    expect(await chatRequests(page)).toEqual([{ req_id: 'btn42' }])
    expect(await opened(page)).toEqual([])
  })

  test('bot not in the picked chat: falls back to the add-bot link', async ({ page }) => {
    await submit(page, 'sent', { 'GET /api/groups/pending/tok123': { status: 'needs_bot', group_id: null } })
    await expect(page).toHaveURL(/\/$/)
    expect(await opened(page)).toEqual([PICKER.startgroup_url])
  })

  test('bot failed to create it: shows an error and Create works again', async ({ page }) => {
    await submit(page, 'sent', { 'GET /api/groups/pending/tok123': { status: 'failed', group_id: null } })
    await expect(page.getByRole('alert')).toContainText('Please try again')
    await expect(page).toHaveURL(/\/groups\/new$/)
    await expect(page.getByTestId('main-button')).toBeEnabled()
  })

  test('server forgot the token while polling: goes Home, no error, no second link', async ({ page }) => {
    await submit(page, 'sent', {
      'GET /api/groups/pending/tok123': { status: 404, body: { error: { code: 'not_found', message: 'Pending group not found', details: null } } },
    })
    await expect(page).toHaveURL(/\/$/)
    expect(await opened(page)).toEqual([])
  })

  test('closing the picker stays on the form and Create works again', async ({ page }) => {
    await submit(page, 'cancelled')
    await expect(page.getByTestId('main-button')).toBeEnabled()
    await expect(page).toHaveURL(/\/groups\/new$/)
    expect(await chatRequests(page)).toHaveLength(1)
    expect(await opened(page)).toEqual([])
    await page.getByTestId('main-button').click() // the tap guard was reset
    await expect.poll(() => chatRequests(page)).toHaveLength(2)
  })

  test('a broken picker falls back to the add-bot link', async ({ page }) => {
    await submit(page, 'error')
    await expect(page).toHaveURL(/\/$/)
    expect(await opened(page)).toEqual([PICKER.startgroup_url])
  })

  test('older Telegram (< 9.6) uses the add-bot link straight away', async ({ page }) => {
    await submit(page, 'sent', {}, '9.5')
    await expect(page).toHaveURL(/\/$/)
    expect(await chatRequests(page)).toEqual([])
    expect(await opened(page)).toEqual([PICKER.startgroup_url])
  })
})

test('a rejected Create scrolls its message into view', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 })
  await openApp(page, {
    path: '/groups/new',
    api: { ...homeApi(), 'POST /api/groups/pending': { status: 500, body: { error: { code: 'internal', message: 'Could not save', details: null } } } },
  })
  await page.getByRole('textbox', { name: 'Group name' }).fill('Bali')
  await page.evaluate(() => window.scrollTo(0, 0))
  expect(await page.evaluate(() => window.scrollY)).toBe(0) // the message goes last, below the fold from here
  await page.getByTestId('main-button').click()
  const alert = page.getByRole('alert')
  await expect(alert).toBeInViewport({ ratio: 1 })
  const box = (await alert.boundingBox())!
  expect(box.y + box.height).toBeLessThanOrEqual((await page.getByTestId('main-button').boundingBox())!.y)
})
