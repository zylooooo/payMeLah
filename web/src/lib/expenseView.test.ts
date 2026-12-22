import type { Schemas } from './api'
import { categoryLabel } from './categories'
import {
  conversionLine,
  convertedAmount,
  deleteBody,
  heroSummary,
  metaLine,
  participantLine,
  permissionNote,
  rowSubtitle,
  sectionize,
  splitHeading,
} from './expenseView'

const ME = 1001
const ref = (id: number, display_name: string): Schemas['UserRef'] => ({ id, display_name, username: null })
const ASH = ref(ME, 'Ash Loo')
const MEI = ref(1002, 'Mei Ling')
const JUN = ref(1003, 'Jun Wei')
const NOW = new Date(2026, 8, 26, 10, 0) // Sat 26 Sep 2026

const item = (o: Partial<Schemas['ExpenseListItem']> = {}): Schemas['ExpenseListItem'] => ({
  id: 1, description: 'Grab to airport', amount: '32.40', currency: 'SGD', category: 'transport',
  split_type: 'equal', expense_date: '2026-09-26', created_at: '2026-09-26T06:40:00Z', payer: MEI, my_net: '-8.10', ...o,
})
const group = (o: Partial<Schemas['GroupDetail']> = {}): Schemas['GroupDetail'] => ({
  id: 12, name: 'Bali Trip', description: null, currency: 'SGD', role: 'owner', is_archived: false,
  member_count: 5, expense_count: 6, payment_count: 0, my_net: '126.40', owed_by_count: 3, owes_to_count: 0,
  simplify_debts: true, created_at: '2026-09-01T00:00:00Z', ...o,
})
const detail = (o: Partial<Schemas['ExpenseDetail']> = {}): Schemas['ExpenseDetail'] => ({
  id: 7, group_id: 12, group_name: 'Bali Trip', description: 'Villa (3 nights)', amount: '7200000.00', currency: 'IDR',
  category: 'accommodation', split_type: 'equal', expense_date: '2026-09-23', created_at: '2026-09-23T12:00:00Z',
  is_settled: false, payer: ASH, created_by: ASH, participants: [],
  conversion: { currency: 'SGD', amount: '612.00', rate: '11764.71' },
  can_edit: true, can_delete: true, may_be_settled: false, ...o,
})
const part = (user: Schemas['UserRef'], o: Partial<Schemas['ParticipantOut']> = {}): Schemas['ParticipantOut'] => ({
  user, share: '10.00', percentage: null, is_settled: false, ...o,
})

describe('rowSubtitle', () => {
  test('names the payer by first name, or You, or Someone', () => {
    expect(rowSubtitle(item(), ME, NOW)).toBe('Mei paid S$32.40 · Today')
    expect(rowSubtitle(item({ payer: ASH, expense_date: '2026-09-25' }), ME, NOW)).toBe('You paid S$32.40 · Yesterday')
    expect(rowSubtitle(item({ payer: null }), ME, NOW)).toBe('Someone paid S$32.40 · Today')
  })
})

describe('sectionize', () => {
  test('groups newest-first items into This week / Last week / month', () => {
    const dates = ['2026-09-26', '2026-09-21', '2026-09-20', '2026-09-14', '2026-09-13']
    const sections = sectionize(dates.map((d, i) => item({ id: i, expense_date: d })), NOW)
    expect(sections.map((s) => [s.title, s.items.length])).toEqual([
      ['This week', 2],
      ['Last week', 2],
      ['September 2026', 1],
    ])
  })
})

describe('heroSummary', () => {
  test('owed', () => {
    expect(heroSummary(group())).toEqual({ title: 'You’re owed', tone: 'owed', subtitle: '3 people owe you · SGD' })
    expect(heroSummary(group({ owed_by_count: 1 })).subtitle).toBe('1 person owes you · SGD')
  })
  test('owe', () => {
    expect(heroSummary(group({ my_net: '-8.10', owed_by_count: 0, owes_to_count: 1 })))
      .toEqual({ title: 'You owe', tone: 'owe', subtitle: 'You owe 1 person · SGD' })
  })
  test('square', () => {
    expect(heroSummary(group({ my_net: '0.00', owed_by_count: 0 })))
      .toEqual({ title: 'All square', tone: 'settled', subtitle: 'Nothing owed either way · SGD' })
  })
  test('empty group', () => {
    expect(heroSummary(group({ expense_count: 0, payment_count: 0, my_net: '0.00' })))
      .toEqual({ title: 'Nothing yet', tone: 'settled', subtitle: null })
  })
  test('payments but no expenses still show the balance', () => {
    expect(heroSummary(group({ expense_count: 0, payment_count: 1, my_net: '20.00', owed_by_count: 1 })))
      .toEqual({ title: 'You’re owed', tone: 'owed', subtitle: '1 person owes you · SGD' })
  })
})

describe('participantLine', () => {
  test('when I paid', () => {
    expect(participantLine(part(ASH), ME, ME)).toEqual({ name: 'You', label: 'your share', tone: 'settled' })
    expect(participantLine(part(MEI), ME, ME)).toEqual({ name: 'Mei Ling', label: 'owes you', tone: 'owed' })
    expect(participantLine(part(MEI, { is_settled: true }), ME, ME).label).toBe('settled up')
  })
  test('when someone else paid', () => {
    expect(participantLine(part(ASH), MEI.id, ME)).toEqual({ name: 'You', label: 'you borrowed', tone: 'owe' })
    expect(participantLine(part(MEI), MEI.id, ME)).toEqual({ name: 'Mei Ling', label: 'their share', tone: 'settled' })
    expect(participantLine(part(JUN), MEI.id, ME)).toEqual({ name: 'Jun Wei', label: 'borrowed', tone: 'settled' })
  })
  test('appends percentages', () => {
    expect(participantLine(part(JUN, { percentage: '25.00' }), MEI.id, ME).label).toBe('borrowed · 25%')
  })
})

describe('detail copy', () => {
  test('splitHeading', () => {
    expect(splitHeading('equal', 4)).toBe('Split equally · 4 people')
    expect(splitHeading('custom', 1)).toBe('Split by shares · 1 person')
  })
  test('permissionNote follows the service rule: creator, payer or a group admin', () => {
    expect(permissionNote(detail())).toBeNull()
    expect(permissionNote(detail({ can_edit: false })))
      .toBe('This can’t be edited any more: someone’s settled up or left the group. You can still delete it.')
    const ro = { can_edit: false, can_delete: false }
    expect(permissionNote(detail({ ...ro, payer: MEI, created_by: MEI }))).toBe('Only Mei (who added this) or a group admin can edit or delete it.')
    expect(permissionNote(detail({ ...ro, payer: JUN, created_by: MEI })))
      .toBe('Only Mei (who added this), Jun (who paid) or a group admin can edit or delete it.')
    expect(permissionNote(detail({ ...ro, payer: MEI, created_by: null }))).toBe('Only Mei (who paid) or a group admin can edit or delete it.')
    expect(permissionNote(detail({ ...ro, payer: null, created_by: null })))
      .toBe('Only the person who added or paid for this, or a group admin, can edit or delete it.')
  })
  test('metaLine', () => {
    expect(metaLine(detail(), ME, NOW)).toBe('Accommodation · added by you · 23 Sep')
    expect(metaLine(detail({ created_by: null, category: null }), ME, NOW)).toBe('Other · added by someone · 23 Sep')
  })
  test('conversionLine', () => {
    expect(conversionLine(detail())).toBe('≈ S$612.00 at 1 SGD = 11,764.71 IDR')
    expect(conversionLine(detail({ conversion: null }))).toBeNull()
    const sgdInIdrGroup = detail({ currency: 'SGD', conversion: { currency: 'IDR', amount: '117647.10', rate: '0.000085' } })
    expect(conversionLine(sgdInIdrGroup)).toBe('≈ Rp117,647 at 1 IDR = 0.000085 SGD') // IDR pinned to 0 dp (money.ts)
  })
  test('convertedAmount', () => {
    expect(convertedAmount(detail(), '1800000.00')).toBe('≈ S$153.00')
    expect(convertedAmount(detail(), '7200000.00')).toBe('≈ S$612.00')
    expect(convertedAmount(detail({ conversion: null }), '1800000.00')).toBeNull()
  })
  test('deleteBody', () => {
    expect(deleteBody(detail())).toBe('“Villa (3 nights)” will be removed and everyone’s balances recalculated. Can’t undo this one.')
    expect(deleteBody(detail({ description: null }))).toBe('This expense will be removed and everyone’s balances recalculated. Can’t undo this one.')
  })
  test('categoryLabel falls back to Other for bot-era rows', () => {
    expect(categoryLabel(null)).toBe('Other')
    expect(categoryLabel('food_and_drink')).toBe('Food & Drink')
  })
})
