import { amountSize, centsOf, currencySymbol, formatMoney, formatRate, fromCents, moneyTone, overLimitText, parseAmountInput, sumMoney } from './money'

test('overLimitText names the limit in the currency', () => {
  expect(overLimitText('SGD')).toBe('Max S$1,000,000,000.00 a bill')
  expect(overLimitText('IDR')).toBe('Max Rp1,000,000,000 a bill')
})

test.each([
  ['', 'text-[44px]'], ['12.50', 'text-[44px]'], ['1234.50', 'text-[44px] max-[359px]:text-[32px]'],
  ['12345.50', 'text-[32px]'], ['123456.50', 'text-[32px] max-[359px]:text-[24px]'],
  ['1000000000', 'text-[24px]'], ['1000000000.00', 'text-[24px]'],
])('amountSize(%j) = %s', (raw, size) => expect(amountSize(raw)).toBe(size))

test('currencySymbol matches formatMoney’s prefix', () => {
  expect(currencySymbol('SGD')).toBe('S$')
  expect(currencySymbol('MYR')).toBe('RM')
})

test.each([
  ['11765.12', '11,765'], ['109.53', '109.5'], ['3.2891', '3.29'], ['1', '1'], ['0.0000754', '0.0000754'],
])('formatRate(%s) = %s', (rate, shown) => {
  expect(formatRate(rate)).toBe(shown)
})

test.each([
  ['126.40', 'SGD', 'S$126.40'],
  ['126.4', 'SGD', 'S$126.40'],
  ['-18.20', 'SGD', 'S$18.20'], // absolute: the label/colour carries the sign
  ['1000', 'USD', '$1,000.00'],
  ['12.5', 'MYR', 'RM12.50'],
  ['0.00', 'SGD', 'S$0.00'],
  ['-0.00', 'SGD', 'S$0.00'],
  ['117647.10', 'IDR', 'Rp117,647'], // pinned to 0 dp: ICU builds disagree on IDR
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

describe('amount input', () => {
  it.each([
    ['18.2', '18.20'],
    [' 5 ', '5.00'],
    ['1,234.5', '1234.50'],
    ['1000000000', '1000000000.00'],
  ])('accepts %s as %s', (raw, want) => expect(parseAmountInput(raw)).toBe(want))

  it.each(['', '0', '0.00', '-1', '1.234', 'abc', '1e3', '1000000000.01', '2000000000', '.5.', '18,50', '1,5'])(
    'rejects %j',
    (raw) => expect(parseAmountInput(raw)).toBeNull(),
  )

  test('takes amounts up to the limit, with or without commas', () => {
    expect(parseAmountInput('1500000', 'IDR')).toBe('1500000.00')
    expect(parseAmountInput('1,000,000,000')).toBe('1000000000.00')
    expect(parseAmountInput('1000000000.01')).toBeNull()
  })

  it('sums money exactly in cents', () => {
    expect(sumMoney(['30.00', '42.40', '42.00', '12.00'])).toBe('126.40')
    expect(sumMoney([])).toBe('0.00')
    expect(fromCents(centsOf('0.1') + centsOf('0.2'))).toBe('0.30')
  })
})

test('whole-unit currencies: no decimals shown, and a payment with sen is not an amount', () => {
  expect(formatMoney('333.00', 'JPY')).toBe('¥333')
  expect(formatMoney('16667.00', 'IDR')).toBe('Rp16,667')
  expect(formatMoney('12.50', 'SGD')).toBe('S$12.50')
  expect(parseAmountInput('333', 'JPY')).toBe('333.00')
  expect(parseAmountInput('333.34', 'JPY')).toBeNull()
  expect(parseAmountInput('333.34', 'SGD')).toBe('333.34')
})
