import type { ReactNode } from 'react'

/** The 32px icon tile that leads every settings-style row. */
export function IconTile({ children, danger, dim }: { children: ReactNode; danger?: boolean; dim?: boolean }) {
  return (
    <span
      aria-hidden
      className={`grid size-8 shrink-0 place-items-center rounded-lg ${danger ? 'bg-danger-tint text-destructive' : 'bg-brand-tint text-brand-text'} ${dim ? 'opacity-50' : ''}`}
    >
      {children}
    </span>
  )
}

export function Row(props: { icon: ReactNode; label: string; onClick: () => void; trailing?: ReactNode; danger?: boolean; disabled?: boolean }) {
  const tone = props.danger ? 'text-destructive' : 'text-text'
  return (
    <button
      type="button"
      onClick={props.onClick}
      disabled={props.disabled}
      className="hover-row flex min-h-13 w-full items-center gap-3 px-4 py-3 text-left disabled:pointer-events-none disabled:opacity-50"
    >
      <IconTile danger={props.danger}>{props.icon}</IconTile>
      <span className={`flex-1 text-body ${tone}`}>{props.label}</span>
      {props.trailing}
    </button>
  )
}
