import {
  AltArrowRightIcon,
  ChatRoundLineIcon,
  GlobalIcon,
  InfoCircleIcon,
  TransferHorizontalIcon,
} from '@solar-icons/react/linear'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { type ReactNode, useId, useState } from 'react'
import { Avatar } from '../../components/Avatar'
import { Card } from '../../components/Card'
import { CurrencyPicker } from '../../components/CurrencyPicker'
import { LoadingView } from '../../components/LoadingView'
import { QueryErrorView } from '../../components/QueryErrorView'
import { Screen } from '../../components/Screen'
import { SectionHeader } from '../../components/SectionHeader'
import { IconTile, Row } from '../../components/SettingsRow'
import { Sheet } from '../../components/Sheet'
import { Toggle } from '../../components/Toggle'
import { client, type Schemas, unwrap } from '../../lib/api'
import { qk } from '../../lib/queryKeys'
import { haptic, openLink, useBackButton } from '../../lib/telegram'
import { useMe } from '../home/queries'

const BOT_URL = `https://t.me/${import.meta.env.VITE_BOT_USERNAME}`

function ExtLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      className="underline decoration-dotted underline-offset-2"
      onClick={(e) => {
        e.preventDefault()
        openLink(href)
      }}
    >
      {children}
    </a>
  )
}

const chevron = <AltArrowRightIcon aria-hidden size={18} className="text-hint" />

/** Screen 26. */
export function Profile() {
  useBackButton('/')
  const me = useMe()
  const qc = useQueryClient()
  const simplifyId = useId()
  const [pickerOpen, setPickerOpen] = useState(false)
  const save = useMutation({
    mutationFn: (body: Schemas['MeUpdate']) => unwrap(client.PATCH('/api/me', { body })),
    onSuccess: (updated) => {
      qc.setQueryData(qk.me, updated)
      // ponytail: preferences change the default of every balance view; refetching all is cheap at this size
      void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'me' })
      haptic.notify('success')
    },
    onError: () => haptic.notify('error'),
  })

  if (me.isPending) return <LoadingView />
  if (me.isError) return <QueryErrorView error={me.error} onRetry={() => void me.refetch()} subject="your profile" />
  const u = me.data

  // While a save is in flight show the pending value; a failed save then reverts on its own.
  const pending = save.isPending ? save.variables : undefined
  const simplify = pending?.simplify_debts ?? u.simplify_debts
  const currency = pending?.preferred_currency ?? u.preferred_currency

  return (
    <Screen>
      <div className="flex flex-col gap-4">
        <Card>
          <div className="flex flex-col items-center gap-1.5 px-4 py-6 text-center">
            <Avatar name={u.display_name} id={u.id} size="lg" round />
            <h1 className="mt-2 max-w-full break-words font-display text-h2">{u.display_name}</h1>
            <p className="text-callout text-subtitle">
              {u.username ? `@${u.username} · from your Telegram account` : 'From your Telegram account'}
            </p>
          </div>
        </Card>

        <SectionHeader>Preferences</SectionHeader>
        <Card className="divide-y divide-separator">
          <Row
            icon={<GlobalIcon size={20} />}
            label="Preferred currency"
            onClick={() => setPickerOpen(true)}
            disabled={save.isPending}
            trailing={
              <>
                <span className="text-body text-hint">{currency}</span>
                {chevron}
              </>
            }
          />
          <label className="flex min-h-13 items-center gap-3 px-4 py-3">
            <IconTile>
              <TransferHorizontalIcon size={20} />
            </IconTile>
            <span id={simplifyId} className="flex-1 text-body">
              Simplify debts by default
            </span>
            <Toggle
              aria-labelledby={simplifyId}
              checked={simplify}
              disabled={save.isPending}
              onCheckedChange={(checked) => save.mutate({ simplify_debts: checked })}
            />
          </label>
        </Card>
        <p className="-mt-2 px-4 text-footnote text-hint">Used when a group hasn’t picked its own setting.</p>
        {save.isError && (
          <p role="alert" className="-mt-2 px-4 text-footnote text-destructive">
            Couldn’t save that. Try again?
          </p>
        )}

        <SectionHeader>Prefer typing?</SectionHeader>
        <Card className="divide-y divide-separator">
          <Row icon={<ChatRoundLineIcon size={20} />} label="Open the chat bot" onClick={() => openLink(BOT_URL)} trailing={chevron} />
          {/* ponytail: no /help handler exists; an unknown start param falls through to the welcome message */}
          <Row icon={<InfoCircleIcon size={20} />} label="Commands & help" onClick={() => openLink(`${BOT_URL}?start=help`)} trailing={chevron} />
        </Card>
        <p className="-mt-2 px-4 text-footnote text-hint">
          Everything here also works with /addexpense, /balances and friends.
        </p>

        <footer className="px-6 text-center text-caption text-hint">
          Icons: <ExtLink href="https://github.com/480-Design/Solar-Icon-Set">Solar by 480 Design</ExtLink>{' '}
          (<ExtLink href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</ExtLink>) · 3D emoji:{' '}
          <ExtLink href="https://github.com/microsoft/fluentui-emoji">Microsoft Fluent Emoji</ExtLink> (MIT) · Rates by{' '}
          <ExtLink href="https://www.exchangerate-api.com">Exchange Rate API</ExtLink>
          <br />
          PayMeLah v1.0 · made in SG
        </footer>
      </div>

      <Sheet open={pickerOpen} onOpenChange={setPickerOpen} title="Currency">
        <CurrencyPicker
          value={currency}
          onPick={(code) => {
            setPickerOpen(false)
            if (code !== u.preferred_currency) save.mutate({ preferred_currency: code })
          }}
        />
      </Sheet>
    </Screen>
  )
}
