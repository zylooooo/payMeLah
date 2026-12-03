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
          'GET /api/activity': [activityItem(), payment({ created_at: hoursAgo(3) })],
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

test('group chips filter the feed by group', async ({ page }) => {
  await openApp(page, {
    path: '/activity',
    api: {
      'GET /api/me': me(),
      'GET /api/groups': groupList([groupSummary(), groupSummary({ id: 14, name: 'Flat 12-34' })]),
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
  await expect(page.getByRole('button', { name: 'All groups' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Flat 12-34' }).click()
  await expect(page.getByRole('button', { name: 'Flat 12-34' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('activity-empty')).toHaveText('Nothing in this group yet.')
  expect(asked).toEqual(['14'])
})
