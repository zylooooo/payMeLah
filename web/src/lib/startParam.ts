// Allow-list (spec §3.4). Anything else lands on Home; the server still enforces membership.
const START_PARAM = /^(?:g(\d+)(_bal)?|e(\d+)|p(\d+)|j(\d+)|n(\d+))$/

export function startParamToPath(p: string | undefined): string {
  const m = p ? START_PARAM.exec(p) : null
  if (!m) return '/'
  if (m[1]) return m[2] ? `/groups/${m[1]}/balances` : `/groups/${m[1]}`
  if (m[3]) return `/expenses/${m[3]}`
  if (m[4]) return `/payments/${m[4]}`
  if (m[6]) return `/groups/${m[6]}/expenses/new`
  return `/join/${m[5]}`
}
