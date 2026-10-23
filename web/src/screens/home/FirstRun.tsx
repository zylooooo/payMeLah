import { useLocation } from 'wouter'
import { Card } from '../../components/Card'
import { StateView } from '../../components/StateView'
import { useMainButton } from '../../lib/telegram'

const STEPS = [
  ['Create a group', 'Trip, flat, makan kaki, whatever.'],
  ['Pick your group chat', 'We link it and pin an Open button there.'],
  ['Add expenses', 'We do the maths. You just tap Settle up.'],
] as const

export function FirstRun() {
  const [, navigate] = useLocation()
  useMainButton({ text: 'Create your first group', onClick: () => navigate('/groups/new') })
  return (
    <StateView
      image="waving_hand"
      title="Welcome to PayMeLah!"
      body="Split bills with your Telegram kakis. No sign-up, no ads, no daily limits."
      footnote="Got an invite link? Just tap it in Telegram and you'll land in the group."
    >
      <Card className="mt-6 w-full space-y-4 p-4 text-left">
        {STEPS.map(([title, sub], i) => (
          <div key={title} className="flex gap-3">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-brand font-display text-callout text-on-brand">
              {i + 1}
            </span>
            <div>
              <div className="text-body">{title}</div>
              <div className="text-footnote text-subtitle">{sub}</div>
            </div>
          </div>
        ))}
      </Card>
    </StateView>
  )
}
