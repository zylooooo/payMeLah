import { AltArrowRightIcon, CrownIcon, ShieldUserIcon } from '@solar-icons/react/linear'
import type { Schemas } from '../lib/api'
import { MEMBER_LABELS } from '../lib/expenseView'
import { Amount } from './Amount'
import { Avatar } from './Avatar'

type Member = Schemas['MemberOut']

export function RoleBadge({ role }: { role: Member['role'] }) {
  if (role === 'member') return null
  const owner = role === 'owner'
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-caption ${owner ? 'bg-brand-tint text-brand-text' : 'bg-sunken text-subtitle'}`}>
      {owner ? <CrownIcon aria-hidden size={14} /> : <ShieldUserIcon aria-hidden size={14} />}
      {owner ? 'Owner' : 'Admin'}
    </span>
  )
}

/** One Members row (Figma 19). A button only when the viewer can act on this member. */
export function MemberRow({ member, currency, onSelect }: { member: Member; currency: string; onSelect?: () => void }) {
  const handle = [member.username && `@${member.username}`, member.is_me && 'you'].filter(Boolean).join(' · ')
  const body = (
    <>
      <Avatar name={member.display_name} id={member.id} round />
      {/* A long balance drops under the name instead of squeezing it away. */}
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
        <span className="min-w-20 flex-1">
          <span className="flex flex-wrap items-center gap-x-2">
            <span className="truncate text-body">{member.display_name}</span>
            <RoleBadge role={member.role} />
          </span>
          {handle && <span className="block truncate text-footnote text-hint">{handle}</span>}
        </span>
        <span className="ml-auto">
          <Amount amount={member.balance} currency={currency} labels={MEMBER_LABELS} />
        </span>
      </span>
      {onSelect && <AltArrowRightIcon aria-hidden size={18} className="text-hint" />}
    </>
  )
  const cls = 'flex w-full items-center gap-3 px-4 py-3 text-left'
  return onSelect ? (
    <button type="button" data-testid="member-row" className={`hover-row ${cls}`} onClick={onSelect} aria-haspopup="dialog">
      {body}
    </button>
  ) : (
    <div data-testid="member-row" className={cls}>
      {body}
    </div>
  )
}
