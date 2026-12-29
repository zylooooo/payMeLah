import { useState } from 'react'
import { Card } from '../../components/Card'
import { Sheet } from '../../components/Sheet'
import { type Balances, viewCopy } from '../../lib/balances'

/** One line saying which debts are shown, and a sheet to switch. While `loading`, `b` is still the old view. */
export function DebtView({ b, loading, onChange }: {
  b: Balances; loading: boolean; onChange: (simplified: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  const copy = viewCopy(b)
  const simplified = loading ? !b.simplified : b.simplified // the view asked for
  const name = simplified ? 'simplified' : 'all'
  // onClick, not onChange: tapping the chosen radio fires no change, and it must still close the sheet.
  const pick = (v: boolean) => {
    setOpen(false)
    if (v !== simplified) onChange(v)
  }
  const options = [
    { value: true, label: 'Simplified', text: copy.simplified },
    { value: false, label: 'All debts', text: copy.all },
  ]

  return (
    <>
      <p className={`px-1 text-footnote text-subtitle ${b.debts.length ? '' : 'text-center'}`}>
        <span aria-live="polite">{loading ? `Loading ${name} debts…` : `Showing ${name} debts.`}</span>{' '}
        {/* aria-disabled, not disabled: the closing sheet returns focus here while the new view loads. */}
        <button
          type="button"
          aria-disabled={loading}
          onClick={() => !loading && setOpen(true)}
          className="inline-flex min-h-6 items-center font-semibold text-link underline-offset-2 hover:underline aria-disabled:opacity-55"
        >
          Change it here
        </button>
      </p>
      <Sheet open={open} onOpenChange={setOpen} title="How debts are shown">
        <Card>
          <div role="radiogroup" aria-label="How debts are shown" className="divide-y divide-separator">
            {options.map((o) => (
              <label key={o.label} className="hover-row flex cursor-pointer items-start gap-3 px-4 py-3">
                <input
                  type="radio"
                  name="debt-view"
                  aria-label={o.label}
                  aria-describedby={`debt-view-${o.value}`}
                  className="peer sr-only"
                  checked={o.value === simplified}
                  readOnly
                  onClick={() => pick(o.value)}
                />
                <span
                  aria-hidden
                  className="grid size-6 shrink-0 place-items-center rounded-full border-2 border-hint text-on-brand peer-checked:border-brand peer-checked:bg-brand peer-focus-visible:ring-2 peer-focus-visible:ring-focus"
                >
                  {o.value === simplified && '✓'}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-body font-medium">{o.label}</span>
                  <span id={`debt-view-${o.value}`} className="block text-footnote text-subtitle">{o.text}</span>
                </span>
              </label>
            ))}
          </div>
        </Card>
      </Sheet>
    </>
  )
}
