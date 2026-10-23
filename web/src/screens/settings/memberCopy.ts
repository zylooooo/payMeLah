import type { Schemas } from '../../lib/api'
import { MEMBER_LABELS, firstName } from '../../lib/expenseView'
import { formatMoney, moneyTone } from '../../lib/money'

export const isSettled = (amount: string) => moneyTone(amount) === 'settled'

/** "@meiling · owes S$30.00 in this group" (screen 20). */
export function memberSubline(username: string | null | undefined, amount: string, currency: string): string {
  const tone = moneyTone(amount)
  const money = tone === 'settled' ? 'settled up' : `${MEMBER_LABELS[tone]} ${formatMoney(amount, currency)} in this group`
  return username ? `@${username} · ${money}` : money
}

export function removeHint(member: Schemas['UserRef'], amount: string, currency: string): string {
  const tone = moneyTone(amount)
  if (tone === 'settled') return 'They can rejoin later with the invite link.'
  const who = firstName(member)
  const money = formatMoney(amount, currency)
  return tone === 'owe'
    ? `Can’t yet: ${who} still owes ${money}. Settle first.`
    : `Can’t yet: ${who} is still owed ${money}. Settle first.`
}

/** Screen 21. The counterparty isn't named: with simplified debts there can be several. */
export function leaveBlockedCopy(amount: string, currency: string, groupName: string) {
  const money = formatMoney(amount, currency)
  return moneyTone(amount) === 'owe'
    ? {
        owe: true,
        body: `You still owe ${money} in ${groupName}. Clear it before leaving so nobody’s left hanging.`,
        chip: `You owe ${money}`,
        action: `Settle up ${money}`,
      }
    : {
        owe: false,
        body: `You’re still owed ${money} in ${groupName}. Collect it before leaving so nobody’s left hanging.`,
        chip: `You’re owed ${money}`,
        action: 'See balances',
      }
}

export const shareUrl = (link: string) =>
  `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent('Split bills with me on PayMeLah')}`
