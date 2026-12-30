import type { Page } from '@playwright/test'
import {
  activityItem, addExpenseApi, balances, categoryBill, debt, expenseDetail, expenseItem, expensePage, groupDetail, groupList, groupSummary,
  invitePreview, me, memberBalance, memberOut, participant, payment, paymentPage, userRef,
} from '../support/fixtures'
import { SCREENS } from '../support/screens'
import { expect, openApp, test } from '../support/test'

/** The smallest phone we design for, and the common small Android. */
const WIDTHS = [320, 360]
function narrow(title: string, body: (page: Page) => Promise<void>) {
  for (const width of WIDTHS)
    test(`narrow ${width}: ${title}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 640 })
      await body(page)
    })
}

const LONG = 'Bartholomew Chandrasekharan' // 27 letters
const WORD = 'Wolfeschlegelsteinhausenbergerdorffwelch' // 40 letters, nowhere to break
const BIG = '1000000.00'

const ME = userRef(1001, 'Ash Loo', 'ash')
const WOLF = userRef(1002, WORD, WORD.toLowerCase())
const BART = userRef(1003, LONG, 'bartholomew_c')
const MEI = userRef(1004, 'Mei Ling', 'mei')
const PEOPLE = [
  ME, WOLF, BART, MEI,
  ...['Jun Wei', 'Kai', 'Priya', 'Wen', 'Sam', 'Devi'].map((n, i) => userRef(1005 + i, n)),
]

const members = {
  currency: 'SGD',
  invite_link: 'https://t.me/payMeLahzDevBot/app?startapp=j12',
  members: PEOPLE.map((u, i) =>
    memberOut(u, i === 0 ? 'owner' : i < 3 ? 'admin' : 'member', {
      balance: i % 2 ? BIG : `-${BIG}`,
      actions: i ? ['remove'] : [],
    }),
  ),
}
const group = groupDetail({ name: WORD, description: WORD, member_count: 10, my_net: `-${BIG}`, owes_to_count: 9 })
const groups = [
  groupSummary({ name: WORD, member_count: 10, my_net: BIG, owner_name: WORD }),
  groupSummary({ id: 14, name: LONG, member_count: 10, my_net: `-${BIG}`, currency: 'IDR', owner_name: WORD, my_role: 'member' }),
  groupSummary({ id: 15, name: 'Friday Makan', my_net: BIG, currency: 'MYR' }),
]
const activity = [
  activityItem({ description: WORD, group_name: WORD, amount: BIG, my_net: `-${BIG}`, payer: WOLF }),
  activityItem({ id: 2, description: LONG, group_name: LONG, amount: BIG, my_net: BIG, payer: BART }),
  payment({ id: 3, from_user: WOLF, to_user: ME, amount: BIG, group_name: WORD }),
  payment({ id: 4, from_user: BART, to_user: MEI, amount: BIG, group_name: LONG }),
]
const user = me({ first_name: WORD, display_name: WORD, username: WORD.toLowerCase() })
const home = {
  'GET /api/me': user,
  'GET /api/groups': groupList(groups, 2),
  'GET /api/groups?archived=true': groupList(groups.map((g) => ({ ...g, is_archived: true, archived_at: '2026-09-01T00:00:00Z' }))),
  'GET /api/activity': activity,
}
const inGroup = { ...home, 'GET /api/me': me(), 'GET /api/groups/12': group, 'GET /api/groups/12/members': members }
const add = addExpenseApi({ 'GET /api/groups/12': group, 'GET /api/groups/12/members': members })

const ledger = (simplified: boolean) =>
  balances({
    group_name: WORD,
    simplified,
    members: PEOPLE.map((u, i) => memberBalance(u, i % 2 ? BIG : `-${BIG}`)),
    debts: [debt(ME, WOLF, BIG), debt(BART, ME, BIG), debt(MEI, ME, BIG, 64800), debt(WOLF, BART, BIG)],
    categories: (['accommodation', 'food_and_drink', 'entertainment', 'other'] as const).map((category) => ({
      category, total: BIG, my_share: BIG,
    })),
    my: { total_paid: BIG, total_share: BIG, net_balance: `-${BIG}`, payments_sent: BIG, payments_received: BIG },
  })
const owing = { 'GET /api/me': me(), 'GET /api/groups/12/balances': ledger(true) }

/** The shared screens again, with the longest names and amounts we expect. */
const DATA: Record<string, Record<string, unknown>> = {
  home,
  group: {
    ...inGroup,
    'GET /api/groups/12/expenses': expensePage([
      expenseItem({ id: 1, description: WORD, amount: BIG, my_net: BIG, payer: WOLF }),
      expenseItem({ id: 2, description: LONG, amount: BIG, my_net: `-${BIG}`, payer: BART }),
      expenseItem({ id: 3, description: WORD, amount: BIG, my_net: null, payer: WOLF }),
    ]),
    'GET /api/groups/12/payments*': paymentPage([
      payment({ id: 3, from_user: WOLF, to_user: ME, amount: BIG }),
      payment({ id: 4, from_user: BART, to_user: MEI, amount: BIG }),
    ]),
  },
  'expense detail': {
    'GET /api/me': me(),
    'GET /api/expenses/7': expenseDetail({
      group_name: WORD, description: WORD, amount: BIG, currency: 'IDR', payer: WOLF, created_by: BART,
      conversion: { currency: 'SGD', amount: BIG, rate: '1.00' },
      participants: PEOPLE.map((u) => participant(u, BIG)),
    }),
  },
  'add expense': add,
  balances: owing,
  settle: owing,
  settings: inGroup,
  members: inGroup,
  profile: { 'GET /api/me': user },
}

/**
 * Everything that sticks out sideways: past the screen, past a card or field (anything with a fill or that
 * clips), past its parent's padding, or text past its own box. `truncate` and `overflow-x-auto` are on purpose.
 */
async function overflows(page: Page): Promise<string[]> {
  await page.evaluate(async () => {
    await document.fonts.ready
    const running = document.getAnimations().filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
    await Promise.allSettled(running.map((a) => a.finished))
  })
  return page.evaluate(() => {
    const found = new Set<string>()
    const width = document.documentElement.clientWidth
    const sideways = document.documentElement.scrollWidth - width
    if (sideways > 0) found.add(`page scrolls sideways by ${sideways}px`)
    const name = (e: Element) =>
      `${e.tagName.toLowerCase()} "${(e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 40)}"`
    const report = (what: string, by: number) => by > 1 && found.add(`${what} by ${Math.round(by)}px`)
    const past = (r: DOMRect, left: number, right: number) => Math.max(left - r.left, r.right - right)
    // Telegram draws the real buttons itself; these are the mock's stand-ins.
    const ignored = '[data-testid$="-button"], [data-base-ui-focus-guard], .sr-only, input[aria-hidden="true"], .overflow-x-auto *, .truncate *, svg *'

    for (const el of document.body.querySelectorAll<HTMLElement>('*')) {
      if (el.closest(ignored)) continue
      const style = getComputedStyle(el)
      const box = el.getBoundingClientRect()
      // A truncated name squeezed to nothing has no width, so the checks below would skip it.
      if (el.matches('.truncate') && el.textContent?.trim() && el.scrollWidth > el.clientWidth && el.clientWidth < 40)
        found.add(`${name(el)} squeezed to ${el.clientWidth}px`)
      // Text that breaks anywhere can shrink to a letter or two a line instead.
      const own = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim())
      if (own && style.overflowWrap === 'anywhere' && style.display !== 'inline' && el.clientWidth < 40 && box.height > 2 * parseFloat(style.lineHeight))
        found.add(`${name(el)} squeezed to ${el.clientWidth}px`)
      if (box.width === 0 || box.height === 0 || style.visibility === 'hidden') continue
      // An amount may not be half hidden in its field. (A typed sum, or one over the limit, scrolls.)
      if (el instanceof HTMLInputElement && el.inputMode === 'decimal' && /^[\d.,]+$/.test(el.value) && !el.ariaInvalid)
        report(`${name(el)} cuts off ${el.value}`, el.scrollWidth - el.clientWidth)

      // A sheet scrolls up and down; it must not scroll sideways too.
      if (/auto|scroll/.test(style.overflowY) && !el.matches('.overflow-x-auto, input, textarea'))
        report(`${name(el)} scrolls sideways`, el.scrollWidth - el.clientWidth)

      const texts = el.matches('.truncate')
        ? []
        : [...el.childNodes].flatMap((n) => {
            if (n.nodeType !== Node.TEXT_NODE || !n.textContent?.trim()) return []
            const range = document.createRange()
            range.selectNodeContents(n)
            return [...range.getClientRects()]
          })

      for (const r of [box, ...texts]) report(`${name(el)} past the screen`, past(r, 0, width))
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
        const s = getComputedStyle(a)
        if (s.backgroundColor === 'rgba(0, 0, 0, 0)' && s.overflowX === 'visible') continue
        const edge = a.getBoundingClientRect()
        for (const r of [box, ...texts]) report(`${name(el)} past ${name(a)}`, past(r, edge.left, edge.right))
      }
      // Text wider than the box it is set in spills over whatever sits beside it.
      let block: HTMLElement = el
      while (getComputedStyle(block).display === 'inline' && block.parentElement) block = block.parentElement
      const inside = block.getBoundingClientRect()
      for (const r of texts) report(`${name(el)} text past its box`, past(r, inside.left, inside.right))

      const parent = el.parentElement!
      const p = getComputedStyle(parent)
      const placed = /absolute|fixed/.test(style.position) || parseFloat(style.marginLeft) < 0 || parseFloat(style.marginRight) < 0
      if (placed || style.display === 'inline' || p.display === 'contents') continue
      const outer = parent.getBoundingClientRect()
      report(
        `${name(el)} past the padding of ${name(parent)}`,
        past(box, outer.left + parseFloat(p.paddingLeft), outer.right - parseFloat(p.paddingRight)),
      )
    }
    return [...found]
  })
}

async function fits(page: Page, state: string) {
  expect.soft(await overflows(page), state).toEqual([])
}

async function open(page: Page, path: string, api: Record<string, unknown>) {
  await openApp(page, { path, api })
}

/** What a screen needs done before it shows its longest content. */
const THEN: Record<string, (page: Page) => Promise<void>> = {
  'add expense': async (page) => {
    await page.getByLabel('Amount', { exact: true }).fill('1000000') // as typed, without the sen
    await fits(page, 'typed amount')
    await page.getByLabel('Amount', { exact: true }).fill(BIG)
    await page.getByLabel('What was it for?').fill(WORD)
    await fits(page, 'filled in')
    await page.getByRole('button', { name: /^Paid by/ }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await fits(page, 'who paid sheet')
    await page.getByRole('dialog').getByRole('button', { name: WORD }).click()
    await expect(page.getByRole('dialog')).toBeHidden()
    await fits(page, 'long payer in the sentence')
    await page.getByRole('button', { name: /^Calculator/ }).click()
    await expect(page.getByRole('dialog', { name: 'Calculator' })).toBeVisible()
    await fits(page, 'calculator sheet')
    await page.getByRole('button', { name: 'Add service charge & GST' }).click()
    await expect(page.getByRole('dialog', { name: 'Service charge & GST' })).toBeVisible()
    await fits(page, 'service charge sheet')
    await page.getByRole('button', { name: /^Use / }).click()
    await expect(page.getByRole('dialog')).toBeHidden()
    await expect(page.getByText(/^Incl\. /)).toBeVisible()
  },
  settle: async (page) => {
    await page.getByRole('textbox', { name: 'Amount' }).fill('1000000')
    await fits(page, 'typed amount')
    await page.getByRole('textbox', { name: 'Amount' }).fill(BIG)
  },
  balances: async (page) => {
    await page.getByText('How this is worked out').click()
  },
}

for (const [name, path, , content] of SCREENS)
  narrow(`${name} fits`, async (page) => {
    await open(page, path, DATA[name])
    await expect(content(page)).toBeVisible()
    await THEN[name]?.(page)
    await fits(page, name)
  })

// ---------- the split step, and the other lists of people and groups ----------

async function openSplit(page: Page, mode: string) {
  await open(page, '/groups/12/expenses/new', add)
  await page.getByLabel('Amount', { exact: true }).fill(BIG)
  await page.getByRole('button', { name: 'Split equally, change' }).click()
  await page.getByRole('radio', { name: mode }).check({ force: true }) // sr-only radio inside its label chip
}
const nameOf = (i: number) => (i === 0 ? 'You' : PEOPLE[i].display_name)

for (const mode of ['Equal', 'Percent', 'Shares'])
  narrow(`split ${mode} fits`, async (page) => {
    await openSplit(page, mode)
    if (mode === 'Percent') for (let i = 0; i < 10; i++) await page.getByLabel(`Percent for ${nameOf(i)}`).fill('100')
    if (mode === 'Shares')
      for (let i = 0; i < 10; i++) await page.getByRole('button', { name: `More shares for ${nameOf(i)}` }).click()
    await fits(page, mode)
  })

narrow('split Exact fits', async (page) => {
  await openSplit(page, 'Exact')
  for (let i = 0; i < 10; i++) await page.getByLabel(`Amount for ${nameOf(i)}`).fill(BIG)
  await page.getByLabel(`Amount for ${WORD}`).focus()
  await fits(page, '1,000,000.00 each')
  await page.getByLabel(`Amount for You`).fill('999999+1')
  await fits(page, 'typed million')
  await page.getByLabel(`Amount for You`).fill('999999999+0.99')
  await expect(page.getByText('= S$999,999,999.99')).toBeVisible()
  await fits(page, 'typed sum')
  await page.getByLabel(`Amount for You`).fill('1000000,50')
  await expect(page.getByText('Did you mean')).toBeVisible()
  await fits(page, 'both choices')
  await page.getByLabel(`Amount for You`).fill('99999999999')
  await fits(page, 'over the limit')
})

narrow('split Items fits', async (page) => {
  await openSplit(page, 'Items')
  await page.getByRole('button', { name: '+ Add item' }).click()
  await page.getByLabel('Name of item 1').fill(WORD)
  await page.getByLabel(`Price of ${WORD}`).fill(BIG)
  await page.getByRole('group', { name: `Who had ${WORD}` }).getByRole('button', { name: 'All' }).click()
  await fits(page, '1,000,000.00')
  await page.getByLabel(`Price of ${WORD}`).fill('999999999+0.99')
  await expect(page.getByText('= S$999,999,999.99')).toBeVisible()
  await fits(page, 'typed sum')
  await page.getByLabel(`Price of ${WORD}`).fill('1000000,50')
  await expect(page.getByText('Did you mean')).toBeVisible()
  await fits(page, 'both choices')
})

narrow('all debts, with the bills behind one, fits', async (page) => {
  await open(page, '/groups/12/balances', {
    'GET /api/me': me(),
    'GET /api/groups/12/balances': ledger(false),
    'GET /api/groups/12/balances/with/1002': {
      currency: 'SGD',
      total: `-${BIG}`,
      items: [{ kind: 'expense', id: 1, description: WORD, category: 'other', date: '2026-09-23', amount: `-${BIG}` }],
    },
  })
  await page.getByRole('button', { name: `See bills with ${WORD}` }).click()
  await expect(page.getByTestId('pair-item')).toBeVisible()
  await fits(page, 'all debts')
  await page.getByRole('button', { name: 'Change it here' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await fits(page, 'view sheet')
})

narrow('the category chart in focus, with its bills, fits', async (page) => {
  const share = { my_share: BIG, amount: BIG, original: { currency: 'MYR', amount: BIG } }
  await open(page, '/groups/12/balances', {
    ...owing,
    'GET /api/groups/12/balances/bills': {
      currency: 'SGD',
      categories: [{ category: 'accommodation', total: BIG, my_share: BIG }],
      items: [categoryBill({ ...share, description: WORD, payer: WOLF, category: 'accommodation' })],
    },
  })
  await page.getByRole('button', { name: /Accommodation/ }).click()
  await expect(page.getByTestId('category-bill')).toBeVisible()
  await fits(page, 'group bills')
  await page.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await fits(page, 'in focus')
  await page.getByRole('radio', { name: 'You' }).click()
  await page.getByRole('button', { name: /Accommodation/ }).click()
  await expect(page.getByTestId('category-bill')).toBeVisible()
  await fits(page, 'my bills')
})

narrow('settle, got paid, fits', async (page) => {
  await open(page, '/groups/12/settle?from=1003', owing)
  await expect(page.getByRole('textbox', { name: 'Amount' })).toHaveValue(BIG)
  await fits(page, 'got paid')
})

narrow('group picker fits', async (page) => {
  await open(page, '/', home)
  await page.getByTestId('main-button').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await fits(page, 'group picker')
})

for (const [name, path, content] of [
  ['activity', '/activity', 'activity-row'],
  ['archived', '/archived', 'group-card'],
] as const)
  narrow(`${name} fits`, async (page) => {
    await open(page, path, home)
    await expect(page.getByTestId(content).first()).toBeVisible()
    await fits(page, name)
  })

narrow('invite fits', async (page) => {
  await open(page, '/join/12', {
    'GET /api/groups/12/invite': invitePreview({ name: WORD, owner_name: WORD, member_count: 10, members: PEOPLE }),
  })
  await expect(page.getByRole('heading', { name: 'You’re invited!' })).toBeVisible()
  await fits(page, 'invite')
})

narrow('payment detail fits', async (page) => {
  for (const to of [BART, ME]) {
    await open(page, '/payments/3', {
      'GET /api/me': me(),
      'GET /api/payments/3': payment({ id: 3, from_user: WOLF, to_user: to, amount: BIG, group_name: WORD }),
    })
    await expect(page.getByTestId('payment-amount')).toBeVisible()
    await fits(page, `paid ${to.display_name}`)
  }
})

narrow('payment recorded fits', async (page) => {
  await open(page, '/groups/12/settle?to=1002', {
    ...owing,
    'POST /api/groups/12/payments': { status: 201, body: payment({ from_user: ME, to_user: WOLF, amount: BIG, group_name: WORD }) },
  })
  await expect(page.getByRole('textbox', { name: 'Amount' })).toHaveValue(BIG)
  await page.getByTestId('main-button').click()
  await expect(page.getByRole('heading', { name: 'Payment recorded' })).toBeVisible()
  await fits(page, 'recorded')
})

narrow('member actions sheet fits', async (page) => {
  const owner = { ...members, members: [members.members[0], memberOut(WOLF, 'admin', { balance: BIG, actions: ['role', 'owner', 'remove'] })] }
  await open(page, '/groups/12/members', { ...inGroup, 'GET /api/groups/12/members': owner })
  await page.getByRole('button', { name: WORD }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await fits(page, 'member actions')
})

narrow('leave blocked sheet fits', async (page) => {
  const owing = { ...members, members: [memberOut(ME, 'member', { balance: `-${BIG}`, is_me: true })] }
  await open(page, '/groups/12/settings', { ...inGroup, 'GET /api/groups/12/members': owing })
  await page.getByRole('button', { name: 'Leave group' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await fits(page, 'leave blocked')
})

narrow('delete expense dialog fits', async (page) => {
  await open(page, '/expenses/7', DATA['expense detail'])
  await page.getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByRole('alertdialog')).toBeVisible()
  await fits(page, 'delete dialog')
})
