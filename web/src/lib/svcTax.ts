/** Service charge & tax rates for the "Add service & tax" row, remembered per group and currency on this device. */
export type Rates = { svc: string; tax: string }

// ponytail: per-device localStorage; move to a group column if members want shared rates
const key = (groupId: number, currency: string) => `pml-svc-tax:${groupId}:${currency}`

/** SGD starts at Singapore's usual 10% service + 9% GST; other currencies start empty. */
export const defaultRates = (currency: string): Rates => (currency === 'SGD' ? { svc: '10', tax: '9' } : { svc: '', tax: '' })

export function loadRates(groupId: number, currency: string): Rates {
  try {
    const r = JSON.parse(localStorage.getItem(key(groupId, currency)) ?? 'null')
    if (r && typeof r.svc === 'string' && typeof r.tax === 'string' && rateValid(r.svc) && rateValid(r.tax)) return r
  } catch {
    /* private mode or junk: fall back */
  }
  return defaultRates(currency)
}

export function saveRates(groupId: number, currency: string, r: Rates) {
  try {
    localStorage.setItem(key(groupId, currency), JSON.stringify(r))
  } catch {
    /* private mode: just not remembered */
  }
}

/** What may sit in a rate field while typing: up to 3 digits, an optional point and 3 decimals. */
export const rateTyping = (s: string) => /^\d{0,3}(\.\d{0,3})?$/.test(s)
/** '' (or a lone '.' mid-typing) means 0%; '9.' is 9%. */
export const rateValid = (s: string) => s === '' || s === '.' || (rateTyping(s) && Number(s) <= 100)
/** Thousandths of a percent: '8.875' → 8875. */
export const pctMilli = (s: string) => (s === '' || s === '.' ? 0 : Math.round(Number(s) * 1000))

/** Singapore receipts call the tax GST; elsewhere it's just tax. */
export const taxWord = (currency: string) => (currency === 'SGD' ? 'GST' : 'tax')

/** "10% service + 9% tax", leaving out a 0% part. */
export function ratesLabel(r: Rates, tax = 'tax'): string {
  const parts = [
    pctMilli(r.svc) > 0 && `${pctMilli(r.svc) / 1000}% service`,
    pctMilli(r.tax) > 0 && `${pctMilli(r.tax) / 1000}% ${tax}`,
  ].filter(Boolean)
  return parts.join(' + ')
}
