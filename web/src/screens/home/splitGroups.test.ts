import { describe, expect, it } from 'vitest'
import type { Schemas } from '../../lib/api'
import { morphId } from '../../lib/motion'
import { splitGroups } from './splitGroups'

const NOW = Date.parse('2026-12-03T12:00:00Z')
const daysAgo = (d: number) => new Date(NOW - d * 86_400_000).toISOString()
const g = (id: number, my_net: string, days: number) =>
  ({ id, my_net, last_activity_at: daysAgo(days) }) as Schemas['GroupSummary']
const ids = (gs: Schemas['GroupSummary'][]) => gs.map((x) => x.id)

describe('splitGroups', () => {
  it('puts open balances first and folds settled groups quiet for over a week', () => {
    const { shown, folded } = splitGroups([g(1, '0.00', 1), g(2, '5.00', 30), g(3, '0.00', 9), g(4, '0.00', 40)], NOW)
    expect(ids(shown)).toEqual([2, 1])
    expect(ids(folded)).toEqual([3, 4])
  })

  it('never folds an open balance, however old', () => {
    expect(ids(splitGroups([g(1, '-3.00', 90), g(2, '0.00', 90), g(3, '0.00', 90)], NOW).shown)).toEqual([1])
  })

  it('leaves a lone stale settled group inline', () => {
    const { shown, folded } = splitGroups([g(1, '5.00', 1), g(2, '0.00', 30)], NOW)
    expect(ids(shown)).toEqual([1, 2])
    expect(folded).toEqual([])
  })
})

describe('morphId', () => {
  it('pairs a group list with that group screen, both ways', () => {
    expect(morphId('/', '/groups/12')).toBe('12')
    expect(morphId('/groups/12', '/')).toBe('12')
    expect(morphId('/archived', '/groups/7')).toBe('7')
  })

  it('ignores every other navigation', () => {
    expect(morphId('/', '/groups/12/expenses/new')).toBeUndefined()
    expect(morphId('/groups/12', '/groups/12/settings')).toBeUndefined()
    expect(morphId('/', '/profile')).toBeUndefined()
  })
})
