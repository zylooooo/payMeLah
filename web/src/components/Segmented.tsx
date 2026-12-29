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
    <div role="radiogroup" aria-label={label} className="relative flex w-full rounded-[11px] bg-sunken p-0.5">
      {/* One thumb that slides to the picked segment (iOS / Revolut), instead of each button repainting. */}
      <span
        aria-hidden
        className="absolute inset-y-0.5 left-0.5 rounded-[9px] bg-thumb shadow-[0_1px_1.5px_rgba(0,0,0,0.08)] transition-[translate] duration-300 ease-out-expo"
        style={{
          width: `calc((100% - 4px) / ${options.length})`,
          translate: `${Math.max(0, options.findIndex((o) => o.value === value)) * 100}% 0`,
        }}
      />
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => !on && onChange(o.value)}
            className={`relative h-8 flex-1 rounded-[9px] text-callout transition-colors duration-200 ${on ? 'text-text dark:text-white' : 'text-subtitle hover:text-text'}`}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
