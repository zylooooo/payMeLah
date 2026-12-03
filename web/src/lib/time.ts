// Fixed tables, not toLocaleDateString: ICU's "short" month varies by build ("Sep" vs "Sept").
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** "just now" · "5m ago" · "2h ago" · "yesterday" · "3d ago" · "last week" · "1 Sep" */
export function timeAgo(iso: string, now: Date = new Date()): string {
  const then = new Date(iso)
  const s = (now.getTime() - then.getTime()) / 1000
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  const days = Math.floor(s / 86400)
  if (days === 1) return 'yesterday'
  if (days < 7) return `${days}d ago`
  if (days < 14) return 'last week'
  return `${then.getDate()} ${MONTHS[then.getMonth()]}`
}

/** "26 Sep 15:04" (24h, local) — error-screen footnote stamp. */
export function stamp(d: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** "Thu, 26 Sep" (Home header) */
export function todayLabel(d: Date = new Date()): string {
  return `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`
}

/** Date-only ISO string ("2026-09-26") → local midnight. `new Date(iso)` would parse it as UTC. */
export function parseDate(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return new Date(y, m - 1, d)
}

/** Timestamp → the local calendar day as "2026-09-26" (en-CA formats dates that way). */
export const localDate = (iso: string): string => new Date(iso).toLocaleDateString('en-CA')

/** "23 Sep", or "31 Dec 2025" when the year differs from now's. */
export function dayMonth(iso: string, now: Date = new Date()): string {
  const d = parseDate(iso)
  const base = `${d.getDate()} ${MONTHS[d.getMonth()]}`
  return d.getFullYear() === now.getFullYear() ? base : `${base} ${d.getFullYear()}`
}

/** "Mar" this year, "Feb 2025" otherwise (screen 27 "archived Mar"). */
export function archivedMonth(iso: string, now: Date = new Date()): string {
  const d = new Date(iso)
  const m = MONTHS[d.getMonth()]
  return d.getFullYear() === now.getFullYear() ? m : `${m} ${d.getFullYear()}`
}

/** Feed label for a date-only field: Today, Yesterday, Mon…Sun within a week, else "18 Sep". */
export function shortDate(iso: string, now: Date = new Date()): string {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const d = parseDate(iso)
  const days = Math.round((today.getTime() - d.getTime()) / 86_400_000)
  if (days === 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days > 1 && days < 7) return DAYS[d.getDay()]
  return dayMonth(iso, now)
}

/** Consecutive items sharing a local calendar day, newest day first (the API already sorts). */
export function byDay<T extends { created_at: string }>(items: T[]): [string, T[]][] {
  const days: [string, T[]][] = []
  for (const item of items) {
    const day = localDate(item.created_at)
    if (days.at(-1)?.[0] === day) days.at(-1)![1].push(item)
    else days.push([day, [item]])
  }
  return days
}
