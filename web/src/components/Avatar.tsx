import { TILE, type TileHue } from './tiles'

// Group tiles cycle through these hues, picked deterministically by id.
const GROUP_HUES: TileHue[] = ['teal', 'blue', 'violet', 'orange']
// Figma "Avatar": Telegram's per-user fills with white initials (not a tile).
const USER_FILLS = ['#ff845e', '#9ad164', '#5caffa', '#b694f9', '#ff8aac', '#5bcbe3', '#febb5b']

// Array.from splits by code point, so an emoji-led name keeps its whole emoji.
const first = (word: string | undefined): string => Array.from(word ?? '')[0] ?? ''

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return '?'
  return (first(words[0]) + first(words[1])).toUpperCase()
}

/** Group tile (48px rounded square, one initial) or, with `round`, a user avatar (40px circle, two). */
export function Avatar({ name, id, round = false, size }: { name: string; id: number; round?: boolean; size?: 'sm' | 'lg' }) {
  const i = Math.abs(id)
  const roundSize = size === 'sm' ? 'size-7 text-caption ring-2 ring-section' : size === 'lg' ? 'size-14 text-h2' : 'size-10 text-callout'
  return round ? (
    <span
      aria-hidden
      style={{ backgroundColor: USER_FILLS[i % USER_FILLS.length] }}
      className={`grid shrink-0 place-items-center rounded-full text-white ${roundSize}`}
    >
      {initials(name)}
    </span>
  ) : (
    <span
      aria-hidden
      className={`grid size-12 shrink-0 place-items-center rounded-[15px] font-display text-h2 ${TILE[GROUP_HUES[i % GROUP_HUES.length]]}`}
    >
      {first(initials(name))}
    </span>
  )
}
