import { homeApi, invitePreview } from '../support/fixtures'
import { expect, openApp, test } from '../support/test'

const err = (status: number, code: string, message: string) => ({ status, body: { error: { code, message, details: null } } })
const api = (extra: Record<string, unknown> = {}) => ({
  ...homeApi(),
  'GET /api/groups/12/invite': invitePreview(),
  'GET /api/groups/12*': err(404, 'not_found', 'Not found'), // Plan 2's group home after joining; this spec only checks the URL
  ...extra,
})

for (const theme of ['light', 'dark'] as const) {
  test.describe(`join (${theme})`, () => {
    test('invite link j12 opens the preview (25)', async ({ page }) => {
      await openApp(page, { theme, startParam: 'j12', api: api() })
      await expect(page).toHaveURL(/\/join\/12$/)
      await expect(page.getByRole('heading', { name: 'You’re invited!' })).toBeVisible()
      await expect(page.getByText('Ash Loo wants to split stuff with you.')).toBeVisible()
      await expect(page.getByText('Bali Trip', { exact: true })).toBeVisible()
      await expect(page.getByText('5 members · SGD')).toBeVisible()
      await expect(page.getByText(/Joining shows your Telegram name to the group/)).toBeVisible()
      await expect(page.getByTestId('main-button')).toHaveText('Join Bali Trip')
      await expect(page.getByTestId('secondary-button')).toHaveText('Not now')
      await expect(page.getByTestId('back-button')).toHaveCount(0) // entry point: Telegram shows Close
    })

    test('Join joins and opens the group', async ({ page }) => {
      await openApp(page, { theme, path: '/join/12', api: api({ 'POST /api/groups/12/join': { status: 204, body: null } }) })
      const sent = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/groups/12/join'))
      await page.getByTestId('main-button').click()
      await sent
      await expect(page).toHaveURL(/\/groups\/12$/)
    })

    test('double tap on Join sends exactly one POST', async ({ page }) => {
      await openApp(page, { theme, path: '/join/12', api: api({ 'POST /api/groups/12/join': { status: 204, body: null } }) })
      let posts = 0
      page.on('request', (r) => {
        if (r.method() === 'POST' && r.url().endsWith('/api/groups/12/join')) posts++
      })
      await page.getByTestId('main-button').evaluate((b: HTMLButtonElement) => {
        b.click()
        b.click() // second tap lands before React re-renders: loading must disable it
      })
      await expect(page).toHaveURL(/\/groups\/12$/)
      expect(posts).toBe(1)
    })

    test('Not now goes Home', async ({ page }) => {
      await openApp(page, { theme, path: '/join/12', api: api() })
      await page.getByTestId('secondary-button').click()
      await expect(page).toHaveURL(/\/$/)
    })

    test('already a member skips straight to the group', async ({ page }) => {
      await openApp(page, { theme, path: '/join/12', api: api({ 'GET /api/groups/12/invite': invitePreview({ already_member: true }) }) })
      await expect(page).toHaveURL(/\/groups\/12$/)
    })

    test('not in the Telegram chat: the preview is a dead end with a way out', async ({ page }) => {
      await openApp(page, { theme, path: '/join/12', api: api({ 'GET /api/groups/12/invite': err(404, 'not_found', 'Not found') }) })
      await expect(page.getByRole('heading', { name: 'Can’t open this invite' })).toBeVisible()
      await expect(page.getByTestId('main-button')).toHaveText('Go home')
      await page.getByTestId('main-button').click()
      await expect(page).toHaveURL(/\/$/)
    })

    test('a non-numeric invite id is the dead end, not a 422', async ({ page }) => {
      await openApp(page, { theme, path: '/join/x', api: api() })
      await expect(page.getByRole('heading', { name: 'Can’t open this invite' })).toBeVisible()
    })

    test('join refused (left the chat since): explains why', async ({ page }) => {
      await openApp(page, { theme, path: '/join/12', api: api({ 'POST /api/groups/12/join': err(404, 'not_found', 'Not found') }) })
      await page.getByTestId('main-button').click()
      await expect(page.getByRole('alert')).toHaveText('You need to be in the group’s Telegram chat first. Ask someone there to add you.')
      await expect(page).toHaveURL(/\/join\/12$/)
    })

    test('joined in the meantime (409): go to the group', async ({ page }) => {
      await openApp(page, { theme, path: '/join/12', api: api({ 'POST /api/groups/12/join': err(409, 'conflict', 'already') }) })
      await page.getByTestId('main-button').click()
      await expect(page).toHaveURL(/\/groups\/12$/)
    })

    test('long group names keep the button short', async ({ page }) => {
      await openApp(page, { theme, path: '/join/12', api: api({ 'GET /api/groups/12/invite': invitePreview({ name: 'Batch 2019 Orientation Committee Reunion' }) }) })
      await expect(page.getByTestId('main-button')).toHaveText('Join group')
    })
  })
}

test('a failed Join scrolls its message into view, again on a second try', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 })
  await openApp(page, { path: '/join/12', api: api({ 'POST /api/groups/12/join': err(500, 'internal', 'Could not save') }) })
  const main = page.getByTestId('main-button')
  const alert = page.getByRole('alert')
  async function joinFromTheTop() {
    await expect(main).toBeEnabled()
    await page.evaluate(() => window.scrollTo(0, 0))
    await main.click()
    await expect(page.locator('[role=alert]:not([data-first])')).toBeInViewport({ ratio: 1 })
    const box = (await alert.boundingBox())!
    expect(box.y + box.height).toBeLessThanOrEqual((await main.boundingBox())!.y)
  }
  await joinFromTheTop()
  await alert.evaluate((e) => e.setAttribute('data-first', ''))
  await joinFromTheTop()
})
