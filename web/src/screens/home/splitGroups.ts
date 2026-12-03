import type { Schemas } from '../../lib/api'
import { moneyTone } from '../../lib/money'

const WEEK_MS = 7 * 86_400_000

/**
 * Open balances first (server order = last activity), then settled groups. Settled groups quiet for a
 * week fold into one row that opens in place (Splitwise hides them after 7 days). Folding a lone group
 * would trade one row for another, so it takes two.
 */
export function splitGroups(groups: Schemas['GroupSummary'][], now = Date.now()) {
  const settled = (g: Schemas['GroupSummary']) => moneyTone(g.my_net) === 'settled'
  const stale = groups.filter((g) => settled(g) && now - Date.parse(g.last_activity_at) > WEEK_MS)
  const folded = stale.length >= 2 ? stale : []
  const shown = [...groups.filter((g) => !settled(g)), ...groups.filter((g) => settled(g) && !folded.includes(g))]
  return { shown, folded }
}
