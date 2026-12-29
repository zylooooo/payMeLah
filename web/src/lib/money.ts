const SYMBOL_OVERRIDES: Record<string, string> = { SGD: 'S$' } // en-SG renders SGD as a bare "$"
/**
 * Currencies written and paid in whole units: CLDR's 0-digit ones (what Intl shows) plus IDR, which
 * ICU builds disagree on (Chromium and Node 24: 0, Node 25 / ICU 77: 2) and is written without
 * decimals in practice. Shares, payments and debts in these move in whole units (no "¥0" leftovers).
 * Mirrored in src/shared/currency_units.py; pytest checks the two lists match.
 */
export const WHOLE_UNIT = new Set([
  'AFN', 'ALL', 'BIF', 'CLP', 'DJF', 'GNF', 'IDR', 'IQD', 'IRR', 'ISK', 'JPY', 'KMF', 'KPW', 'KRW', 'LAK', 'LBP',
  'MGA', 'MMK', 'PYG', 'RSD', 'RWF', 'SLL', 'SOS', 'SYP', 'UGX', 'UYI', 'VND', 'VUV', 'XAF', 'XOF', 'XPF', 'YER',
])
/** Cents in the currency's smallest amount: 100 for ¥ (whole yen), 1 for S$. */
export const unitCents = (currency: string): number => (WHOLE_UNIT.has(currency) ? 100 : 1)

/** Absolute amount with currency symbol, e.g. "S$126.40". Sign is conveyed by moneyTone. */
export function formatMoney(amount: string, currency: string): string {
  const parts = new Intl.NumberFormat('en-SG', {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: WHOLE_UNIT.has(currency) ? 0 : undefined,
    maximumFractionDigits: WHOLE_UNIT.has(currency) ? 0 : undefined,
  }).formatToParts(Math.abs(Number(amount)))
  return parts
    .map((p) => (p.type === 'currency' ? (SYMBOL_OVERRIDES[currency] ?? p.value) : p.value))
    .join('')
    // Some ICU builds put a space between symbol and amount (e.g. "RM 12.50"); safe to strip
    // only because the locale is pinned to en-SG, which never uses a space as a group separator.
    .replace(/\s/g, '')
}

/** Whatever formatMoney puts before the digits ("S$" for SGD), so the two always agree. */
export function currencySymbol(currency: string): string {
  return formatMoney('0', currency).replace(/[\d.,\s]/g, '')
}

/** Exchange-rate display (Figma 31 "1 SGD ≈ 11,765 IDR"). */
export function formatRate(rate: string): string {
  const n = Number(rate)
  if (!(n > 0)) return '—'
  const opts: Intl.NumberFormatOptions =
    n >= 1000 ? { maximumFractionDigits: 0 }
    : n >= 100 ? { maximumFractionDigits: 1 }
    : n >= 1 ? { maximumFractionDigits: 2 }
    : { maximumSignificantDigits: 3 }
  return n.toLocaleString('en-US', opts)
}

/** Exact signed cents → "12.30" / "-0.01". */
export function fromCents(c: number): string {
  const a = Math.abs(c)
  return `${c < 0 ? '-' : ''}${Math.floor(a / 100)}.${String(a % 100).padStart(2, '0')}`
}

/** The largest bill or payment, 1,000,000,000.00 (the API's AmountIn). */
export const MAX_CENTS = 100_000_000_000
export const overLimitText = (currency: string): string => `Max ${formatMoney(fromCents(MAX_CENTS), currency)} a bill`
/** Font size for a big amount field, so the largest amount still fits. Goes by the raw text. */
// The max-[359px] steps: a 320px phone leaves the field too little room for the size above.
export const amountSize = (raw: string): string => {
  if (raw.length <= 5) return 'text-[44px]'
  if (raw.length <= 7) return 'text-[44px] max-[359px]:text-[32px]'
  if (raw.length <= 8) return 'text-[32px]'
  return raw.length <= 9 ? 'text-[32px] max-[359px]:text-[24px]' : 'text-[24px]'
}

/** API decimal string → signed integer cents. Amounts are ≤ 1e9 with 2 dp, so this is exact. */
export const centsOf = (amount: string): number => Math.round(Number(amount) * 100)
export const sumMoney = (amounts: string[]): string => fromCents(amounts.reduce((t, a) => t + centsOf(a), 0))

/** "1,234.5" → "1234.50". null unless 0 < value ≤ MAX_CENTS with ≤ 2 decimals (the API's AmountIn), whole for ¥. */
export function parseAmountInput(raw: string, currency = ''): string | null {
  const t = raw.trim()
  if (!/^(\d{1,10}|\d{1,3}(,\d{3})+)(\.\d{1,2})?$/.test(t)) return null
  const s = t.replaceAll(',', '')
  const cents = centsOf(s)
  return cents > 0 && cents <= MAX_CENTS && cents % unitCents(currency) === 0 ? fromCents(cents) : null
}

export type MoneyTone = 'owed' | 'owe' | 'settled'

export function moneyTone(amount: string): MoneyTone {
  const n = Number(amount)
  return n > 0 ? 'owed' : n < 0 ? 'owe' : 'settled'
}
