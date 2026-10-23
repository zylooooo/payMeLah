import { test as base, expect, type Page } from '@playwright/test'
import { a11yViolations, smallTargets } from './a11y'

type Reply = { status: number; body: unknown }
export type ApiMocks = Record<string, unknown>
type Entry = { method: string; re: RegExp; value: unknown }

const unmocked = new WeakMap<Page, string[]>()

/** Fails any test that makes an /api call it didn't mock. */
export const test = base.extend<{ apiGuard: void; axeAfterEach: void }>({
  apiGuard: [
    async ({ page }, use) => {
      const calls: string[] = []
      unmocked.set(page, calls)
      await use()
      expect(calls, 'unmocked /api calls').toEqual([])
    },
    { auto: true },
  ],
  axeAfterEach: [
    async ({ page }, use, testInfo) => {
      await use()
      const skip =
        testInfo.project.name !== 'mocked' ||
        testInfo.status !== 'passed' ||
        testInfo.annotations.some((a) => a.type === 'skip-axe')
      if (skip) return
      expect(await a11yViolations(page), 'axe serious/critical violations').toEqual([])
      expect(await smallTargets(page), 'touch targets under 24px').toEqual([])
    },
    { auto: true },
  ],
})
export { expect }

const isReply = (v: unknown): v is Reply =>
  typeof v === 'object' && v !== null && 'status' in v && 'body' in v

function compile(key: string, value: unknown): Entry {
  const [method, path] = key.split(' ')
  const pattern = path.replace(/[.?+^$()[\]{}|\\]/g, '\\$&').replace(/\*/g, '[^?]*')
  return { method, re: new RegExp(`^${pattern}(\\?.*)?$`), value }
}

export async function openApp(
  page: Page,
  opts: { path?: string; startParam?: string; theme?: 'light' | 'dark'; api: ApiMocks },
) {
  const entries = new Map(Object.entries(opts.api).map(([k, v]) => [k, compile(k, v)]))
  await page.addInitScript(
    ({ theme, startParam }) => Object.assign(window, { __PML_THEME__: theme, __PML_START_PARAM__: startParam }),
    { theme: opts.theme ?? 'light', startParam: opts.startParam },
  )
  await page.route('**/api/**', (route) => {
    const req = route.request()
    const { pathname, search } = new URL(req.url())
    // Most specific (longest) key first so "GET /api/groups?archived=true" beats "GET /api/groups".
    const hit = [...entries.entries()]
      .sort(([a], [b]) => b.length - a.length)
      .map(([, e]) => e)
      .find((e) => e.method === req.method() && e.re.test(pathname + search))
    if (!hit) {
      unmocked.get(page)?.push(`${req.method()} ${pathname}${search}`)
      return route.fulfill({ status: 599, json: { error: { code: 'unmocked', message: pathname, details: null } } })
    }
    const reply = isReply(hit.value) ? hit.value : { status: 200, body: hit.value }
    return route.fulfill({ status: reply.status, json: reply.body })
  })
  await page.goto(opts.path ?? '/')
  return {
    setApi(key: string, value: unknown) {
      entries.set(key, compile(key, value))
    },
  }
}
