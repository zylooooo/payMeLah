import { HandMoneyIcon } from '@solar-icons/react/bold-duotone'
import { Link } from 'wouter'
import { type Payment, paymentTitle } from '../lib/balances'
import { formatMoney } from '../lib/money'

/** Figma "Expense row", Payment variant (11:141): neutral colours, "settled up". */
export function PaymentRow({ p, meId, subtitle }: { p: Payment; meId: number; subtitle: string }) {
  return (
    <Link href={`/payments/${p.id}`} data-testid="payment-row" className="hover-row flex items-center gap-3 px-4 py-3 active:bg-bg-secondary">
      <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl bg-owed/15 text-owed">
        <HandMoneyIcon size={24} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-medium">{paymentTitle(p, meId)}</span>
        <span className="block truncate text-footnote text-subtitle">{subtitle}</span>
      </span>
      <span className="shrink-0 text-right">
        <span className="block text-caption text-hint">settled up</span>
        <span className="block font-display text-amount-s tabular-nums text-subtitle">{formatMoney(p.amount, p.currency)}</span>
      </span>
    </Link>
  )
}
