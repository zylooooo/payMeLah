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

export type MoneyTone = 'owed' | 'owe' | 'settled'

export function moneyTone(amount: string): MoneyTone {
  const n = Number(amount)
  return n > 0 ? 'owed' : n < 0 ? 'owe' : 'settled'
}
