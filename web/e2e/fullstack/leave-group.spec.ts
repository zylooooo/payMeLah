import { expect, test } from '@playwright/test'
import type { paths } from '../../src/lib/api-schema'
import { ASH, E2E_BOT_TOKEN, signInitData } from '../support/initData.ts'
import { openRealApp, reseed } from '../support/seed.ts'

type GroupList = paths['/api/groups']['get']['responses'][200]['content']['application/json']
type PaymentIn = paths['/api/groups/{group_id}/payments']['post']['requestBody']['content']['application/json']

test.beforeAll(() => reseed())

test('leave is blocked while owing, then allowed after settling up', async ({ page }) => {
  const auth = { Authorization: `tma ${signInitData(ASH, E2E_BOT_TOKEN)}` }
  const list = (await (await page.request.get('/api/groups', { headers: auth })).json()) as GroupList
  const hostel = list.groups.find((g) => g.name === 'Hostel 5')!

  await openRealApp(page, { path: `/groups/${hostel.id}/settings` })
  await page.getByRole('button', { name: 'Leave group' }).click()
  const sheet = page.getByRole('dialog')
  await expect(sheet.getByRole('heading', { name: 'Settle up first, can?' })).toBeVisible()
  await expect(sheet.getByText('You owe S$18.20')).toBeVisible()
  await expect(page.getByTestId('main-button')).toHaveText('Settle up S$18.20')
  await page.getByTestId('main-button').click()
  await expect(page).toHaveURL(new RegExp(`/groups/${hostel.id}/settle$`))

  // Record the payment through the real API (Plan 4's own journey covers the settle-up UI).
  // Plan 4's PaymentIn: both parties explicit; Ash (the caller) is the payer. tsc fails here if the fields drift.
  const payment: PaymentIn = { from_user_id: 1001, to_user_id: 1002, amount: '18.20', currency: 'SGD' }
  const paid = await page.request.post(`/api/groups/${hostel.id}/payments`, { headers: auth, data: payment })
  expect(paid.ok()).toBe(true)

  await page.goto(`/groups/${hostel.id}/settings`) // fresh load: balances changed outside the app
  page.once('dialog', (d) => d.accept())
  await page.getByRole('button', { name: 'Leave group' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByTestId('group-card').filter({ hasText: 'Bali Trip' })).toBeVisible()
  await expect(page.getByTestId('group-card').filter({ hasText: 'Hostel 5' })).toHaveCount(0)
})
