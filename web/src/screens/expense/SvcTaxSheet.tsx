import { useId, useState } from 'react'
import { MoneyInput } from '../../components/MoneyInput'
import { Sheet } from '../../components/Sheet'
import { svcTaxParts } from '../../lib/billMath'
import { currencySymbol, formatMoney, fromCents, unitCents } from '../../lib/money'
import { pctMilli, rateTyping, rateValid, taxWord, type Rates } from '../../lib/svcTax'
import { amountIsValid } from './expenseFormState'
import { toCents } from './splitMath'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  currency: string
  /** the form's amount, taken as the subtotal (before service & tax) */
  subtotal: string
  rates: Rates
  onUse: (subtotal: string, total: string, rates: Rates) => void
}

const LINE = 'flex min-h-12 items-center gap-3 px-4'
const MAX = 100_000_000

/** Mounted only while open, so each opening starts from the form's amount and the remembered rates. */
function Receipt({ currency, subtotal: initialSubtotal, rates: initialRates, onUse }: Omit<Props, 'open' | 'onOpenChange'>) {
  const [subtotal, setSubtotal] = useState(initialSubtotal)
  const [rates, setRates] = useState(initialRates)
  const tax = taxWord(currency)
  const noteId = useId()
  const money = (c: number) => formatMoney(fromCents(c), currency)
  const base = amountIsValid(subtotal, currency) ? toCents(subtotal)! : null
  const subtotalBad = subtotal !== '' && base === null // over the limit; MoneyInput itself keeps unfinished sums out of subtotal
  const ratesOk = rateValid(rates.svc) && rateValid(rates.tax)
  const parts = base !== null && ratesOk ? svcTaxParts(base, pctMilli(rates.svc), pctMilli(rates.tax), unitCents(currency)) : null
  const ok = parts !== null && parts.total > base! && parts.total <= MAX
  const edit = (k: keyof Rates) => (e: { target: { value: string } }) => {
    const v = e.target.value.replace(',', '.')
    if (rateTyping(v)) setRates((r) => ({ ...r, [k]: v }))
  }
  const rateLine = (k: keyof Rates, label: string, cents: number | undefined) => (
    <label className={LINE}>
      <span className="flex-1 text-body">{label}</span>
      <span className={`inline-flex min-h-9 items-center gap-0.5 rounded-lg bg-sunken px-2.5 focus-within:ring-2 ${rateValid(rates[k]) ? 'focus-within:ring-brand' : 'ring-2 ring-owe'}`}>
        <input
          aria-label={`${label} %`}
          aria-invalid={!rateValid(rates[k])}
          aria-describedby={noteId}
          inputMode="decimal"
          placeholder="0"
          value={rates[k]}
          onChange={edit(k)}
          className="w-11 bg-transparent text-right font-display text-callout font-semibold tabular-nums outline-none placeholder:text-subtitle"
        />
        <span aria-hidden className="text-subtitle">%</span>
      </span>
      <span className="w-24 text-right text-callout text-subtitle tabular-nums">{cents === undefined ? '—' : `+${money(cents)}`}</span>
    </label>
  )

  return (
    <div className="pb-1">
      <div className="overflow-hidden rounded-2xl bg-section">
        <label className={LINE}>
          <span className="flex-1 text-body">Subtotal</span>
          {/* the preview line wraps under the field: it carries "¥333 or ¥334?" and "Did you mean…" choices */}
          <span className={`inline-flex max-w-[65%] flex-wrap items-center justify-end gap-x-1 rounded-lg bg-sunken px-2.5 py-1 focus-within:ring-2 ${subtotalBad ? 'ring-2 ring-owe' : 'focus-within:ring-brand'}`}>
            <span aria-hidden className="text-callout text-subtitle">{currencySymbol(currency)}</span>
            <MoneyInput
              aria-label="Subtotal before service & tax"
              placeholder="0.00"
              value={subtotal}
              currency={currency}
              onChange={setSubtotal}
              invalid={subtotalBad}
              previewClassName="basis-full text-right empty:hidden"
              className="w-24 bg-transparent text-right font-display text-callout font-semibold tabular-nums outline-none placeholder:text-subtitle"
            />
          </span>
        </label>
        <div className="border-t border-separator">{rateLine('svc', 'Service charge', parts?.svc)}</div>
        <div className="border-t border-separator">{rateLine('tax', tax === 'GST' ? 'GST' : 'Tax', parts?.tax)}</div>
        <div className={`${LINE} border-t-2 border-dashed border-separator`}>
          <span className="flex-1 font-display text-callout font-semibold">Total</span>
          <span className="font-display text-h3 font-extrabold tabular-nums">{parts ? money(parts.total) : '—'}</span>
        </div>
      </div>
      <p id={noteId} className={`mt-2 px-1 text-footnote ${ratesOk ? 'text-subtitle' : 'text-owe'}`}>
        {ratesOk
          ? `${tax === 'GST' ? 'GST' : 'Tax'} is charged on the subtotal plus service, like on the receipt.`
          : 'Rates are numbers from 0 to 100, like 10 or 8.875.'}
      </p>
      <button
        type="button"
        disabled={!ok}
        onClick={() => ok && onUse(subtotal, fromCents(parts.total), rates)}
        className="pressable hover-fill mt-3 h-14 w-full rounded-2xl bg-brand text-button text-on-brand outline-link focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-40"
      >
        {ok ? `Use ${money(parts.total)}` : base === null ? 'Enter the subtotal' : !ratesOk ? 'Use' : parts && parts.total > MAX ? 'Total is over the limit' : 'Add a rate'}
      </button>
    </div>
  )
}

export function SvcTaxSheet({ open, onOpenChange, currency, ...rest }: Props) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={`Service charge & ${taxWord(currency)}`}>
      <Receipt currency={currency} {...rest} />
    </Sheet>
  )
}
