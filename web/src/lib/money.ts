const SYMBOL_OVERRIDES: Record<string, string> = { SGD: 'S$' } // en-SG renders SGD as a bare "$"

/** Absolute amount with currency symbol, e.g. "S$126.40". Sign is conveyed by moneyTone. */
export function formatMoney(amount: string, currency: string): string {
  const parts = new Intl.NumberFormat('en-SG', {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
  }).formatToParts(Math.abs(Number(amount)))
  return parts
    .map((p) => (p.type === 'currency' ? (SYMBOL_OVERRIDES[currency] ?? p.value) : p.value))
    .join('')
    // Some ICU builds put a space between symbol and amount (e.g. "RM 12.50"); safe to strip
    // only because the locale is pinned to en-SG, which never uses a space as a group separator.
    .replace(/\s/g, '')
}

export type MoneyTone = 'owed' | 'owe' | 'settled'

export function moneyTone(amount: string): MoneyTone {
  const n = Number(amount)
  return n > 0 ? 'owed' : n < 0 ? 'owe' : 'settled'
}
