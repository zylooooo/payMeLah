import { Card } from '../../components/Card'
import { type Balances, netHeadline, netLines, paybackSplit, signedMoney } from '../../lib/balances'
import { moneyTone } from '../../lib/money'
import { rise, useCountUp } from '../../lib/motion'

const TONE = { owed: 'text-owed', owe: 'text-owe', settled: 'text-hint' } as const

/** Net card: the signed net, the lines that make it up, and how much of what I paid comes back. */
export function NetCard({ b, animate }: { b: Balances; animate: boolean }) {
  const net = b.my.net_balance
  const shown = useCountUp(net)
  const tone = TONE[moneyTone(net)]
  const split = paybackSplit(b.my)
  return (
    <Card className={`${animate ? 'animate-rise' : ''}`}>
      <div className="p-4">
        <h2 className="text-callout text-subtitle">
          {b.group_name} · {netHeadline(net)}
        </h2>
        <p
          role="img"
          aria-label={signedMoney(net, b.currency)}
          className={`mt-1 font-display text-h1 tabular-nums ${tone}`}
        >
          <span>{signedMoney(shown, b.currency)}</span>
        </p>
        <dl className="mt-3 flex flex-col gap-1.5">
          {[...netLines(b.my, b.currency), { key: 'net', label: 'Net', amount: net }].map((l, i) => {
            const r = rise(animate, 160 + i * 60)
            return (
              <div key={l.key} className={`flex justify-between text-callout ${r.className ?? ''}`} style={r.style}>
                <dt className="text-subtitle">{l.label}</dt>
                <dd className="font-display tabular-nums">{signedMoney(l.amount, b.currency)}</dd>
              </div>
            )
          })}
        </dl>
        {split && (
          <>
            <div aria-hidden className="mt-3 flex h-2 gap-0.5 overflow-hidden rounded-full">
              <span
                className={`origin-left bg-hint/40 ${animate ? 'animate-grow-x' : ''}`}
                style={{ width: `${split.sharePct}%` }}
              />
              <span
                className={`origin-left bg-owed ${animate ? 'animate-grow-x' : ''}`}
                style={{ width: `${split.backPct}%`, ...(animate ? { animationDelay: '260ms' } : {}) }}
              />
            </div>
            <p className="mt-1.5 text-footnote text-subtitle">
              Your share {split.sharePct}% of what you paid · {split.backPct}% comes back
            </p>
          </>
        )}
      </div>
    </Card>
  )
}
