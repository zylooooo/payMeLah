import type { Schemas } from './api'

export type Category = Schemas['ExpenseCategory']

/** Same labels as models.CATEGORY_DISPLAY, without the emoji. Key order = chip order. */
export const CATEGORY_LABELS: Record<Category, string> = {
  food_and_drink: 'Food & Drink',
  groceries: 'Groceries',
  transport: 'Transport',
  accommodation: 'Accommodation',
  entertainment: 'Entertainment',
  shopping: 'Shopping',
  utilities: 'Utilities',
  health: 'Health',
  other: 'Other',
}

export const CATEGORY_ORDER = Object.keys(CATEGORY_LABELS) as Category[]

export const categoryLabel = (c: string | null | undefined): string =>
  CATEGORY_LABELS[(c ?? 'other') as Category] ?? CATEGORY_LABELS.other
