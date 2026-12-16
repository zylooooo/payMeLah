/**
 * The one tile colour mapping (Figma "Category tile" / "Group tile"): hue at 16% behind the
 * same hue as foreground, which reads in both light and dark. Shared by Avatar and CategoryIcon.
 * Full class strings so Tailwind can see them.
 */
export const TILE = {
  teal: 'bg-[#0e9f8e]/16 text-[#0e9f8e]',
  blue: 'bg-[#3d8bfd]/16 text-[#3d8bfd]',
  violet: 'bg-[#7c5ce0]/16 text-[#7c5ce0]',
  orange: 'bg-[#d9480f]/16 text-[#d9480f]',
  amber: 'bg-[#f28c28]/16 text-[#f28c28]',
  green: 'bg-[#2f9e44]/16 text-[#2f9e44]',
  pink: 'bg-[#d6336c]/16 text-[#d6336c]',
  yellow: 'bg-[#e0a800]/16 text-[#e0a800]',
  red: 'bg-[#e03131]/16 text-[#e03131]',
  neutral: 'bg-sunken text-subtitle',
} as const

export type TileHue = keyof typeof TILE

/** The same hexes as TILE, for SVG fills and strokes (the donut). */
export const HUE_HEX: Record<TileHue, string> = {
  teal: '#0e9f8e',
  blue: '#3d8bfd',
  violet: '#7c5ce0',
  orange: '#d9480f',
  amber: '#f28c28',
  green: '#2f9e44',
  pink: '#d6336c',
  yellow: '#e0a800',
  red: '#e03131',
  neutral: 'var(--color-hint)',
}
