import { BALI_MEMBERS, groupDetail, homeApi, memberOut, userRef } from '../support/fixtures'
import { expect, openApp, test } from '../support/test'
import { compareShot, expectToneColours, mangoOnWhite } from '../support/theme'
import type { components } from '../../src/lib/api-schema'

type Schemas = components['schemas']
type Role = Schemas['MemberOut']['role']
const ALL: Schemas['MemberOut']['actions'] = ['role', 'owner', 'remove']

/** Figma 19: Ash (owner, gets back 126.40), Mei (admin, owes 30), Jun, Kai, Priya. */
function bali(viewer: Role, o: { priyaBalance?: string } = {}) {
  const acts = (target: Role) =>
    viewer === 'owner' && target !== 'owner' ? ALL : viewer === 'admin' && target === 'member' ? (['remove'] as const) : []
  const row = (id: number, name: string, username: string, role: Role, balance: string) =>
    memberOut(userRef(id, name, username), role, { balance, is_me: id === 1001, actions: id === 1001 ? [] : [...acts(role)] })
  return {
    ...BALI_MEMBERS,
    members: [
      row(1001, 'Ash Loo', 'ashloo', viewer, '126.40'),
      row(1002, 'Mei Ling', 'meiling', viewer === 'owner' ? 'admin' : 'owner', '-30.00'),
      row(1003, 'Jun Wei', 'junwei', 'member', '-42.40'),
      row(1004, 'Kai', 'kai.tan', 'member', '-42.00'),
      row(1005, 'Priya', 'priya', 'member', o.priyaBalance ?? '-12.00'),
    ],
  }
}
const noContent = { status: 204, body: null }
const api = (viewer: Role, extra: Record<string, unknown> = {}, o = {}) => ({
  ...homeApi(),
  'GET /api/groups/12': groupDetail({ id: 12, name: 'Bali Trip' }),
  'GET /api/groups/12/members': bali(viewer, o),
  ...extra,
})

for (const theme of ['light', 'dark'] as const) {
  test.describe(`members (${theme})`, () => {
    test('owner sees roles, balances and who they can manage (19 / 19D)', async ({ page }) => {
      await openApp(page, { theme, path: '/groups/12/members', api: api('owner') })
      await expect(page.getByText(/Tap someone to change their role or remove them/)).toBeVisible()
      await expect(page.getByTestId('member-row')).toHaveCount(5)
      const ash = page.getByTestId('member-row').filter({ hasText: 'Ash Loo' })
      await expect(ash).toContainText('Owner')
      await expect(ash).toContainText('@ashloo · you')
      await expect(ash).toContainText('gets back')
      await expect(ash).toContainText('S$126.40')
      await expect(page.getByRole('button', { name: /Ash Loo/ })).toHaveCount(0) // can't act on yourself
      const mei = page.getByRole('button', { name: /Mei Ling/ })
      await expect(mei).toContainText('Admin')
      await expect(mei).toContainText('owes')
      await expect(mei).toContainText('S$30.00')
      await expect(page.getByTestId('back-button')).toBeVisible()

      await expectToneColours(page, theme, ['owed', 'owe', 'brand-text'])
      if (theme === 'light') expect(await mangoOnWhite(page)).toEqual([])
      else await compareShot(page, '19D-members')
    })

    test('Settings → Members row lands here', async ({ page }) => {
      await openApp(page, { theme, path: '/groups/12/settings', api: api('owner') })
      await page.getByRole('button', { name: /Members/ }).click()
      await expect(page).toHaveURL(/\/groups\/12\/members$/)
    })

    test('member actions for an admin who owes (20): remove is blocked with the reason', async ({ page }) => {
      await openApp(page, { theme, path: '/groups/12/members', api: api('owner') })
      await page.getByRole('button', { name: /Mei Ling/ }).click()
      const sheet = page.getByRole('dialog')
      await expect(sheet.getByRole('heading', { name: /Mei Ling/ })).toBeVisible()
      await expect(sheet.getByText('@meiling · owes S$30.00 in this group')).toBeVisible()
      await expect(sheet.getByRole('button', { name: /Make regular member/ })).toBeEnabled()
      await expect(sheet.getByRole('button', { name: /Make owner/ })).toBeEnabled()
      await expect(sheet.getByRole('button', { name: /Remove from group/ })).toBeDisabled()
      await expect(sheet.getByText('Can’t yet: Mei still owes S$30.00. Settle first.')).toBeVisible()
    })

    test('demote sends the role and the sheet follows the refreshed list', async ({ page }) => {
      const app = await openApp(page, { theme, path: '/groups/12/members', api: api('owner', { 'PATCH /api/groups/12/members/1002': noContent }) })
      await page.getByRole('button', { name: /Mei Ling/ }).click()
      const sent = page.waitForRequest((r) => r.method() === 'PATCH' && r.url().endsWith('/members/1002'))
      const demoted = bali('owner')
      demoted.members[1] = { ...demoted.members[1], role: 'member' }
      app.setApi('GET /api/groups/12/members', demoted)
      await page.getByRole('dialog').getByRole('button', { name: /Make regular member/ }).click()
      expect((await sent).postDataJSON()).toEqual({ role: 'member' })
      await expect(page.getByRole('dialog').getByRole('button', { name: /Make admin/ })).toBeVisible()
    })

    test('transfer ownership after the confirm (23)', async ({ page }) => {
      await openApp(page, { theme, path: '/groups/12/members', api: api('owner', { 'POST /api/groups/12/transfer-ownership': noContent }) })
      await page.getByRole('button', { name: /Mei Ling/ }).click()
      let message = ''
      page.once('dialog', (d) => {
        message = d.message()
        void d.accept()
      })
      const sent = page.waitForRequest((r) => r.url().endsWith('/transfer-ownership'))
      await page.getByRole('dialog').getByRole('button', { name: /Make owner/ }).click()
      expect((await sent).postDataJSON()).toEqual({ user_id: 1002 })
      expect(message).toContain('Make Mei the owner?')
      expect(message).toContain('You’ll become an admin.')
      await expect(page.getByRole('dialog')).toHaveCount(0)
    })

    test('remove a settled member only after confirming', async ({ page }) => {
      await openApp(page, {
        theme, path: '/groups/12/members',
        api: api('owner', { 'DELETE /api/groups/12/members/1005': noContent }, { priyaBalance: '0.00' }),
      })
      const deletes: string[] = []
      page.on('request', (r) => r.method() === 'DELETE' && deletes.push(r.url()))
      await page.getByRole('button', { name: /Priya/ }).click()
      await expect(page.getByRole('dialog').getByText('They can rejoin later with the invite link.')).toBeVisible()
      page.once('dialog', (d) => d.dismiss())
      await page.getByRole('dialog').getByRole('button', { name: /Remove from group/ }).click()
      expect(deletes).toEqual([])
      page.once('dialog', (d) => d.accept())
      await page.getByRole('dialog').getByRole('button', { name: /Remove from group/ }).click()
      await expect.poll(() => deletes.length).toBe(1)
    })

    test('a double tap on Remove sends one request', async ({ page }) => {
      await openApp(page, {
        theme, path: '/groups/12/members',
        api: api('owner', { 'DELETE /api/groups/12/members/1005': noContent }, { priyaBalance: '0.00' }),
      })
      const deletes: string[] = []
      page.on('request', (r) => r.method() === 'DELETE' && deletes.push(r.url()))
      page.on('dialog', (d) => void d.accept())
      await page.getByRole('button', { name: /Priya/ }).click()
      // Two clicks in the same task: the second lands before React re-renders the disabled state.
      await page.getByRole('dialog').getByRole('button', { name: /Remove from group/ }).evaluate((el: HTMLElement) => {
        el.click()
        el.click()
      })
      await expect.poll(() => deletes.length).toBe(1)
      await page.waitForTimeout(300)
      expect(deletes).toHaveLength(1)
    })

    test('a double tap on a role change sends one request', async ({ page }) => {
      await openApp(page, { theme, path: '/groups/12/members', api: api('owner', { 'PATCH /api/groups/12/members/1003': noContent }) })
      const patches: string[] = []
      page.on('request', (r) => r.method() === 'PATCH' && patches.push(r.url()))
      await page.getByRole('button', { name: /Jun Wei/ }).click()
      await page.getByRole('dialog').getByRole('button', { name: /Make admin/ }).evaluate((el: HTMLElement) => {
        el.click()
        el.click()
      })
      await expect.poll(() => patches.length).toBe(1)
      await page.waitForTimeout(300)
      expect(patches).toHaveLength(1)
    })

    test('admin can only remove plain members', async ({ page }) => {
      await openApp(page, { theme, path: '/groups/12/members', api: api('admin') })
      await expect(page.getByRole('button', { name: /Mei Ling/ })).toHaveCount(0) // the owner
      await page.getByRole('button', { name: /Jun Wei/ }).click()
      const sheet = page.getByRole('dialog')
      await expect(sheet.getByRole('button', { name: /Remove from group/ })).toBeVisible()
      await expect(sheet.getByRole('button', { name: /Make owner|Make admin|Make regular member/ })).toHaveCount(0)
    })

    test('plain member sees the list read-only', async ({ page }) => {
      await openApp(page, { theme, path: '/groups/12/members', api: api('member') })
      await expect(page.getByTestId('member-row')).toHaveCount(5)
      await expect(page.getByRole('button', { name: /Mei Ling|Jun Wei|Kai|Priya/ })).toHaveCount(0)
      await expect(page.getByText(/Tap someone to change their role/)).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Invite more people' })).toBeVisible()
    })

    test('a refused action shows the server message in the sheet', async ({ page }) => {
      const forbidden = { status: 403, body: { error: { code: 'forbidden', message: 'Only the group owner can change member roles.', details: null } } }
      await openApp(page, { theme, path: '/groups/12/members', api: api('owner', { 'PATCH /api/groups/12/members/1003': forbidden }) })
      await page.getByRole('button', { name: /Jun Wei/ }).click()
      await page.getByRole('dialog').getByRole('button', { name: /Make admin/ }).click()
      await expect(page.getByRole('dialog').getByRole('alert')).toHaveText('Only the group owner can change member roles.')
    })
  })
}
