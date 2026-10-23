import { Switch } from '@base-ui/react/switch'
import { AltArrowRightIcon, GlobalIcon, LinkRoundIcon, TransferHorizontalIcon } from '@solar-icons/react/linear'
import { useMutation } from '@tanstack/react-query'
import { useId, useRef, useState } from 'react'
import { useLocation } from 'wouter'
import { Avatar } from '../../components/Avatar'
import { Card } from '../../components/Card'
import { CurrencyPicker } from '../../components/CurrencyPicker'
import { Screen } from '../../components/Screen'
import { SectionHeader } from '../../components/SectionHeader'
import { Sheet } from '../../components/Sheet'
import { client, unwrap } from '../../lib/api'
import { haptic, openLink, useBackButton, useMainButton } from '../../lib/telegram'
import { useMe } from '../home/queries'

/** Screen 24. Creates a pending group, then hands over to Telegram's chat picker (spec 3.5). */
export function CreateGroupScreen() {
  const [, navigate] = useLocation()
  useBackButton('/')
  const me = useMe()
  const ids = { name: useId(), description: useId(), simplify: useId() }
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [currency, setCurrency] = useState<string | null>(null)
  const [picking, setPicking] = useState(false) // CurrencyPicker is sheet content; this screen owns open state
  const [simplify, setSimplify] = useState<boolean | null>(null)
  const [error, setError] = useState<string | null>(null)
  const chosenCurrency = currency ?? me.data?.preferred_currency ?? 'SGD'
  const chosenSimplify = simplify ?? me.data?.simplify_debts ?? true
  const sent = useRef(false)

  const create = useMutation({
    mutationFn: () =>
      unwrap(
        client.POST('/api/groups/pending', {
          body: {
            name: name.trim(),
            description: description.trim() || undefined,
            default_currency: chosenCurrency,
            simplify_debts: chosenSimplify,
          },
        }),
      ),
    onSuccess: ({ startgroup_url }) => {
      haptic.notify('success')
      openLink(startgroup_url) // Telegram shows its chat picker; the bot finishes the group there
      navigate('/', { replace: true }) // Home refetches when the app is activated again
    },
    onError: (e) => {
      sent.current = false
      haptic.notify('error')
      setError(e.message)
    },
  })

  useMainButton({
    text: 'Create group',
    onClick: () => {
      if (sent.current) return // a double tap lands before isPending re-renders
      sent.current = true
      setError(null)
      create.mutate()
    },
    enabled: name.trim().length > 0,
    loading: create.isPending,
  })

  return (
    <Screen>
      <div className="flex justify-center">
        <Avatar name={name.trim() || '?'} id={0} />
      </div>

      <Card className="mt-4 divide-y divide-separator">
        <div className="px-4 py-3">
          <label htmlFor={ids.name} className="block text-footnote text-subtitle">Group name</label>
          <input
            id={ids.name}
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={255}
            autoComplete="off"
            placeholder="Bali Trip"
            className="mt-1 w-full bg-transparent text-body outline-none focus-visible:ring-2 ring-brand placeholder:text-hint"
          />
        </div>
        <div className="px-4 py-3">
          <label htmlFor={ids.description} className="block text-footnote text-subtitle">Description (optional)</label>
          <textarea
            id={ids.description}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={1000}
            rows={2}
            className="mt-1 w-full resize-none bg-transparent text-body outline-none focus-visible:ring-2 ring-brand"
          />
        </div>
      </Card>

      <SectionHeader>Money</SectionHeader>
      <Card className="divide-y divide-separator">
        <button
          type="button"
          onClick={() => setPicking(true)}
          aria-haspopup="dialog"
          className="flex min-h-13 w-full items-center gap-3 px-4 py-3 text-left"
        >
          <span aria-hidden className="grid size-8 place-items-center rounded-lg bg-brand-tint text-brand-text">
            <GlobalIcon size={20} />
          </span>
          <span className="flex-1 text-body">Default currency</span>
          <span className="text-body text-hint">{chosenCurrency}</span>
          <AltArrowRightIcon aria-hidden size={18} className="text-hint" />
        </button>
        <div className="flex items-center gap-3 px-4 py-3">
          <span aria-hidden className="grid size-8 place-items-center rounded-lg bg-brand-tint text-brand-text">
            <TransferHorizontalIcon size={20} />
          </span>
          <span id={ids.simplify} className="flex-1 text-body">Simplify debts</span>
          <Switch.Root
            aria-labelledby={ids.simplify}
            checked={chosenSimplify}
            onCheckedChange={setSimplify}
            className="relative h-8 w-13 rounded-full bg-sunken transition-colors focus-visible:ring-2 ring-brand data-[checked]:bg-brand"
          >
            <Switch.Thumb className="block size-7 translate-x-0.5 rounded-full bg-white shadow transition-transform data-[checked]:translate-x-5.5" />
          </Switch.Root>
        </div>
      </Card>
      <p className="mt-2 px-1 text-footnote text-hint">Simplify debts: fewer payments to settle, same totals. You can change it later.</p>

      <p className="mt-4 flex items-center gap-2 rounded-2xl bg-brand-tint px-4 py-3 text-callout text-brand-text">
        <LinkRoundIcon aria-hidden size={20} className="shrink-0" />
        Next, pick the Telegram group chat to link it to.
      </p>
      {error && (
        <p role="alert" className="mt-3 px-1 text-footnote text-destructive">
          Couldn’t create the group: {error}
        </p>
      )}
      <Sheet open={picking} onOpenChange={setPicking} title="Currency">
        <CurrencyPicker
          value={chosenCurrency}
          onPick={(code) => {
            setCurrency(code)
            setPicking(false)
          }}
        />
      </Sheet>
    </Screen>
  )
}
