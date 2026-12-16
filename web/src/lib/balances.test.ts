import {
  amountHint, bannerText, mergeFeed, nudgedLabel, netBars, paymentTitle, recordedCopy,
  settleCandidates, settleFooter, signedMoney, simplifyHint, splitDebts,
  type Balances, type Payment,
} from './balances'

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

  it('scales net bars to the largest balance and labels me "You"', () => {
    expect(netBars(b(), ME)).toEqual([
      { id: 1001, label: 'You', amount: '30.00', share: 3000 / 4240 },
      { id: 1002, label: 'Mei', amount: '-42.40', share: 1 },
      { id: 1003, label: 'Jun', amount: '12.40', share: 1240 / 4240 },
    ])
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

  it('explains why the view is simplified', () => {
    expect(bannerText(b())).toBe('Fewest payments, same totals. On because this group simplifies debts.')
    expect(bannerText(b({ group_simplifies: false }))).toBe(
      'Fewest payments, same totals. On because you prefer simplified debts.',
    )
    expect(bannerText(b({ default_simplified: false }))).toBe('Fewest payments, same totals.')
    expect(bannerText(b({ simplified: false }))).toBe(
      'Every debt as recorded, before simplifying. Totals are the same.',
    )
  })

  it('pluralises the simplify hint', () => {
    expect(simplifyHint(4)).toBe('Simplifying would cut this to 4 payments.')
    expect(simplifyHint(1)).toBe('Simplifying would cut this to 1 payment.')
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
