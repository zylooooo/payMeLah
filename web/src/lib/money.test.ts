import { formatMoney, moneyTone } from './money'

test.each([
  ['126.40', 'SGD', 'S$126.40'],
  ['126.4', 'SGD', 'S$126.40'],
  ['-18.20', 'SGD', 'S$18.20'], // absolute: the label/colour carries the sign
  ['1000', 'USD', '$1,000.00'],
  ['12.5', 'MYR', 'RM12.50'],
  ['0.00', 'SGD', 'S$0.00'],
  ['-0.00', 'SGD', 'S$0.00'],
])('formatMoney(%s, %s) = %s', (amount, currency, expected) => {
  expect(formatMoney(amount, currency)).toBe(expected)
})

test.each([
  ['126.40', 'owed'],
  ['-0.01', 'owe'],
  ['0.00', 'settled'],
  ['-0.00', 'settled'],
] as const)('moneyTone(%s) = %s', (amount, tone) => {
  expect(moneyTone(amount)).toBe(tone)
})
