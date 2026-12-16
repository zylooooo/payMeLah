import {
  BagHeartIcon,
  BedIcon,
  BoxIcon,
  BusIcon,
  CartIcon,
  ChefHatIcon,
  GamepadIcon,
  LightbulbIcon,
  PillIcon,
} from '@solar-icons/react/bold-duotone'
import type { ComponentType } from 'react'
import { TILE, type TileHue } from './tiles'

type Icon = ComponentType<{ size?: number }>

// Keys are the backend ExpenseCategory values. Figma draws food (amber/chef-hat) and
// transport (blue/bus); the rest follow the same tile recipe.
const MAP: Record<string, { Icon: Icon; hue: TileHue }> = {
  food_and_drink: { Icon: ChefHatIcon, hue: 'amber' },
  groceries: { Icon: CartIcon, hue: 'green' },
  transport: { Icon: BusIcon, hue: 'blue' },
  accommodation: { Icon: BedIcon, hue: 'violet' },
  entertainment: { Icon: GamepadIcon, hue: 'pink' },
  shopping: { Icon: BagHeartIcon, hue: 'orange' },
  utilities: { Icon: LightbulbIcon, hue: 'yellow' },
  health: { Icon: PillIcon, hue: 'red' },
  other: { Icon: BoxIcon, hue: 'neutral' },
}

// oxlint-disable-next-line react/only-export-components -- hue lookup must share MAP with the icon
export const categoryHue = (category: string | null): TileHue => (MAP[category ?? 'other'] ?? MAP.other).hue

const SIZES = {
  sm: { box: 'size-6 rounded-md', icon: 16 },
  md: { box: 'size-[42px] rounded-[13px]', icon: 24 },
  lg: { box: 'size-16 rounded-2xl', icon: 32 },
} as const

export function CategoryIcon({ category, size = 'md' }: { category: string | null; size?: keyof typeof SIZES }) {
  const { Icon, hue } = MAP[category ?? 'other'] ?? MAP.other
  const s = SIZES[size]
  return (
    <span aria-hidden className={`grid shrink-0 place-items-center ${s.box} ${TILE[hue]}`}>
      <Icon size={s.icon} />
    </span>
  )
}
