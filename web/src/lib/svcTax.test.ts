import { defaultRates, loadRates, pctMilli, rateTyping, rateValid, ratesLabel, saveRates } from './svcTax'

// Node 25's own localStorage stub shadows jsdom's: give each test a fresh in-memory one.
beforeEach(() => {
  const m = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) })
})
afterEach(() => vi.unstubAllGlobals())

test('SGD defaults to 10/9, other currencies start empty', () => {
  expect(defaultRates('SGD')).toEqual({ svc: '10', tax: '9' })
  expect(loadRates(1, 'MYR')).toEqual({ svc: '', tax: '' })
})

test('rates are remembered per group and currency', () => {
  saveRates(1, 'MYR', { svc: '10', tax: '6' })
  expect(loadRates(1, 'MYR')).toEqual({ svc: '10', tax: '6' })
  expect(loadRates(2, 'MYR')).toEqual({ svc: '', tax: '' })
  expect(loadRates(1, 'SGD')).toEqual({ svc: '10', tax: '9' })
})

test('junk in storage falls back to defaults', () => {
  localStorage.setItem('pml-svc-tax:1:SGD', '{"svc":"abc","tax":"9"}')
  expect(loadRates(1, 'SGD')).toEqual({ svc: '10', tax: '9' })
})

test('rate parsing', () => {
  expect(rateTyping('8.')).toBe(true)
  expect(rateTyping('8.8755')).toBe(false)
  expect(rateValid('8.')).toBe(true) // still typing
  expect(rateValid('.')).toBe(true)
  expect(pctMilli('9.')).toBe(9000)
  expect(rateValid('100')).toBe(true)
  expect(rateValid('100.5')).toBe(false)
  expect(pctMilli('8.875')).toBe(8875)
  expect(pctMilli('')).toBe(0)
  expect(ratesLabel({ svc: '10', tax: '9' })).toBe('10% service + 9% tax')
  expect(ratesLabel({ svc: '0', tax: '7.50' })).toBe('7.5% tax')
})
