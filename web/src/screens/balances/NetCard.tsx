import { AltArrowDownIcon } from '@solar-icons/react/linear'
import { Card } from '../../components/Card'
import { type Balances, netLines, netTitle, paybackSplit, signedMoney } from '../../lib/balances'
import { formatMoney, moneyTone } from '../../lib/money'
import { useCountUp } from '../../lib/motion'

const TONE = { owed: 'text-owed', owe: 'text-owe', settled: 'text-hint' } as const

/** The page title: the group, then what I get back or owe, counting up. "All square" has no amount. */
export function NetTitle({ b }: { b: Balances }) {
  const net = b.my.net_balance
  const shown = useCountUp(net)
  const title = netTitle(net)
  const square = title === 'All square'
  return (
    <div className="px-1 wrap-anywhere">
      <p className="text-callout text-subtitle">{b.group_name}</p>
      <h1 className="font-display text-h1">
        {/* Screen readers get the final amount as real text; the count is hidden from them. */}
        <span className="sr-only">{square ? title : `${title} ${formatMoney(net, b.currency)}`}</span>
        <span aria-hidden>
          {title}
          {!square && (
            <>
              {' '}
              {/* An unseen copy of the final amount shares the cell, so the title wraps once, before the count
                  starts, and the rows below never move. Drawn by CSS: it is not a second copy of the text. */}
              <span
                data-final={formatMoney(net, b.currency)}
                className="inline-grid whitespace-nowrap tabular-nums before:invisible before:content-[attr(data-final)] before:[grid-area:1/1]"
              >
                <span className={`[grid-area:1/1] ${TONE[moneyTone(net)]}`}>{formatMoney(shown, b.currency)}</span>
              </span>
            </>
          )}
        </span>
      </h1>
    </div>
  )
}

/** The lines that make up my net, and how much of what I paid comes back. Folded away until asked for. */
export function NetWorking({ b }: { b: Balances }) {
  const net = b.my.net_balance
  const split = paybackSplit(b.my)
  return (
    <Card>
      <details className="group">
        <summary className="hover-row flex h-11 cursor-pointer list-none items-center justify-between px-4 text-callout -outline-offset-2 [&::-webkit-details-marker]:hidden">
          How this is worked out
          <AltArrowDownIcon
            size={18}
            aria-hidden
            className="shrink-0 text-subtitle transition-transform duration-[260ms] ease-[var(--ease-out-expo)] group-open:rotate-180"
          />
        </summary>
        <div className="px-4 pb-4">
          <dl className="flex flex-col gap-1.5">
            {[...netLines(b.my, b.currency), { key: 'net', label: 'Net', amount: net }].map((l) => (
              <div
                key={l.key}
                className={`flex justify-between text-callout ${l.key === 'net' ? 'border-t border-separator pt-1.5 font-semibold' : ''}`}
              >
                <dt className="text-subtitle">{l.label}</dt>
                <dd className="font-display tabular-nums">{signedMoney(l.amount, b.currency)}</dd>
              </div>
            ))}
          </dl>
          {split && (
            <>
              <div aria-hidden className="mt-3 flex h-2 gap-0.5 overflow-hidden rounded-full">
                <span className="bg-hint/40" style={{ width: `${split.sharePct}%` }} />
                <span className="bg-owed" style={{ width: `${split.backPct}%` }} />
              </div>
              <p className="mt-1.5 text-footnote text-subtitle">
                Your share {split.sharePct}% of what you paid · {split.backPct}% comes back
              </p>
            </>
          )}
        </div>
      </details>
    </Card>
  )
}
