import { InlineAlert } from '../../components/InlineAlert'
import { Screen } from '../../components/Screen'
import { TransferGraphic } from '../../components/TransferGraphic'
import { type Balances, type Payment, recordedCopy } from '../../lib/balances'

/** Figma 14. Buttons (Undo / Back to <group>) are owned by SettleScreen. */
export function PaymentRecorded({ payment, after, meId, error }: { payment: Payment; after: Balances | null; meId: number; error?: string }) {
  const c = recordedCopy(payment, after, meId)
  return (
    <Screen>
      <div role="status" className="flex flex-col items-center pt-10 text-center wrap-anywhere">
        <div className="py-6">
          <TransferGraphic from={payment.from_user} to={payment.to_user} meId={meId} />
        </div>
        <h1 className="mt-4 animate-rise font-display text-h1 [animation-delay:180ms]">{c.title}</h1>
        <div className="mt-2 animate-rise text-body text-subtitle [animation-delay:260ms]">
          {c.lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
        {c.chip && <span className="mt-4 rounded-full bg-sunken px-3 py-1 text-callout text-subtitle">{c.chip}</span>}
        <p className="mt-6 text-footnote text-hint">{c.footnote}</p>
        {error && (
          <InlineAlert className="mt-4">{error}</InlineAlert>
        )}
      </div>
    </Screen>
  )
}
