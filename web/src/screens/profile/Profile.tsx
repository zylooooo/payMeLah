import {
  AltArrowRightIcon,
  ChatRoundLineIcon,
  GlobalIcon,
  HeartIcon,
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
import { Segmented } from '../../components/Segmented'
import { IconTile, Row } from '../../components/SettingsRow'
import { Sheet } from '../../components/Sheet'
import { Toggle } from '../../components/Toggle'
import { client, type Schemas, unwrap } from '../../lib/api'
import { loadError } from '../../lib/notFound'
import { qk } from '../../lib/queryKeys'
import { type Appearance, haptic, openLink, setAppearance, useAppearance, useBackButton } from '../../lib/telegram'
import { useMe } from '../home/queries'

const BOT_URL = `https://t.me/${import.meta.env.VITE_BOT_USERNAME}`

function ExtLink({ href, small, children }: { href: string; small?: boolean; children: ReactNode }) {
  return (
    <a
      href={href}
      className={`inline-flex min-h-6 items-center text-link ${small ? 'text-footnote' : 'text-body'}`}
      onClick={(e) => {
        e.preventDefault()
        openLink(href)
      }}
    >
      {children}
    </a>
  )
}

const CC_BY = 'https://creativecommons.org/licenses/by/4.0/'
const CREDITS = [
  {
    what: 'Icons',
    name: 'Solar by 480 Design',
    href: 'https://github.com/480-Design/Solar-Icon-Set',
    license: 'CC BY 4.0',
    licenseHref: CC_BY,
  },
  { what: '3D emoji', name: 'Microsoft Fluent Emoji', href: 'https://github.com/microsoft/fluentui-emoji', license: 'MIT' },
  { what: 'Exchange rates', name: 'Exchange Rate API', href: 'https://www.exchangerate-api.com' },
]

const APPEARANCE_OPTIONS: { value: Appearance; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
]

const chevron =<AltArrowRightIcon aria-hidden size={18} className="text-hint" />

/** Screen 26. */
export function Profile() {
  useBackButton('/')
  const me = useMe()
  const qc = useQueryClient()
  const simplifyId = useId()
  const [pickerOpen, setPickerOpen] = useState(false)
  const [aboutOpen, setAboutOpen] = useState(false)
  const appearance = useAppearance()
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

  const failed = loadError(me)
  if (failed) return <QueryErrorView error={failed} onRetry={() => void me.refetch()} subject="your profile" />
  if (!me.data) return <LoadingView />
  const u = me.data

  // While a save is in flight show the pending value; a failed save then reverts on its own.
  const pending = save.isPending ? save.variables : undefined
  const simplify = pending?.simplify_debts ?? u.simplify_debts
  const currency = pending?.preferred_currency ?? u.preferred_currency

  return (
    <Screen>
      <div className="flex flex-col gap-6">
        <Card>
          <div className="flex flex-col items-center gap-1.5 px-4 py-6 text-center">
            <Avatar name={u.display_name} id={u.id} size="lg" round />
            <h1 className="mt-2 max-w-full break-words font-display text-h2">{u.display_name}</h1>
            <p className="max-w-full text-callout wrap-anywhere text-subtitle">
              {u.username ? `@${u.username} · from your Telegram account` : 'From your Telegram account'}
            </p>
          </div>
        </Card>

        <section className="flex flex-col gap-2">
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
          <p className="px-4 text-footnote text-hint">Used when a group hasn’t picked its own setting.</p>
          {save.isError && (
            <p role="alert" className="px-4 text-footnote text-destructive">
              Couldn’t save that. Try again?
            </p>
          )}
        </section>

        <section className="flex flex-col gap-2">
          <SectionHeader>Appearance</SectionHeader>
          <Card className="p-3">
            <Segmented label="Appearance" options={APPEARANCE_OPTIONS} value={appearance} onChange={setAppearance} />
          </Card>
          <p className="px-4 text-footnote text-hint">Auto matches your Telegram theme. Saved on this device.</p>
        </section>

        <section className="flex flex-col gap-2">
          <SectionHeader>Prefer typing?</SectionHeader>
          <Card className="divide-y divide-separator">
            <Row icon={<ChatRoundLineIcon size={20} />} label="Open the chat bot" onClick={() => openLink(BOT_URL)} trailing={chevron} />
            {/* ponytail: no /help handler exists; an unknown start param falls through to the welcome message */}
            <Row
              icon={<InfoCircleIcon size={20} />}
              label="Commands & help"
              onClick={() => openLink(`${BOT_URL}?start=help`)}
              trailing={chevron}
            />
          </Card>
          <p className="px-4 text-footnote text-hint">Everything here also works with /addexpense, /balances and friends.</p>
        </section>

        <section className="flex flex-col gap-2">
          <Card>
            <Row icon={<HeartIcon size={20} />} label="About & credits" onClick={() => setAboutOpen(true)} trailing={chevron} />
          </Card>
          <p className="text-center text-footnote text-hint">PayMeLah v1.0 · made in SG</p>
        </section>
      </div>

      <Sheet open={aboutOpen} onOpenChange={setAboutOpen} title="About & credits">
        <Card className="divide-y divide-separator">
          {CREDITS.map((c) => (
            <div key={c.href} className="flex flex-col items-start gap-0.5 px-4 py-3">
              <span className="text-footnote text-subtitle">{c.what}</span>
              <ExtLink href={c.href}>{c.name}</ExtLink>
              {c.licenseHref ? (
                <ExtLink href={c.licenseHref} small>
                  {c.license}
                </ExtLink>
              ) : (
                c.license && <span className="text-footnote text-hint">{c.license}</span>
              )}
            </div>
          ))}
        </Card>
      </Sheet>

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
