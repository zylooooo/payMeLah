import { CheckCircleIcon } from '@solar-icons/react/bold-duotone'
import type { Schemas } from '../lib/api'
import { Avatar } from './Avatar'

type Person = Schemas['UserRef']

/**
 * Payer → payee: a paper plane flies along a crayon arc from one avatar to the other, the payee
 * catches it and gets a tick (Revolut / GPay transfer). One-shot; with reduced motion the
 * global rule jumps every step to its end state (arc drawn, tick shown, plane gone).
 */
export function TransferGraphic({ from, to, meId }: { from: Person; to: Person; meId: number }) {
  const name = (p: Person) => (p.id === meId ? 'You' : p.display_name.split(/\s+/)[0])
  return (
    <div aria-hidden className="relative mx-auto h-[92px] w-[264px]">
      {/* The arc and the plane's flight path share one curve, in this box's px. */}
      <svg viewBox="0 0 264 92" fill="none" className="absolute inset-0 overflow-visible text-doodle">
        <path
          pathLength={1}
          className="animate-draw [animation-delay:120ms]"
          d="M62 30 Q132 -14 202 30"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          opacity="0.55"
        />
      </svg>
      <span className="absolute top-0 left-0 flex w-16 animate-send flex-col items-center gap-1.5">
        <Avatar name={from.display_name} id={from.id} round size="lg" />
        <span className="max-w-16 truncate text-footnote text-subtitle">{name(from)}</span>
      </span>
      <span className="absolute top-0 right-0 flex w-16 flex-col items-center gap-1.5">
        <span className="relative animate-receive">
          <Avatar name={to.display_name} id={to.id} round size="lg" />
          <span className="absolute -right-1 -bottom-1 grid size-6 animate-tick place-items-center rounded-full bg-section text-owed">
            <CheckCircleIcon size={24} />
          </span>
        </span>
        <span className="max-w-16 truncate text-footnote text-subtitle">{name(to)}</span>
      </span>
      {/* offset-rotate: auto banks the plane along the arc; the glyph points up-right, so turn it 45° to fly nose-first. */}
      <span
        className="absolute top-0 left-0 grid size-10 animate-fly place-items-center text-brand-text drop-shadow-[0_3px_4px_rgb(0_0_0/0.18)]"
        style={{ offsetPath: "path('M62 30 Q132 -14 202 30')" }}
      >
        <PaperPlane />
      </span>
    </div>
  )
}

/** Paper plane (Telegram's own metaphor for sending), drawn here: Solar's set has no plane glyph. */
function PaperPlane() {
  return (
    <svg viewBox="0 0 24 24" className="size-9 rotate-45">
      <path d="M21.6 2.4 2.7 9.9c-.7.3-.7 1.3 0 1.6l6.9 2.9 2.9 6.9c.3.7 1.3.7 1.6 0l7.5-18.9Z" fill="currentColor" />
      <path d="m9.6 14.4 12-12" stroke="var(--pml-brand)" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}
