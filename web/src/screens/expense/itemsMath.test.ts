import { resolveItems, type Item } from './itemsMath'

const item = (name: string, price: string, people: number[]): Item => ({ id: name, name, price, people })
const DINNER = [item('Chilli crab', '68.00', [1, 2, 3]), item('Fried rice', '18.00', [1, 3]), item('Tiger ×2', '26.00', [2])]

test('spec wireframe: subtotals scaled to the bill total', () => {
  const r = resolveItems('158.45', [1, 2, 3], DINNER)
  expect(r.itemIssue).toBeNull()
  expect(r.issue).toBeNull()
  expect(Object.fromEntries(r.bases)).toEqual({ 1: 3167, 2: 4867, 3: 3166 })
  expect(r.baseSum).toBe(11200)
  expect(Object.fromEntries(r.shares)).toEqual({ 1: 4480, 2: 6886, 3: 4479 })
  expect(r.participants).toEqual([
    { user_id: 1, value: '44.80' }, { user_id: 2, value: '68.86' }, { user_id: 3, value: '44.79' },
  ])
})

test('issues block saving, first one wins', () => {
  expect(resolveItems('10', [1], []).itemIssue).toEqual({ kind: 'noItems' })
  expect(resolveItems('10', [1], [item('', '', [1])]).itemIssue).toEqual({ kind: 'noPrice', itemName: 'Item 1' })
  const untagged = resolveItems('158.45', [1, 2, 3], [DINNER[0], item('Fried rice', '18.00', [])])
  expect(untagged.itemIssue).toEqual({ kind: 'untagged', itemName: 'Fried rice' })
  expect(untagged.issue).toBe('invalid')
  const noTotal = resolveItems('', [1, 2, 3], DINNER)
  expect(noTotal.itemIssue).toEqual({ kind: 'noTotal' })
  expect(noTotal.baseSum).toBe(11200) // still known, for "Use S$112.00 as total"
})

test('a 0-cent share is left out of the request but kept in shares', () => {
  const r = resolveItems('0.01', [1, 2, 3], [item('Gum', '0.01', [1, 2, 3])])
  expect(r.participants).toEqual([{ user_id: 1, value: '0.01' }])
  expect(Object.fromEntries(r.shares)).toEqual({ 1: 1, 2: 0, 3: 0 })
})

test('people no longer in the group drop out', () => {
  const r = resolveItems('10.00', [1], [item('Kopi', '10.00', [1, 99])])
  expect(r.participants).toEqual([{ user_id: 1, value: '10.00' }])
})

test('a free (0.00) item on the receipt is fine and needs no tags; an all-free bill is not', () => {
  const r = resolveItems('158.45', [1, 2, 3], [...DINNER, item('Free kropok', '0.00', [])])
  expect(r.itemIssue).toBeNull()
  expect(Object.fromEntries(r.shares)).toEqual({ 1: 4480, 2: 6886, 3: 4479 }) // same as without it
  expect(resolveItems('10', [1], [item('Water', '0', [1])]).itemIssue).toEqual({ kind: 'noPrice', itemName: 'Water' })
})

test('JPY items: the bill is shared out in whole yen (no ¥0.34 leftovers)', () => {
  const r = resolveItems('5800', [1, 2, 3], [item('Ramen', '1980', [1]), item('Gyoza', '600', [1, 2, 3]), item('Beer', '1200', [2, 3])], 100)
  expect([...r.shares.values()].every((c) => c % 100 === 0)).toBe(true)
  expect([...r.shares.values()].reduce((a, b) => a + b, 0)).toBe(580000)
})
