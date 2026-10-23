import { archivedMonth, dayMonth, parseDate, shortDate, stamp, timeAgo, todayLabel } from './time'

test('stamp is "26 Sep 09:04" (24h, zero-padded, no ICU month)', () => {
  expect(stamp(new Date(2026, 8, 26, 9, 4))).toBe('26 Sep 09:04')
})

test('todayLabel is "Thu, 24 Sep" regardless of ICU month spelling', () => {
  expect(todayLabel(new Date(2026, 8, 24))).toBe('Thu, 24 Sep')
})

const now = new Date('2026-09-26T12:00:00Z')
const ago = (s: number) => new Date(now.getTime() - s * 1000).toISOString()

test.each([
  [30, 'just now'],
  [5 * 60, '5m ago'],
  [2 * 3600, '2h ago'],
  [30 * 3600, 'yesterday'],
  [3 * 86400, '3d ago'],
  [9 * 86400, 'last week'],
])('%is ago → %s', (seconds, expected) => {
  expect(timeAgo(ago(seconds), now)).toBe(expected)
})

test('older than two weeks shows a date', () => {
  expect(timeAgo('2026-09-01T09:00:00Z', now)).toBe('1 Sep')
})

test('older than two weeks uses the local calendar day, not UTC', () => {
  // Local midnight-ish Sep 2 — if the code used UTC getters this would read back as Sep 1 or later.
  const local = new Date(2026, 8, 2, 0, 30).toISOString()
  expect(timeAgo(local, now)).toBe('2 Sep')
})

test('future timestamps (clock skew) read as just now', () => {
  expect(timeAgo(ago(-120), now)).toBe('just now')
})

describe('date-only helpers', () => {
  const NOW = new Date(2026, 8, 26, 10, 0) // Sat 26 Sep 2026, local time

  test('parses a date-only string at local midnight', () => {
    expect(parseDate('2026-09-26').getDate()).toBe(26)
  })
  test('labels recent days relatively', () => {
    expect(shortDate('2026-09-26', NOW)).toBe('Today')
    expect(shortDate('2026-09-25', NOW)).toBe('Yesterday')
    expect(shortDate('2026-09-21', NOW)).toBe('Mon')
  })
  test('falls back to day + month, with the year only when it differs', () => {
    expect(shortDate('2026-09-18', NOW)).toBe('18 Sep')
    expect(shortDate('2025-12-31', NOW)).toBe('31 Dec 2025')
    expect(dayMonth('2026-09-23', NOW)).toBe('23 Sep')
  })
})

describe('archivedMonth', () => {
  const now = new Date('2026-09-26T12:00:00+08:00')
  it('shows the short month for this year', () => {
    expect(archivedMonth('2026-03-14T10:00:00Z', now)).toBe('Mar')
  })
  it('adds the year for earlier years', () => {
    expect(archivedMonth('2025-02-01T10:00:00Z', now)).toBe('Feb 2025')
  })
})
