import type { Page } from '@playwright/test'
import { groupList, groupSummary } from '../support/fixtures'
import { expect, openApp, test } from '../support/test'
import { compareShot, expectToneColours, mangoOnWhite } from '../support/theme'

const JAPAN = groupSummary({
  id: 21, name: 'Japan 2025', member_count: 4, my_net: '0.00', is_archived: true,
  my_role: 'owner', owner_name: 'Ash', archived_at: '2026-03-14T10:00:00Z',
})
const CNY = groupSummary({
  id: 22, name: 'CNY Steamboat', member_count: 8, my_net: '0.00', is_archived: true,
  my_role: 'member', owner_name: 'Kai', archived_at: '2026-02-10T10:00:00Z',
})
const LIST = groupList([JAPAN, CNY], 2)
const noContent = { status: 204, body: null }
const card = (page: Page, name: string) => page.getByRole('listitem').filter({ hasText: name })
const ERR = (status: number, code: string) => ({ status, body: { error: { code, message: 'x', details: null } } })

for (const theme of ['light', 'dark'] as const) {
  test.describe(`archived ${theme}`, () => {
    test('lists archived groups; only the owner can restore', async ({ page }) => {
      await openApp(page, { path: '/archived', theme, api: { 'GET /api/groups': LIST } })
      await expect(page.getByText('Archived groups are read-only and hidden from Home. Only the owner can restore one.')).toBeVisible()
      await expect(card(page, 'Japan 2025')).toContainText(/4 members · archived Mar/)
      await expect(card(page, 'Japan 2025').getByTestId('amount')).toContainText('all settled')
      await expect(card(page, 'Japan 2025').getByRole('button', { name: 'Restore to Home' })).toBeVisible()
      await expect(card(page, 'CNY Steamboat').getByRole('button', { name: 'Restore to Home' })).toHaveCount(0)
      await expect(card(page, 'CNY Steamboat')).toContainText('Only the owner (Kai) can restore this.')
      await expect(page.getByText('Old trips live here. No clutter lah.')).toBeVisible()
      await expect(page.getByTestId('back-button')).toBeVisible()

      await expectToneColours(page, theme, ['brand-text'])
      if (theme === 'light') expect(await mangoOnWhite(page)).toEqual([])
      else await compareShot(page, '27D-archived')
    })

    test('restore calls unarchive and refetches the list', async ({ page }) => {
      await openApp(page, {
        path: '/archived', theme,
        api: { 'GET /api/groups': LIST, 'POST /api/groups/21/unarchive': noContent },
      })
      const post = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/groups/21/unarchive'))
      const refetch = post.then(() =>
        page.waitForRequest((r) => r.method() === 'GET' && r.url().includes('/api/groups?archived=true')),
      )
      await card(page, 'Japan 2025').getByRole('button', { name: 'Restore to Home' }).click()
      await post
      await refetch
    })

    test('restore forbidden', async ({ page }) => {
      await openApp(page, {
        path: '/archived', theme,
        api: { 'GET /api/groups': LIST, 'POST /api/groups/21/unarchive': ERR(403, 'forbidden') },
      })
      await card(page, 'Japan 2025').getByRole('button', { name: 'Restore to Home' }).click()
      await expect(card(page, 'Japan 2025').getByRole('alert')).toHaveText('Only the owner can restore this.')
      await expect(card(page, 'Japan 2025')).toBeVisible()
    })

    test('ownerless group and long names', async ({ page }) => {
      const orphan = groupSummary({ ...CNY, name: 'N'.repeat(255), owner_name: null })
      await openApp(page, { path: '/archived', theme, api: { 'GET /api/groups': groupList([orphan], 1) } })
      await expect(page.getByText('Only the owner can restore this.')).toBeVisible()
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    })

    test('empty', async ({ page }) => {
      await openApp(page, { path: '/archived', theme, api: { 'GET /api/groups': groupList([], 0) } })
      await expect(page.getByRole('heading', { name: 'Nothing archived' })).toBeVisible()
    })

    test('error', async ({ page }) => {
      await openApp(page, { path: '/archived', theme, api: { 'GET /api/groups': ERR(500, 'internal') } })
      await expect(page.getByRole('heading', { name: 'Alamak, something broke' })).toBeVisible()
    })
  })
}
