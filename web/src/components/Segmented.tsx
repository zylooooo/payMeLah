type Option<T extends string> = { value: T; label: string }

/** Figma "Segment" (13:147): FILL-width segments in a sunken track, radius 11, padding 2. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: Option<T>[]
  value: T
  onChange: (v: T) => void
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex w-full rounded-[11px] bg-sunken p-0.5">
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => !on && onChange(o.value)}
            className={`h-8 flex-1 rounded-[9px] text-callout ${
              on ? 'bg-section text-text shadow-[0_1px_1.5px_rgba(0,0,0,0.08)]' : 'text-subtitle'
            }`}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
