import { formatMoney } from '../../lib/money'
import { resolveSplit, type SplitType } from './splitMath'
import { splitStatus } from './splitStatus'

const IDS = [1001, 1002, 1003, 1004]
const status = (type: SplitType, values: Record<number, string>, amount = '84.00', currency = 'SGD') =>
  splitStatus(type, amount, currency, resolveSplit(type, amount, IDS, values))
const ALL_ON = { 1001: 'on', 1002: 'on', 1003: 'on', 1004: 'on' }

test.each([
  ['equal, even (Figma 04)', 'equal', ALL_ON, '84.00',
    { tone: 'ok', text: '4 people · S$84.00 covered', aside: 'S$21.00 each', cta: 'Done' }],
  ['equal, remainder cents', 'equal', { 1001: 'on', 1002: 'on', 1003: 'on' }, '10.00',
    { tone: 'ok', text: '3 people · S$10.00 covered', aside: '≈ S$3.33 each', cta: 'Done' }],
  ['exact, short (Figma 05)', 'exact', { 1001: '30', 1002: '20', 1003: '21.60' }, '84.00',
    { tone: 'warn', text: 'S$71.60 of S$84.00 assigned', aside: 'S$12.40 left', cta: 'Assign S$12.40 more' }],
  ['exact, over', 'exact', { 1001: '90' }, '84.00',
    { tone: 'warn', text: 'S$90.00 of S$84.00 assigned', aside: 'S$6.00 over', cta: 'Remove S$6.00' }],
  ['exact, complete', 'exact', { 1001: '30', 1002: '20', 1003: '21.60', 1004: '12.40' }, '84.00',
    { tone: 'ok', text: '4 people · S$84.00 covered', aside: '✓', cta: 'Done' }],
  ['percent, complete (Figma 06)', 'percentage', { 1001: '40', 1002: '30', 1003: '30' }, '84.00',
    { tone: 'ok', text: '100% · S$84.00 covered', aside: '✓', cta: 'Done' }],
  ['percent, short', 'percentage', { 1001: '40', 1002: '50' }, '84.00',
    { tone: 'warn', text: '90% of 100% assigned', aside: '10% left', cta: 'Assign 10% more' }],
  ['percent, over', 'percentage', { 1001: '60', 1002: '50.5' }, '84.00',
    { tone: 'warn', text: '110.5% of 100% assigned', aside: '10.5% over', cta: 'Remove 10.5%' }],
  ['shares (Figma 07)', 'custom', { 1001: '2', 1002: '1', 1003: '1', 1004: '1' }, '84.00',
    { tone: 'ok', text: '5 shares · S$16.80 per share', aside: '✓', cta: 'Done' }],
  ['nobody in', 'custom', { 1001: '0' }, '84.00',
    { tone: 'warn', text: 'Nobody’s in this one yet', aside: '', cta: 'Pick at least one person' }],
  ['unreadable value', 'percentage', { 1001: '101' }, '84.00',
    { tone: 'warn', text: 'One of these doesn’t look right', aside: '', cta: 'Fix the highlighted amount' }],
] as const)('%s', (_, type, values, amount, expected) => {
  expect(status(type, values, amount)).toEqual(expected)
})

test('money follows the expense currency', () => {
  expect(status('exact', { 1001: '30' }, '84.00', 'IDR').aside).toBe(`${formatMoney('54.00', 'IDR')} left`)
})
