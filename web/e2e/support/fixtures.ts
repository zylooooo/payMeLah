import type { components } from '../../src/lib/api-schema'

type Schemas = components['schemas']

export const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()

export const me = (o: Partial<Schemas['MeOut']> = {}): Schemas['MeOut'] => ({
  id: 1001, first_name: 'Ash', last_name: null, username: 'ash', display_name: 'Ash',
  preferred_currency: 'SGD', simplify_debts: true, ...o,
})

export const groupSummary = (o: Partial<Schemas['GroupSummary']> = {}): Schemas['GroupSummary'] => ({
  id: 12, name: 'Bali Trip', currency: 'SGD', member_count: 5, last_activity_at: hoursAgo(2),
  is_archived: false, my_net: '126.40',
  my_role: 'owner', owner_name: 'Ash', archived_at: null, ...o,
})

export const groupList = (groups: Schemas['GroupSummary'][] = [], archived_count = 0): Schemas['GroupList'] => ({
  groups, archived_count,
})

export const activityItem = (o: Partial<Schemas['ActivityItem']> = {}): Schemas['ActivityItem'] => ({
  kind: 'expense', id: 1, group_id: 12, group_name: 'Bali Trip', description: 'Grab to airport',
  category: 'transport', amount: '40.50', currency: 'SGD',
  payer: { id: 1002, display_name: 'Mei', username: 'mei' }, my_net: '-8.10', created_at: hoursAgo(2), ...o,
})

/** The standard Home mocks (Figma 01). */
export const homeApi = () => ({
  'GET /api/me': me(),
  'GET /api/groups': groupList(
    [
      groupSummary(),
      groupSummary({ id: 14, name: 'Flat 12-34', member_count: 3, last_activity_at: hoursAgo(30), my_net: '-18.20' }),
      groupSummary({ id: 15, name: 'Friday Makan', member_count: 6, last_activity_at: hoursAgo(24 * 9), my_net: '0.00' }),
    ],
    2,
  ),
  'GET /api/activity': [
    activityItem(),
    activityItem({
      id: 2, description: 'Chicken rice & kopi', category: 'food_and_drink', amount: '84.00',
      payer: { id: 1001, display_name: 'Ash', username: 'ash' }, my_net: '63.00', created_at: hoursAgo(5),
    }),
  ],
})

// ---------- Plan 2: group home + expense detail ----------
type S = Schemas

export const userRef = (id: number, display_name: string, username: string | null = null): S['UserRef'] => ({
  id,
  display_name,
  username,
})
export const ASH = userRef(1001, 'Ash Loo', 'ash') // the signed-in user in mocked specs (me().id === 1001)
export const MEI = userRef(1002, 'Mei Ling', 'mei')
export const JUN = userRef(1003, 'Jun Wei')
export const KAI = userRef(1004, 'Kai')

/** Computed `color` values of the owed/owe tokens (brief: #16875A/#62D6A2, #C8385A/#FF8BA0). */
export const TONE_RGB = {
  owed: { light: 'rgb(18, 119, 79)', dark: 'rgb(98, 214, 162)' },
  owe: { light: 'rgb(200, 56, 90)', dark: 'rgb(255, 139, 160)' },
} as const

export const apiError = (status: number, code: string, message = 'Not found') => ({
  status,
  body: { error: { code, message, details: null } },
})

export const groupDetail = (o: Partial<S['GroupDetail']> = {}): S['GroupDetail'] => ({
  id: 12,
  name: 'Bali Trip',
  description: null,
  currency: 'SGD',
  role: 'owner',
  is_archived: false,
  member_count: 5,
  expense_count: 6,
  payment_count: 0,
  my_net: '126.40',
  owed_by_count: 3,
  owes_to_count: 0,
  simplify_debts: true,
  created_at: '2026-09-01T00:00:00Z',
  ...o,
})

export const expenseItem = (o: Partial<S['ExpenseListItem']> = {}): S['ExpenseListItem'] => ({
  id: 1,
  description: 'Grab to airport',
  amount: '32.40',
  currency: 'SGD',
  category: 'transport',
  split_type: 'equal',
  expense_date: '2026-09-26',
  created_at: '2026-09-26T06:40:00Z',
  payer: MEI,
  my_net: '-8.10',
  ...o,
})

export const expensePage = (items: S['ExpenseListItem'][], total = items.length): S['ExpensePage'] => ({
  items,
  total,
})

export const participant = (
  user: S['UserRef'],
  share: string,
  o: Partial<S['ParticipantOut']> = {},
): S['ParticipantOut'] => ({ user, share, percentage: null, is_settled: false, ...o })

/** Figma 08: Villa (3 nights), Rp 7,200,000 paid by me, split equally four ways. */
export const expenseDetail = (o: Partial<S['ExpenseDetail']> = {}): S['ExpenseDetail'] => ({
  id: 7,
  group_id: 12,
  group_name: 'Bali Trip',
  description: 'Villa (3 nights)',
  amount: '7200000.00',
  currency: 'IDR',
  category: 'accommodation',
  split_type: 'equal',
  expense_date: '2026-09-23',
  created_at: '2026-09-23T12:00:00Z',
  is_settled: false,
  payer: ASH,
  created_by: ASH,
  participants: [
    participant(ASH, '1800000.00'),
    participant(MEI, '1800000.00'),
    participant(JUN, '1800000.00'),
    participant(KAI, '1800000.00'),
  ],
  conversion: { currency: 'SGD', amount: '612.00', rate: '11764.71' },
  can_edit: true,
  can_delete: true,
  may_be_settled: false,
  ...o,
})

// ---------- Plan 3: add / edit expense ----------
export const memberOut = (
  u: S['UserRef'],
  role: S['MemberOut']['role'] = 'member',
  o: Partial<S['MemberOut']> = {},
): S['MemberOut'] => ({ ...u, role, balance: '0.00', is_me: u.id === 1001, actions: [], ...o }) // 1001 = me() in mocked specs
export const BALI_MEMBERS: S['MembersOut'] = {
  currency: 'SGD',
  invite_link: 'https://t.me/payMeLahzDevBot/app?startapp=j12',
  members: [memberOut(ASH, 'owner'), memberOut(MEI), memberOut(JUN), memberOut(KAI)],
}
export const currenciesOut = (o: Partial<S['CurrenciesOut']> = {}): S['CurrenciesOut'] => ({
  default: 'SGD',
  recent: [{ code: 'IDR', rate: '11765.12' }, { code: 'JPY', rate: '109.53' }, { code: 'MYR', rate: '3.29' }],
  all: ['AED', 'AUD', 'IDR', 'JPY', 'MYR', 'SGD', 'USD'],
  ...o,
})
/** Everything /groups/12/expenses/new loads, plus Group home (where a save lands). */
export const addExpenseApi = (o: Record<string, unknown> = {}) => ({
  'GET /api/me': me(),
  'GET /api/groups/12': groupDetail(),
  'GET /api/groups/12/members': BALI_MEMBERS,
  'GET /api/currencies': currenciesOut(),
  'GET /api/groups/12/expenses*': expensePage([]),
  'GET /api/groups/12/payments*': paymentPage([]),
  ...o,
})

// ---------- Plan 4: balances + payments ----------
export const WEN = userRef(1005, 'Wen')
export const SAM = userRef(1006, 'Sam')
export const PRIYA = userRef(1007, 'Priya')

export const memberBalance = (user: S['UserRef'], balance: string): S['MemberBalance'] => ({ user, balance })
export const debt = (
  from_user: S['UserRef'], to_user: S['UserRef'], amount: string, nudge_retry_after_seconds: number | null = null,
): S['DebtOut'] => ({ from_user, to_user, amount, nudge_retry_after_seconds })

export const balances = (o: Partial<S['BalancesOut']> = {}): S['BalancesOut'] => ({
  group_id: 12, group_name: 'Bali Trip', currency: 'SGD', simplified: true, default_simplified: true,
  group_simplifies: true, simplified_count: 0, members: [], debts: [], conversion_warnings: [], categories: [],
  my: { total_paid: '0.00', total_share: '0.00', net_balance: '0.00', payments_sent: '0.00', payments_received: '0.00' }, ...o,
})

export const categoryBill = (o: Partial<S['CategoryBill']> = {}): S['CategoryBill'] => ({
  id: 1, description: 'Hotpot dinner', category: 'food_and_drink', date: '2026-12-13', payer: MEI,
  amount: '96.00', my_share: '24.00', original: null, ...o,
})

export const payment = (o: Partial<S['PaymentOut']> = {}): S['PaymentOut'] => ({
  kind: 'payment', id: 55, group_id: 12, group_name: 'Flat 12-34', from_user: ASH, to_user: WEN,
  amount: '18.20', currency: 'SGD', payment_date: new Date().toISOString().slice(0, 10),
  created_at: hoursAgo(2), can_delete: true, ...o,
})

export const paymentPage = (items: S['PaymentOut'][], total = items.length): S['PaymentPage'] => ({ items, total })

// ---------- Plan 5: join via invite ----------
export const invitePreview = (o: Partial<S['InvitePreviewOut']> = {}): S['InvitePreviewOut'] => ({
  id: 12, name: 'Bali Trip', currency: 'SGD', member_count: 5, owner_name: 'Ash Loo', already_member: false,
  members: [
    { id: 1001, display_name: 'Ash Loo', username: 'ashloo' },
    { id: 1002, display_name: 'Mei Ling', username: 'meiling' },
    { id: 1003, display_name: 'Jun Wei', username: 'junwei' },
    { id: 1004, display_name: 'Kai', username: 'kai.tan' },
    { id: 1005, display_name: 'Priya', username: 'priya' },
  ],
  ...o,
})
