/**
 * Spec §5 itemised split: each item's price is shared evenly (to the cent) by whoever is tagged,
 * then everyone's subtotal is scaled to the bill total, so tax, service and discounts land in
 * proportion. Saved as a plain exact split.
 */
import { scaleToTotal } from '../../lib/billMath'
import { fromCents } from '../../lib/money'
import { toCents, type SplitResult } from './splitMath'

export type Item = { id: string; name: string; price: string; people: number[] }
export type ItemIssue = { kind: 'noItems' | 'noPrice' | 'untagged' | 'noTotal'; itemName?: string }
export type ItemsResult = SplitResult & { bases: Map<number, number>; baseSum: number; itemIssue: ItemIssue | null }

export const itemLabel = (item: Item, index: number) => item.name.trim() || `Item ${index + 1}`

export function resolveItems(amount: string, memberIds: number[], items: Item[], unit = 1): ItemsResult {
  const bases = new Map<number, number>()
  let itemIssue: ItemIssue | null = items.length ? null : { kind: 'noItems' }
  items.forEach((item, i) => {
    const price = toCents(item.price)
    const who = memberIds.filter((id) => item.people.includes(id)) // member order; ex-members drop out
    if (price === null) itemIssue ??= { kind: 'noPrice', itemName: itemLabel(item, i) }
    else if (price === 0) return // a free item on the receipt: costs nobody anything, needs no tags
    else if (!who.length) itemIssue ??= { kind: 'untagged', itemName: itemLabel(item, i) }
    else scaleToTotal(who.map(() => 1), price)!.forEach((c, j) => bases.set(who[j], (bases.get(who[j]) ?? 0) + c))
  })
  const total = toCents(amount) ?? 0
  if (!total) itemIssue ??= { kind: 'noTotal' }
  const ids = memberIds.filter((id) => bases.has(id))
  const baseSum = ids.reduce((a, id) => a + bases.get(id)!, 0)
  if (!baseSum && items.length) itemIssue ??= { kind: 'noPrice', itemName: itemLabel(items[0], 0) } // every item free
  if (itemIssue) {
    return { participants: [], shares: new Map(), assigned: 0, target: total, issue: 'invalid', bases, baseSum, itemIssue }
  }
  // the bill is shared out in whole units (unit 100 = whole yen); item prices only set the proportions
  const cents = scaleToTotal(ids.map((id) => bases.get(id)!), total, total % unit ? 1 : unit)!
  return {
    // a 0-cent share can't be stored: left out of the request, still shown as 0.00 (spec call 8)
    participants: ids.flatMap((user_id, i) => (cents[i] > 0 ? [{ user_id, value: fromCents(cents[i]) }] : [])),
    shares: new Map(ids.map((id, i) => [id, cents[i]])),
    assigned: total,
    target: total,
    issue: null,
    bases,
    baseSum,
    itemIssue: null,
  }
}
