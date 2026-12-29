import { AltArrowRightIcon, GlobalIcon, LinkRoundIcon, TransferHorizontalIcon } from '@solar-icons/react/linear'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState } from 'react'
import { useLocation } from 'wouter'
import { Avatar } from '../../components/Avatar'
import { Card } from '../../components/Card'
import { CurrencyPicker } from '../../components/CurrencyPicker'
import { InlineAlert } from '../../components/InlineAlert'
import { Screen } from '../../components/Screen'
import { SectionHeader } from '../../components/SectionHeader'
import { Sheet } from '../../components/Sheet'
import { Toggle } from '../../components/Toggle'
import { client, unwrap } from '../../lib/api'
import { haptic, openLink, requestChat, supportsRequestChat, useBackButton, useMainButton } from '../../lib/telegram'
import { useMe } from '../home/queries'

const POLL_MS = 1000
const POLL_TRIES = 15 // ~15 s for the bot to process chat_shared before falling back

type Pending = { token: string; startgroup_url: string; chat_button_id: string | null }

/**
 * Wait for the bot to finish the pick. Undefined if it never reported back in time; 'gone' if the
 * server forgot the token (expired or restarted). Network blips are retried, never shown: the bot
 * may already have created the group, and "try again" would make a second one.
 */
async function waitForBot(token: string) {
  for (let i = 0; i < POLL_TRIES; i++) {
    const { data, response } = await client
      .GET('/api/groups/pending/{token}', { params: { path: { token } } })
      .catch(() => ({ data: undefined, response: undefined }))
    if (response?.status === 404) return 'gone' as const
    if (data && data.status !== 'pending' && data.status !== 'working') return data
    await new Promise((done) => setTimeout(done, POLL_MS))
  }
  return undefined
}

/**
 * Screen 24. Creates a pending group, then lets the user pick the chat (spec 3.5):
 * Telegram's chat picker over the Mini App (requestChat, Bot API 9.6) when the client has it,
 * else the startgroup link. startgroup is also the fallback when the bot isn't in the picked chat:
 * Telegram only sends /start to a bot it is adding, so it can't finish chats the bot is already in.
 */
export function CreateGroupScreen() {
  const [, navigate] = useLocation()
  const qc = useQueryClient()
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
  const here = useRef(true) // the picker + poll can outlive this screen if the user goes Back
  useEffect(() => {
    here.current = true
    return () => {
      here.current = false
    }
  }, [])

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
    onSuccess: async ({ token, startgroup_url, chat_button_id }: Pending) => {
      const viaStartgroup = () => {
        haptic.notify('success')
        openLink(startgroup_url) // Telegram's add-bot picker; the bot finishes the group there
        navigate('/', { replace: true }) // Home refetches when the app is activated again
      }
      if (!chat_button_id || !supportsRequestChat()) return viaStartgroup()

      const picked = await requestChat(chat_button_id)
      if (!here.current) return
      if (!picked.ok) {
        // Dismissed (Telegram's dialogs report USER_DECLINED): stay on the form, Create works again.
        if (!picked.error || /declin|cancel/i.test(picked.error)) {
          sent.current = false
          return
        }
        return viaStartgroup() // picker unsupported/broken/silent
      }
      const result = await waitForBot(token)
      if (!here.current) return
      if (result === 'gone') {
        await qc.invalidateQueries()
        navigate('/', { replace: true }) // created or expired: Home shows which
      } else if (result?.status === 'created' && result.group_id != null) {
        haptic.notify('success')
        await qc.invalidateQueries()
        navigate(`/groups/${result.group_id}`, { replace: true })
      } else if (result?.status === 'failed') {
        throw new Error('something went wrong linking that chat. Please try again.')
      } else {
        viaStartgroup() // bot isn't in that chat (or never heard back): add it the old way
      }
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
      <h1 className="mb-3 px-1 font-display text-h2">New group</h1>
      <div className="flex justify-center">
        <Avatar name={name.trim() || '?'} id={0} size="xl" />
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
            className="mt-1 min-h-6 w-full bg-transparent text-body outline-none focus-visible:ring-2 ring-focus placeholder:text-hint"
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
            className="mt-1 w-full resize-none bg-transparent text-body outline-none focus-visible:ring-2 ring-focus"
          />
        </div>
      </Card>

      <SectionHeader className="mt-6 mb-2">Money</SectionHeader>
      <Card className="divide-y divide-separator">
        <button
          type="button"
          onClick={() => setPicking(true)}
          aria-haspopup="dialog"
          className="hover-row flex min-h-13 w-full items-center gap-3 px-4 py-3 text-left"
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
          <Toggle aria-labelledby={ids.simplify} checked={chosenSimplify} onCheckedChange={setSimplify} />
        </div>
      </Card>
      <p className="mt-2 px-1 text-footnote text-hint">Simplify debts: fewer payments to settle, same totals. You can change it later.</p>

      <p className="mt-4 flex items-center gap-2 rounded-2xl bg-brand-tint px-4 py-3 text-callout text-brand-text">
        <LinkRoundIcon aria-hidden size={20} className="shrink-0" />
        Next, pick the Telegram group chat to link it to.
      </p>
      {error && <InlineAlert className="mt-3">Couldn’t create the group: {error}</InlineAlert>}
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
