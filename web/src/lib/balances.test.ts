import {
  amountHint, countLabel, donutSlices, mergeFeed, netLines, netTitle, nudgedLabel, paybackSplit,
  paymentTitle, recordedCopy, settleCandidates, settleFooter, signedMoney, sliceBills, splitDebts, viewCopy,
  debtKey, orderDebts, type Balances, type Payment,
} from './balances'
import type { Category } from './categories'

const ref = (id: number, display_name: string) => ({ id, display_name, username: null })
const ASH = ref(1001, 'Ash Loo'), MEI = ref(1002, 'Mei Ling'), JUN = ref(1003, 'Jun Wei'), WEN = ref(1005, 'Wen')
const ME = 1001

const b = (o: Partial<Balances> = {}): Balances => ({
  group_id: 12, group_name: 'Bali Trip', currency: 'SGD', simplified: true, default_simplified: true,
  group_simplifies: true, simplified_count: 2, conversion_warnings: [], categories: [],
  my: { total_paid: '0.00', total_share: '0.00', net_balance: '30.00', payments_sent: '0.00', payments_received: '0.00' },
  members: [
    { user: ASH, balance: '30.00' }, { user: MEI, balance: '-42.40' }, { user: JUN, balance: '12.40' },
  ],
  debts: [
    { from_user: MEI, to_user: ASH, amount: '30.00', nudge_retry_after_seconds: null },
    { from_user: MEI, to_user: JUN, amount: '12.40', nudge_retry_after_seconds: null },
  ],
  ...o,
})

const pay = (o: Partial<Payment> = {}): Payment => ({
  kind: 'payment', id: 55, group_id: 14, group_name: 'Flat 12-34', from_user: ASH, to_user: WEN,
  amount: '18.20', currency: 'SGD', payment_date: '2026-09-26', created_at: '2026-09-26T07:04:00Z',
  can_delete: true, ...o,
})

describe('balances screen (11/12)', () => {
  it('splits debts by my side and totals what I get back', () => {
    const s = splitDebts(b(), ME)
    expect(s.toMe.map((d) => d.from_user.id)).toEqual([1002])
    expect(s.fromMe).toEqual([])
    expect(s.others.map((d) => d.to_user.id)).toEqual([1003])
    expect(s.toMeTotal).toBe('30.00')
  })

  it('signs net amounts with a real minus', () => {
    expect(signedMoney('126.40', 'SGD')).toBe('+S$126.40')
    expect(signedMoney('-30.00', 'SGD')).toBe('−S$30.00')
    expect(signedMoney('0.00', 'SGD')).toBe('S$0.00')
  })

  it('rounds the nudge cooldown up to hours', () => {
    expect(nudgedLabel(64800)).toBe('Nudged · 18h')
    expect(nudgedLabel(60)).toBe('Nudged · 1h')
  })

  it('describes both views, saying why simplified is on', () => {
    expect(viewCopy(b())).toEqual({
      simplified: 'Fewest payments, same totals. On because this group simplifies debts.',
      all: 'Every debt as recorded. You can open the bills behind each one.',
    })
    expect(viewCopy(b({ group_simplifies: false })).simplified).toBe(
      'Fewest payments, same totals. On because you prefer simplified debts.',
    )
    expect(viewCopy(b({ default_simplified: false })).simplified).toBe('Fewest payments, same totals.')
  })

  it('says how far simplifying would cut the debts, only while all are shown and it would', () => {
    const debts = Array(5).fill(b().debts[0])
    const all = (simplified_count: number) => viewCopy(b({ simplified: false, debts, simplified_count }))
    expect(all(4).simplified).toBe('Fewest payments, same totals. Simplifying would cut this to 4 payments.')
    expect(all(1).simplified).toBe('Fewest payments, same totals. Simplifying would cut this to 1 payment.')
    expect(all(5).simplified).toBe('Fewest payments, same totals.')
    expect(all(4).all).toBe('Every debt as recorded. You can open the bills behind each one.')
  })

  it('says simplifying would clear debts that cancel out', () => {
    expect(viewCopy(b({ simplified: false, simplified_count: 0 })).simplified).toBe(
      'Fewest payments, same totals. Simplifying would clear them all.',
    )
  })
})

describe('orderDebts', () => {
  const d = (from: number, to: number, amount: string, wait: number | null = null) =>
    ({ from_user: ref(from, 'x'), to_user: ref(to, 'y'), amount, nudge_retry_after_seconds: wait })
  const keys = (debts: Balances['debts'], held?: string[]) => orderDebts(debts, held).map(debtKey)

  it('names a debt by who owes whom', () => {
    expect(debtKey(d(2, 1, '1.00'))).toBe('2-1')
  })

  it('puts the largest first, comparing money rather than text', () => {
    expect(keys([d(2, 1, '9.00'), d(3, 1, '10.00'), d(4, 1, '9.50')])).toEqual(['3-1', '4-1', '2-1'])
  })

  it('puts people on nudge cooldown after everyone else, largest first among themselves', () => {
    expect(keys([d(2, 1, '50.00', 60), d(3, 1, '1.00'), d(4, 1, '80.00', 60), d(5, 1, '2.00')]))
      .toEqual(['5-1', '3-1', '4-1', '2-1'])
  })

  it('orders equal amounts by key, whatever order the server sent', () => {
    const same = [d(3, 1, '5.00'), d(2, 4, '5.00'), d(2, 1, '5.00')]
    expect(keys(same)).toEqual(['2-1', '2-4', '3-1'])
    expect(keys([...same].reverse())).toEqual(['2-1', '2-4', '3-1'])
  })

  it('keeps a held order when amounts change or someone gains a cooldown', () => {
    expect(keys([d(2, 1, '1.00', 60), d(3, 1, '99.00')], ['2-1', '3-1'])).toEqual(['2-1', '3-1'])
  })

  it('drops a paid-off debt and puts new ones last, ordered among themselves', () => {
    expect(keys([d(5, 1, '7.00'), d(4, 1, '90.00', 60), d(6, 1, '8.00'), d(3, 1, '1.00')], ['2-1', '3-1']))
      .toEqual(['3-1', '6-1', '5-1', '4-1'])
  })

  it('does not change the input', () => {
    const debts = [d(2, 1, '1.00'), d(3, 1, '2.00')]
    orderDebts(debts)
    expect(debts.map(debtKey)).toEqual(['2-1', '3-1'])
  })
})

describe('net working (16)', () => {
  const my = (o: Partial<Balances['my']> = {}): Balances['my'] => ({
    total_paid: '60.00', total_share: '30.00', payments_sent: '0.00', payments_received: '0.00', net_balance: '30.00', ...o,
  })

  it('adds a rounding line when lines don’t reach net', () => {
    expect(netLines(my({ net_balance: '29.99' }), 'SGD').at(-1)).toEqual({ key: 'rounding', label: 'Rounding', amount: '-0.01' })
    expect(netLines(my(), 'SGD').map((l) => l.key)).toEqual(['paid', 'share'])
  })

  it('drops zero lines and signs share/received negative', () => {
    expect(netLines(my({ payments_sent: '5.00', payments_received: '2.50', net_balance: '32.50' }), 'SGD')).toEqual([
      { key: 'paid', label: 'You paid', amount: '60.00' },
      { key: 'share', label: 'Your share of bills', amount: '-30.00' },
      { key: 'sent', label: 'Payments you made', amount: '5.00' },
      { key: 'received', label: 'Payments you received', amount: '-2.50' },
    ])
    expect(netLines(my({ total_paid: '0.00', total_share: '0.00', net_balance: '0.00' }), 'SGD')).toEqual([])
  })

  it('snaps lines to whole units so ¥ lines add up', () => {
    expect(netLines(my({ total_paid: '1504.56', total_share: '752.28', net_balance: '752.00' }), 'JPY')).toEqual([
      { key: 'paid', label: 'You paid', amount: '1505.00' },
      { key: 'share', label: 'Your share of bills', amount: '-752.00' },
      { key: 'rounding', label: 'Rounding', amount: '-1.00' },
    ])
  })

  it('titles the net', () => {
    expect(netTitle('5.00')).toBe('You get back')
    expect(netTitle('-5.00')).toBe('You owe')
    expect(netTitle('0.00')).toBe('All square')
  })

  it('splits what I paid into my share and what comes back', () => {
    expect(paybackSplit(my())).toEqual({ sharePct: 50, backPct: 50 })
    expect(paybackSplit(my({ total_paid: '90.00', total_share: '30.00', net_balance: '60.00' }))).toEqual({ sharePct: 33, backPct: 67 })
  })

  it('paybackSplit is null when I owe or paid nothing', () => {
    expect(paybackSplit(my({ net_balance: '-5.00' }))).toBeNull()
    expect(paybackSplit(my({ total_paid: '0.00', net_balance: '5.00' }))).toBeNull()
  })
})

describe('category donut (16)', () => {
  const cat = (category: Category, total: string, my_share = '0.00'): Balances['categories'][number] => ({ category, total, my_share })

  it('merges the tail into Other and pcts sum to 100', () => {
    const r = donutSlices([
      cat('food_and_drink', '40.00'), cat('transport', '30.00'), cat('accommodation', '20.00'),
      cat('entertainment', '5.00'), cat('shopping', '3.00'), cat('groceries', '2.00'),
    ], 'group')
    expect(r.total).toBe('100.00')
    expect(r.slices).toEqual([
      { category: 'food_and_drink', amount: '40.00', pct: 40 },
      { category: 'transport', amount: '30.00', pct: 30 },
      { category: 'accommodation', amount: '20.00', pct: 20 },
      { category: 'entertainment', amount: '5.00', pct: 5 },
      { category: 'other', amount: '5.00', pct: 5 },
    ])
  })

  it('never lets Other take a top place; it absorbs the tail and uncategorised spend, last', () => {
    const r = donutSlices([
      cat('other', '50.00'), cat('food_and_drink', '20.00'), cat('transport', '10.00'),
      cat('shopping', '8.00'), cat('groceries', '7.00'), cat('entertainment', '5.00'),
    ], 'group')
    expect(r.slices).toEqual([
      { category: 'food_and_drink', amount: '20.00', pct: 20 },
      { category: 'transport', amount: '10.00', pct: 10 },
      { category: 'shopping', amount: '8.00', pct: 8 },
      { category: 'groceries', amount: '7.00', pct: 7 },
      { category: 'other', amount: '55.00', pct: 55 },
    ])
  })

  it('uses largest remainder so pcts sum to exactly 100', () => {
    const r = donutSlices([cat('food_and_drink', '1.00'), cat('transport', '1.00'), cat('shopping', '1.00')], 'group')
    expect(r.slices.map((s) => s.pct)).toEqual([34, 33, 33])
  })

  it('only uncategorised spend is one Other slice at 100%', () => {
    expect(donutSlices([cat('other', '12.00', '6.00')], 'group')).toEqual({
      total: '12.00', slices: [{ category: 'other', amount: '12.00', pct: 100 }],
    })
  })

  it('me mode with no shares has total 0.00 and no slices', () => {
    expect(donutSlices([cat('food_and_drink', '40.00')], 'me')).toEqual({ total: '0.00', slices: [] })
    expect(donutSlices([], 'group')).toEqual({ total: '0.00', slices: [] })
  })

  it('me mode uses my_share', () => {
    expect(donutSlices([cat('food_and_drink', '40.00', '10.00'), cat('transport', '30.00', '0.00')], 'me')).toEqual({
      total: '10.00', slices: [{ category: 'food_and_drink', amount: '10.00', pct: 100 }],
    })
  })
})

describe('sliceBills', () => {
  const bill = (id: number, category: Category, amount: string, my_share = '0.00') =>
    ({ id, category, amount, my_share, description: `Bill ${id}`, date: '2026-12-01', payer: null, original: null })
  const cat = (category: Category, total: string, my_share: string) => ({ category, total, my_share })
  const data = {
    currency: 'SGD',
    categories: [
      cat('food_and_drink', '50.00', '10.00'), cat('transport', '20.00', '5.00'),
      cat('shopping', '4.00', '0.00'), cat('health', '9.00', '3.00'), cat('other', '1.00', '0.00'),
    ],
    items: [
      bill(1, 'food_and_drink', '20.00'), bill(2, 'food_and_drink', '30.00', '10.00'), bill(3, 'transport', '20.00', '5.00'),
      bill(4, 'shopping', '4.00'), bill(5, 'health', '9.00', '3.00'), bill(6, 'other', '1.00'),
    ],
  }
  const named: Category[] = ['food_and_drink', 'transport', 'other']
  const ids = (r: ReturnType<typeof sliceBills>) => r.groups.map((g) => [g.category, g.items.map((i) => i.id)])

  it('lists one category, biggest first', () => {
    const r = sliceBills(data, named, 'food_and_drink', 'group')
    expect(ids(r)).toEqual([['food_and_drink', [2, 1]]])
    expect(r.count).toBe(2)
    expect(r.rounding).toBe('0.00')
  })

  it('You keeps only bills I have a share in, by my share', () => {
    expect(ids(sliceBills(data, named, 'food_and_drink', 'me'))).toEqual([['food_and_drink', [2]]])
  })

  it('Other is every category without its own slice, grouped, biggest group first', () => {
    const r = sliceBills(data, named, 'other', 'group')
    expect(ids(r)).toEqual([['health', [5]], ['shopping', [4]], ['other', [6]]])
    expect(r.count).toBe(3)
  })

  it('reports what rounding each bill leaves over', () => {
    const cents = { ...data, categories: [cat('transport', '20.01', '5.00')] }
    expect(sliceBills(cents, named, 'transport', 'group').rounding).toBe('0.01')
    expect(sliceBills(cents, named, 'transport', 'me').rounding).toBe('0.00')
  })
})

describe('payments', () => {
  it('titles a payment from my point of view', () => {
    expect(paymentTitle(pay(), ME)).toBe('You paid Wen')
    expect(paymentTitle(pay({ from_user: WEN, to_user: ASH }), ME)).toBe('Wen paid you')
    expect(paymentTitle(pay({ from_user: MEI, to_user: WEN }), ME)).toBe('Mei Ling paid Wen')
  })
})

describe('settle up (13)', () => {
  const flat = b({
    group_name: 'Flat 12-34',
    members: [{ user: ASH, balance: '-18.20' }, { user: MEI, balance: '0.00' }, { user: WEN, balance: '18.20' }],
    debts: [{ from_user: ASH, to_user: WEN, amount: '18.20', nudge_retry_after_seconds: null }],
  })

  it('lists people I owe first when I paid', () => {
    const c = settleCandidates(flat, ME, 'paid')
    expect(c.map((x) => [x.user.id, x.youOwe, x.owesYou])).toEqual([[1005, '18.20', null], [1002, null, null]])
  })

  it('lists people who owe me first when I received', () => {
    const c = settleCandidates(b(), ME, 'received')
    expect(c[0]).toMatchObject({ user: { id: 1002 }, owesYou: '30.00' })
  })

  it('hints about the amount', () => {
    const [wen, mei] = settleCandidates(flat, ME, 'paid')
    expect(amountHint(wen, 'paid', '18.20')).toBe('Full amount owed. Paying part? Just change it.')
    expect(amountHint(wen, 'paid', '10')).toBeNull()
    expect(amountHint(wen, 'paid', '1.234')).toBe('Use a number like 18.20.')
    expect(amountHint(mei, 'paid', '5')).toBe('You’re square with Mei Ling. Recording this means Mei Ling owes you.')
    expect(amountHint(mei, 'received', '5')).toBe('You’re square with Mei Ling. Recording this means you owe Mei Ling.')
  })

  it.each([
    ['1000000001', 'IDR', 'Max Rp1,000,000,000 a bill'],
    ['10,000,000,000.5', 'IDR', 'Max Rp1,000,000,000 a bill'],
    ['2000000000', 'SGD', 'Max S$1,000,000,000.00 a bill'],
    ['18.5', 'IDR', 'IDR has no decimals. Use a whole number like 1820.'],
    ['1000000000.001', 'IDR', 'IDR has no decimals. Use a whole number like 1820.'],
    ['abc', 'IDR', 'Use a whole number like 1820.'],
    ['0', 'IDR', 'Use a whole number like 1820.'],
    ['abc', 'SGD', 'Use a number like 18.20.'],
    ['1.234', 'SGD', 'Use a number like 18.20.'],
    ['1 000 000 001', 'IDR', 'Max Rp1,000,000,000 a bill'],
    ['2 000 000 000', 'SGD', 'Max S$1,000,000,000.00 a bill'],
    ['18 20', 'SGD', 'Use a number like 18.20.'],
  ])('amountHint names the real reason: %s %s', (raw, currency, hint) => {
    expect(amountHint(null, 'paid', raw, currency)).toBe(hint)
  })

  it('reminds that PayMeLah only keeps score', () => {
    expect(settleFooter('Wen', 'paid')).toBe('PayMeLah only keeps score. Pay Wen via PayNow, cash, whatever works.')
    expect(settleFooter('Wen', 'received')).toBe('PayMeLah only keeps score. Record it once the money’s with you.')
  })
})

describe('payment recorded (14)', () => {
  const settled = b({ group_name: 'Flat 12-34', debts: [], my: { total_paid: '0', total_share: '0', net_balance: '0.00', payments_sent: '0', payments_received: '0' } })

  it('celebrates when I am all square', () => {
    expect(recordedCopy(pay(), settled, ME)).toEqual({
      title: 'Paid up, shiok!',
      lines: ['You paid Wen S$18.20.', 'Flat 12-34 is all square for you now.'],
      chip: 'All settled in Flat 12-34',
      footnote: 'We’ve told Wen in the group chat.',
    })
  })

  it('says what is left after a part payment', () => {
    const partial = b({
      group_name: 'Flat 12-34',
      debts: [{ from_user: ASH, to_user: WEN, amount: '8.20', nudge_retry_after_seconds: null }],
      my: { total_paid: '0', total_share: '0', net_balance: '-8.20', payments_sent: '0', payments_received: '0' },
    })
    expect(recordedCopy(pay({ amount: '10.00' }), partial, ME)).toEqual({
      title: 'Payment recorded',
      lines: ['You paid Wen S$10.00.', 'You still owe Wen S$8.20.'],
      chip: null,
      footnote: 'We’ve told Wen in the group chat.',
    })
  })

  it('handles "someone paid me"', () => {
    expect(recordedCopy(pay({ from_user: WEN, to_user: ASH }), settled, ME).lines[0]).toBe('Wen paid you S$18.20.')
  })
})

describe('group feed merge (02)', () => {
  const exp = (id: number, expense_date: string) =>
    ({ id, expense_date, created_at: `${expense_date}T10:00:00Z` }) as Parameters<typeof mergeFeed>[0][number]

  it('interleaves payments by date and hides ones older than the loaded page', () => {
    const entries = mergeFeed(
      [exp(1, '2026-09-26'), exp(2, '2026-09-20')],
      [pay({ id: 7, created_at: '2026-09-25T07:00:00Z' }), pay({ id: 8, created_at: '2026-09-01T07:00:00Z' })],
      true,
    )
    expect(entries.map((e) => e.key)).toEqual(['e1', 'p7', 'e2'])
  })

  it('shows every payment once all expenses are loaded', () => {
    const entries = mergeFeed([exp(1, '2026-09-26')], [pay({ id: 8, created_at: '2026-09-01T07:00:00Z' })], false)
    expect(entries.map((e) => e.key)).toEqual(['e1', 'p8'])
  })

  it('files a payment under its local day, not the server’s UTC payment_date', () => {
    vi.stubEnv('TZ', 'Asia/Singapore')
    try {
      // 1:30 am on 26 Sep in Singapore is still 25 Sep in UTC.
      const [entry] = mergeFeed([], [pay({ payment_date: '2026-09-25', created_at: '2026-09-25T17:30:00Z' })], false)
      expect(entry.expense_date).toBe('2026-09-26')
    } finally {
      vi.unstubAllEnvs()
    }
  })
})

describe('countLabel', () => {
  const items = (bills: number, pays: number) =>
    [...Array(bills).fill({ kind: 'expense' }), ...Array(pays).fill({ kind: 'payment' })] as Parameters<typeof countLabel>[0]
  it('names bills and payments, leaving out a zero part', () => {
    expect(countLabel(items(0, 0))).toBe('')
    expect(countLabel(items(1, 0))).toBe('1 bill')
    expect(countLabel(items(0, 2))).toBe('2 payments')
    expect(countLabel(items(6, 1))).toBe('6 bills · 1 payment')
  })
})
