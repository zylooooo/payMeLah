import { activityItem, expenseDetail, groupList, groupSummary, homeApi, hoursAgo, me, payment } from '../support/fixtures'
import { expect, openApp, test } from '../support/test'

const page20 = (start: number, group_id = 12) =>
  Array.from({ length: 20 }, (_, i) =>
    activityItem({ id: start + i, group_id, description: `Item ${start + i}`, created_at: hoursAgo(start + i) }),
  )

for (const theme of ['light', 'dark'] as const) {
  test.describe(theme, () => {
    test('lists expenses and payments by day, and a row opens its expense', async ({ page }) => {
      await openApp(page, {
        theme,
        path: '/activity',
        api: {
          ...homeApi(),
          // hoursAgo(0): any earlier and between 00:00 and 03:00 the rows fall on yesterday, with no "Today" heading
          'GET /api/activity': [activityItem({ created_at: hoursAgo(0) }), payment({ created_at: hoursAgo(0) })],
          'GET /api/expenses/1': expenseDetail({ id: 1 }),
        },
      })
      await expect(page.getByRole('heading', { level: 1, name: 'Activity' })).toBeVisible()
      await expect(page.getByTestId('back-button')).toBeVisible()
      await expect(page.getByRole('heading', { level: 2, name: 'Today' })).toBeVisible()
      await expect(page.getByTestId('payment-row')).toContainText('you sent')
      await expect(page.getByTestId('activity-end')).toHaveText('That’s everything.') // a short page is the end
      await page.getByTestId('activity-row').click()
      await expect(page).toHaveURL(/\/expenses\/1$/)
    })

    test('nothing yet shows the empty line', async ({ page }) => {
      await openApp(page, { theme, path: '/activity', api: { ...homeApi(), 'GET /api/activity': [] } })
      await expect(page.getByTestId('activity-empty')).toBeVisible()
    })
  })
}

test('scrolling to the end loads the next page with the oldest item as the cursor', async ({ page }) => {
  await openApp(page, { path: '/activity', api: homeApi() })
  const first = page20(1)
  const cursors: string[] = []
  await page.route(/\/api\/activity\?/, (route) => {
    const before = new URL(route.request().url()).searchParams.get('before')
    if (before) cursors.push(before)
    return route.fulfill({ json: before ? [activityItem({ id: 99, description: 'Oldest one', created_at: hoursAgo(200) })] : first })
  })
  await page.reload()
  await expect(page.getByTestId('activity-row')).toHaveCount(20)
  await page.getByTestId('activity-row').last().scrollIntoViewIfNeeded()
  await expect(page.getByTestId('activity-row').filter({ hasText: 'Oldest one' })).toBeVisible()
  await expect(page.getByTestId('activity-end')).toBeVisible()
  expect(cursors).toEqual([first[19].created_at])
})

test('a failed older page keeps the rows and offers Try again', async ({ page }) => {
  await openApp(page, { path: '/activity', api: homeApi() })
  let fail = true
  await page.route(/\/api\/activity\?/, (route) => {
    const before = new URL(route.request().url()).searchParams.get('before')
    if (!before) return route.fulfill({ json: page20(1) })
    if (fail) return route.fulfill({ status: 503, json: { error: { code: 'internal', message: 'down', details: null } } })
    return route.fulfill({ json: [activityItem({ id: 99, description: 'Oldest one', created_at: hoursAgo(200) })] })
  })
  await page.reload()
  await page.getByTestId('activity-row').last().scrollIntoViewIfNeeded()
  await expect(page.getByText('Couldn’t load older activity.')).toBeVisible()
  await expect(page.getByTestId('activity-row')).toHaveCount(20)
  fail = false
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByTestId('activity-row').filter({ hasText: 'Oldest one' })).toBeVisible()
})

test('the group filter opens a sheet, filters the feed, and clears back to all', async ({ page }) => {
  await openApp(page, {
    path: '/activity',
    api: {
      'GET /api/me': me(),
      'GET /api/groups': groupList([
        groupSummary({ last_activity_at: hoursAgo(30) }),
        groupSummary({ id: 14, name: 'Flat 12-34', last_activity_at: hoursAgo(2) }),
      ]),
      'GET /api/activity': [activityItem()],
    },
  })
  const asked: string[] = []
  await page.route(/\/api\/activity\?/, (route) => {
    const g = new URL(route.request().url()).searchParams.get('group_id')
    if (g) asked.push(g)
    return route.fulfill({ json: g === '14' ? [] : [activityItem()] })
  })
  await page.reload()
  await expect(page.getByTestId('activity-row')).toHaveCount(1)
  await page.getByRole('button', { name: 'Filter by group: All groups' }).click()
  const sheet = page.getByRole('dialog', { name: 'Filter by group' })
  // Most recently active first, after the All row.
  await expect(sheet.getByRole('button')).toHaveText([/All groups/, /Flat 12-34/, /Bali Trip/])
  await expect(sheet.getByRole('button', { name: /All groups/ })).toHaveAttribute('aria-current', 'true')
  await expect(sheet.getByRole('searchbox')).toHaveCount(0) // two groups need no search
  await sheet.getByRole('button', { name: /Flat 12-34/ }).click()
  await expect(sheet).toBeHidden()
  await expect(page.getByTestId('activity-empty')).toHaveText('Nothing in this group yet.')
  expect(asked).toEqual(['14'])
  await page.getByRole('button', { name: 'Show all groups' }).click()
  await expect(page.getByTestId('activity-row')).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Filter by group: All groups' })).toBeVisible()
})

test('many groups get a search box in the filter sheet', async ({ page }) => {
  const groups = Array.from({ length: 10 }, (_, i) => groupSummary({ id: 30 + i, name: i === 7 ? 'Penang <3' : `Trip ${i}` }))
  await openApp(page, { path: '/activity', api: { ...homeApi(), 'GET /api/groups': groupList(groups) } })
  await page.getByRole('button', { name: 'Filter by group: All groups' }).click()
  const sheet = page.getByRole('dialog', { name: 'Filter by group' })
  await sheet.getByRole('searchbox', { name: 'Search groups' }).fill('pen')
  await expect(sheet.getByRole('button')).toHaveText([/Penang <3/])
  await sheet.getByRole('searchbox').fill('zzz')
  await expect(sheet.getByText('No group matches “zzz”.')).toBeVisible()
})
