import { TILE, type TileHue } from './tiles'

// Group tiles cycle through these hues, picked deterministically by id.
const GROUP_HUES: TileHue[] = ['teal', 'blue', 'violet', 'orange']
// User fills (not tiles): each deep enough for white initials to reach 4.5:1.
const USER_FILLS = ['#b8482a', '#2b6cb0', '#4d7c1f', '#6b4fc0', '#0f766e', '#b0306a', '#8a5a00', '#546070']

// Array.from splits by code point, so an emoji-led name keeps its whole emoji.
const first = (word: string | undefined): string => Array.from(word ?? '')[0] ?? ''

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return '?'
  return (first(words[0]) + first(words[1])).toUpperCase()
}

/** Group tile (48px rounded square, 52px `lg`, 72px `xl`; one initial) or, with `round`, a user avatar (40px circle, two). */
export function Avatar({ name, id, round = false, size }: { name: string; id: number; round?: boolean; size?: 'sm' | 'lg' | 'xl' }) {
  const i = Math.abs(id)
  const roundSize = size === 'sm' ? 'size-7 text-caption ring-2 ring-section' : size === 'lg' ? 'size-14 text-h2' : 'size-10 text-callout'
  const tileSize =
    size === 'xl' ? 'size-18 rounded-[22px] text-h1' : size === 'lg' ? 'size-13 rounded-[16px] text-h2' : 'size-12 rounded-[15px] text-h2'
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
      className={`grid shrink-0 place-items-center font-display ${tileSize} ${TILE[GROUP_HUES[i % GROUP_HUES.length]]}`}
    >
      {first(initials(name))}
    </span>
  )
}
