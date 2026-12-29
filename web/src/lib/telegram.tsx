/* oxlint-disable react/only-export-components -- this file intentionally bundles the Telegram SDK contract (hooks, helpers and the BottomBarStandIn component); Fast Refresh falling back to a full reload is acceptable here. */
import { type JSX, useEffect, useRef, useSyncExternalStore } from 'react'
import { useLocation } from 'wouter'
import { markBack } from './motion'
import {
  backButton,
  closingBehavior,
  emitEvent,
  hapticFeedback,
  init,
  isTMA,
  mainButton,
  miniApp,
  mockTelegramEnv,
  on,
  openLink as sdkOpenLink,
  openTelegramLink,
  popup,
  retrieveLaunchParams,
  retrieveRawInitData,
  secondaryButton,
  swipeBehavior,
  themeParams,
  viewport,
} from '@tma.js/sdk-react'
// Raw bridge call: the SDK's postEvent refuses methods it doesn't know (requestChat is newer than it).
import { postEvent as rawPostEvent } from '@tma.js/bridge'

declare global {
  interface Window {
    __PML_THEME__?: 'light' | 'dark'
    __PML_INIT_DATA__?: string
    __PML_START_PARAM__?: string
    __PML_TG_VERSION__?: string // Playwright: pretend to be this Telegram client version
    __PML_REQUEST_CHAT__?: 'sent' | 'cancelled' | 'error' // Playwright: the mock chat picker's outcome
  }
}

export type BottomButtonSpec = { text: string; onClick: () => void; enabled?: boolean; loading?: boolean }

/** Browser dev (`npm run dev:mock`), Vitest and Playwright. Never true in a production build. */
export const isMockEnv = (): boolean =>
  import.meta.env.VITE_TG_MOCK === '1' || import.meta.env.MODE === 'test'

// Figma Telegram reference themes (Foundations variables, light 15:2 / dark 28:2562), with hint, subtitle,
// link and destructive moved to reach 4.5:1.
const THEMES = {
  light: {
    bg_color: '#ffffff', secondary_bg_color: '#f1f1f4', section_bg_color: '#ffffff',
    header_bg_color: '#ffffff', text_color: '#0f0f0f', hint_color: '#63686c',
    subtitle_text_color: '#63686c', link_color: '#1b6aa8', section_separator_color: '#e4e4e8',
    destructive_text_color: '#c62828', button_color: '#2481cc', button_text_color: '#ffffff',
  },
  dark: {
    bg_color: '#212121', secondary_bg_color: '#181818', section_bg_color: '#2a2a2a',
    header_bg_color: '#212121', text_color: '#ffffff', hint_color: '#9a9a9a',
    subtitle_text_color: '#aaaaaa', link_color: '#62bcf9', section_separator_color: '#353535',
    destructive_text_color: '#ff7a7a', button_color: '#62bcf9', button_text_color: '#ffffff',
  },
} as const

export type Appearance = 'auto' | 'light' | 'dark'
const APPEARANCE_KEY = 'pml-appearance'
const appearanceListeners = new Set<() => void>()
let appearance: Appearance = readAppearance()
let applyTheme = () => {} // assigned by initTelegram

function readAppearance(): Appearance {
  try {
    const v = localStorage.getItem(APPEARANCE_KEY)
    return v === 'light' || v === 'dark' ? v : 'auto'
  } catch {
    return 'auto'
  }
}

/** Profile → Appearance. "auto" follows the Telegram theme; light/dark override it on this device. */
// ponytail: per-device localStorage; move to Telegram CloudStorage if users want it synced across devices
export function setAppearance(next: Appearance): void {
  appearance = next
  try {
    localStorage.setItem(APPEARANCE_KEY, next)
  } catch {
    /* private mode: applies for this session only */
  }
  applyTheme()
  appearanceListeners.forEach((fn) => fn())
}

export function useAppearance(): Appearance {
  return useSyncExternalStore(
    (fn) => {
      appearanceListeners.add(fn)
      return () => appearanceListeners.delete(fn)
    },
    () => appearance,
  )
}

type ThemeColor = `#${string}` | 'bg_color' | 'secondary_bg_color'
function paint(set: { (c: ThemeColor): void; isAvailable(): boolean }, color: ThemeColor): void {
  try {
    if (set.isAvailable()) set(color)
  } catch {
    /* older clients reject some theme keys; cosmetic only */
  }
}

function installMock(): void {
  const theme = THEMES[window.__PML_THEME__ ?? 'light'] // Playwright pins Telegram's theme via __PML_THEME__
  const signed = window.__PML_INIT_DATA__ ?? import.meta.env.VITE_MOCK_INIT_DATA
  const unsigned = new URLSearchParams([
    ['user', JSON.stringify({ id: 1001, first_name: 'Ash', username: 'ash' })],
    ['auth_date', String(Math.floor(Date.now() / 1000))],
    ['hash', ''],
    ['signature', ''],
  ])
  const noInsets = { top: 0, bottom: 0, left: 0, right: 0 }
  mockTelegramEnv({
    launchParams: {
      tgWebAppThemeParams: theme,
      tgWebAppData: signed ? new URLSearchParams(signed) : unsigned,
      tgWebAppStartParam: window.__PML_START_PARAM__,
      tgWebAppVersion: window.__PML_TG_VERSION__ ?? '8.0',
      tgWebAppPlatform: 'tdesktop',
    },
    onEvent(e) {
      if (e.name === 'web_app_request_theme') return emitEvent('theme_changed', { theme_params: theme })
      if (e.name === 'web_app_request_viewport')
        return emitEvent('viewport_changed', {
          height: window.innerHeight, width: window.innerWidth, is_expanded: true, is_state_stable: true,
        })
      if (e.name === 'web_app_request_safe_area') return emitEvent('safe_area_changed', noInsets)
      if ((e.name as string) === 'web_app_request_chat') {
        ;(window as unknown as { __chatRequests?: unknown[] }).__chatRequests = [
          ...((window as unknown as { __chatRequests?: unknown[] }).__chatRequests ?? []),
          (e as unknown as { params: unknown }).params,
        ]
        const outcome = window.__PML_REQUEST_CHAT__ ?? 'sent'
        return outcome === 'sent'
          ? emitEvent('requested_chat_sent', undefined)
          : emitEvent('requested_chat_failed', { error: outcome === 'cancelled' ? 'USER_DECLINED' : 'UNKNOWN_ERROR' })
      }
      // Room for the mock header bar below, like Telegram's own header in fullscreen.
      if (e.name === 'web_app_request_content_safe_area') return emitEvent('content_safe_area_changed', { ...noInsets, top: MOCK_HEADER_PX })
    },
  })
}

const MOCK_HEADER_PX = 44

export function initTelegram(): 'telegram' | 'mock' | 'outside' {
  const mock = isMockEnv()
  if (mock) installMock()
  else if (!isTMA()) return 'outside'
  // Telegram Web's set_custom_style would inject an inline <style> that our CSP
  // (style-src 'self', spec §6.7) blocks; opt out instead of loosening the CSP.
  init({ acceptCustomStyles: false })
  getRawInitData() // keep this launch's login before navigation drops it from the URL
  themeParams.mount()
  miniApp.mount() // after themeParams
  themeParams.bindCssVars() // --tg-theme-*-color
  backButton.mount()
  mainButton.mount()
  closingBehavior.mount()
  mainButton.setParams({ bgColor: '#ffb059', textColor: '#4a2600' }) // brand MainButton
  const secondary = secondaryButton.mount.isAvailable()
  if (secondary) secondaryButton.mount()
  void viewport.mount().then(() => viewport.bindCssVars()) // --tg-viewport-{stable-height,safe-area-inset-*,content-safe-area-inset-*}
  if (swipeBehavior.mount.isAvailable()) {
    swipeBehavior.mount()
    swipeBehavior.disableVertical() // swipe-to-close fights scrolling
  }
  applyTheme = () => {
    const root = document.documentElement
    const dark = appearance === 'auto' ? miniApp.isDark() : appearance === 'dark'
    root.dataset.theme = dark ? 'dark' : 'light'
    // tokens.css swaps in a fixed palette over Telegram's --tg-theme-* vars when the user forces one.
    if (appearance === 'auto') delete root.dataset.appearance
    else root.dataset.appearance = appearance
    // Telegram's own header, overscroll area and bottom bar follow suit, so the app never looks half-themed.
    const forced = appearance === 'auto' ? null : THEMES[appearance]
    paint(miniApp.setHeaderColor, forced?.secondary_bg_color ?? 'secondary_bg_color')
    paint(miniApp.setBgColor, forced?.secondary_bg_color ?? 'secondary_bg_color')
    paint(miniApp.setBottomBarColor, forced?.bg_color ?? 'bg_color')
    if (secondary) {
      secondaryButton.setParams({ bgColor: dark ? '#3b2c1a' : '#fff4e6', textColor: dark ? '#ffb059' : '#a85a00' })
    }
  }
  applyTheme()
  miniApp.isDark.sub(applyTheme)
  miniApp.ready()
  return mock ? 'mock' : 'telegram'
}

let rawInitData: string | undefined

/**
 * The first login read is kept for the life of the page. Once the URL loses it, the SDK falls back
 * to the browser's navigation record, which can hold an old, expired login.
 */
export function getRawInitData(): string | undefined {
  try {
    return (rawInitData ||= retrieveRawInitData() || undefined)
  } catch {
    return undefined
  }
}

export function getStartParam(): string | undefined {
  try {
    return retrieveLaunchParams().tgWebAppStartParam
  } catch {
    return undefined
  }
}

/** Telegram fires `visibility_changed` when the Mini App returns to the foreground. */
export function onActivated(fn: () => void): void {
  if (!isMockEnv()) on('visibility_changed', ({ is_visible }) => is_visible && fn())
}

// ---- Bottom bar: native buttons in Telegram, DOM stand-ins in the mock env ----

type BarButton = Required<Omit<BottomButtonSpec, 'onClick'>> & { onClick: () => void }
type BarState = { main: BarButton | null; secondary: BarButton | null; back: (() => void) | null }
let bar: BarState = { main: null, secondary: null, back: null }
const listeners = new Set<() => void>()
function setBar(patch: Partial<BarState>) {
  bar = { ...bar, ...patch }
  listeners.forEach((l) => l())
}
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

type Native = (p: { text: string; enabled: boolean; loading: boolean }, fire: () => void) => () => void

const nativeMain: Native = ({ text, enabled, loading }, fire) => {
  mainButton.setParams({ text, isVisible: true, isEnabled: enabled && !loading, isLoaderVisible: loading })
  const off = mainButton.onClick(fire)
  return () => {
    off()
    mainButton.setParams({ isVisible: false, isLoaderVisible: false })
  }
}

const nativeSecondary: Native = ({ text, enabled, loading }, fire) => {
  if (!secondaryButton.isMounted()) return () => {} // Bot API < 7.10: no secondary button, Undo is simply absent
  secondaryButton.setParams({
    text, isVisible: true, isEnabled: enabled && !loading, isLoaderVisible: loading, position: 'left',
  })
  const off = secondaryButton.onClick(fire)
  return () => {
    off()
    secondaryButton.setParams({ isVisible: false, isLoaderVisible: false })
  }
}

// ponytail: one owner per button (last mounted screen wins); add a stack if screens ever nest.
function useBottomButton(slot: 'main' | 'secondary', spec: BottomButtonSpec | null, native: Native): void {
  const latest = useRef(spec?.onClick)
  useEffect(() => {
    latest.current = spec?.onClick
  })
  const visible = spec !== null
  const text = spec?.text ?? ''
  const enabled = spec?.enabled ?? true
  const loading = spec?.loading ?? false
  useEffect(() => {
    if (!visible) return
    const fire = () => latest.current?.()
    if (isMockEnv()) {
      const button = { text, enabled, loading, onClick: fire }
      setBar(slot === 'main' ? { main: button } : { secondary: button })
      return () => setBar(slot === 'main' ? { main: null } : { secondary: null })
    }
    return native({ text, enabled, loading }, fire)
  }, [slot, native, visible, text, enabled, loading])
}

export const useMainButton = (spec: BottomButtonSpec | null): void => useBottomButton('main', spec, nativeMain)
/** Telegram's SecondaryButton (Bot API 7.10), shown left of the MainButton. */
export const useSecondaryButton = (spec: BottomButtonSpec | null): void =>
  useBottomButton('secondary', spec, nativeSecondary)

// Back has one handler: it closes the newest open layer (a sheet), else runs the screen's way up.
const layers: (() => void)[] = []
let screenBack: (() => void) | null = null
let offNativeBack: (() => void) | null = null

function pressBack() {
  const close = layers[layers.length - 1] ?? screenBack // no .at(): older WebViews lack it
  close?.()
}

/** Shows Back while anything wants it. The native handler is registered only when it first appears. */
function syncBack() {
  const wanted = layers.length > 0 || screenBack !== null
  if (isMockEnv()) return setBar({ back: wanted ? pressBack : null })
  if (wanted === (offNativeBack !== null)) return
  if (wanted) {
    backButton.show()
    offNativeBack = backButton.onClick(pressBack)
  } else {
    offNativeBack?.()
    offNativeBack = null
    backButton.hide()
  }
}

/** While `active`, Back calls the newest layer's `close` and does not navigate. */
export function useBackLayer(active: boolean, close: () => void): void {
  const latest = useRef(close)
  useEffect(() => {
    latest.current = close
  })
  useEffect(() => {
    if (!active) return
    const layer = () => latest.current()
    layers.push(layer)
    syncBack()
    return () => {
      layers.splice(layers.indexOf(layer), 1)
      syncBack()
    }
  }, [active])
}

/**
 * `to` = this screen's parent path. Back always goes up one level, even after a deep link.
 * With `mayLeave`, it goes only if that resolves true.
 */
export function useBackButton(to: string | null, mayLeave?: () => Promise<boolean>): void {
  const [, navigate] = useLocation()
  const latest = useRef(mayLeave)
  useEffect(() => {
    latest.current = mayLeave
  })
  useEffect(() => {
    if (to === null) return
    let asking = false // presses are ignored while the question is open, and after a yes
    let gone = false // a save can finish behind the popup: then this screen's Back is void
    const leave = () => {
      markBack()
      navigate(to, { replace: true })
    }
    const go = () => {
      if (asking) return
      const ask = latest.current
      if (!ask) return leave()
      asking = true
      void ask().then(
        (ok) => {
          if (ok && !gone) leave()
          else asking = false
        },
        () => {
          asking = false // a failed question means stay; the next press asks again
        },
      )
    }
    screenBack = go
    syncBack()
    return () => {
      gone = true
      if (screenBack === go) screenBack = null
      syncBack()
    }
  }, [to, navigate])
}

const BAR_SLOTS = [
  { slot: 'secondary', tone: 'bg-brand-tint text-brand-text' },
  { slot: 'main', tone: 'bg-brand text-on-brand' },
] as const

const keepFocus = (e: { preventDefault: () => void }) => e.preventDefault()

export function BottomBarStandIn(): JSX.Element | null {
  const s = useSyncExternalStore(subscribe, () => bar)
  if (!isMockEnv()) return null
  return (
    <>
      {/* Telegram's buttons sit outside the page, so pressing a stand-in mustn't move focus to it. */}
      <div onMouseDown={keepFocus} className="fixed inset-x-0 top-0 z-50 [view-transition-name:pml-header] flex h-11 items-center border-b border-separator bg-bg-secondary/90 px-2 backdrop-blur">
        {s.back && (
          <button type="button" data-testid="back-button" onClick={s.back} className="flex min-h-11 items-center rounded-lg px-2 text-body text-link underline-offset-2 hover:underline">
            ‹ Back
          </button>
        )}
      </div>
      {(s.main || s.secondary) && (
        <div onMouseDown={keepFocus} className="fixed inset-x-0 bottom-0 z-50 flex gap-2 bg-bg p-2 [view-transition-name:pml-bar] pb-[max(0.5rem,env(safe-area-inset-bottom))]">
          {BAR_SLOTS.map(({ slot, tone }) => {
            const spec = s[slot]
            return (
              spec && (
                <button
                  key={slot}
                  type="button"
                  data-testid={`${slot}-button`}
                  disabled={!spec.enabled || spec.loading}
                  aria-busy={spec.loading}
                  onClick={spec.onClick}
                  className={`hover-fill pressable h-12 flex-1 rounded-xl font-display text-button disabled:opacity-50 ${tone}`}
                >
                  {spec.loading ? '…' : spec.text}
                </button>
              )
            )
          })}
        </div>
      )}
    </>
  )
}

export const haptic = {
  impact(style: 'light' | 'medium' | 'heavy' = 'light') {
    if (!isMockEnv() && hapticFeedback.impactOccurred.isAvailable()) hapticFeedback.impactOccurred(style)
  },
  notify(type: 'success' | 'error' | 'warning') {
    if (!isMockEnv() && hapticFeedback.notificationOccurred.isAvailable()) hapticFeedback.notificationOccurred(type)
  },
  selection() {
    if (!isMockEnv() && hapticFeedback.selectionChanged.isAvailable()) hapticFeedback.selectionChanged()
  },
}

/** True when this Telegram client has WebApp.requestChat (Bot API 9.6+). */
export function supportsRequestChat(): boolean {
  try {
    const [major, minor] = String(retrieveLaunchParams().tgWebAppVersion).split('.').map(Number)
    return major > 9 || (major === 9 && (minor ?? 0) >= 6)
  } catch {
    return false
  }
}

export type RequestChatResult = { ok: true } | { ok: false; error?: string }

/**
 * WebApp.requestChat (Bot API 9.6): Telegram's chat picker over the Mini App. `ok` means the
 * pick was sent to the bot as a chat_shared message; the bot does the rest. Mirrors the official
 * telegram-web-app.js (web_app_request_chat → requested_chat_sent | requested_chat_failed).
 */
export function requestChat(buttonId: string, timeoutMs = 120_000): Promise<RequestChatResult> {
  return new Promise((resolve) => {
    const listen = on as unknown as (event: string, fn: (payload: unknown) => void) => () => void
    const finish = (result: RequestChatResult) => {
      clearTimeout(timer)
      offs.forEach((off) => off())
      resolve(result)
    }
    // A client that claims 9.6 but ignores the call would otherwise leave Create spinning forever.
    const timer = setTimeout(() => finish({ ok: false, error: 'TIMEOUT' }), timeoutMs)
    const offs = [
      listen('requested_chat_sent', () => finish({ ok: true })),
      listen('requested_chat_failed', (p) => finish({ ok: false, error: (p as { error?: string } | undefined)?.error })),
    ]
    try {
      ;(rawPostEvent as unknown as (method: string, params: object) => void)('web_app_request_chat', { req_id: buttonId })
    } catch (e) {
      finish({ ok: false, error: String(e) })
    }
  })
}

export function openLink(url: string): void {
  if (isMockEnv()) window.open(url, '_blank', 'noopener')
  else if (url.startsWith('https://t.me/')) openTelegramLink(url)
  else sdkOpenLink(url)
}

/** Closes the Mini App. Mock env: marks the root for Playwright instead. */
export function closeApp(): void {
  if (isMockEnv()) document.documentElement.dataset.closed = 'true'
  else if (miniApp.close.isAvailable()) miniApp.close()
}

/** While `enabled` (a dirty form), Telegram asks before closing the Mini App. Mounted in initTelegram. */
export function useClosingConfirmation(enabled: boolean): void {
  useEffect(() => {
    const set = (on: boolean) => {
      if (isMockEnv()) {
        document.documentElement.dataset.closingConfirmation = String(on) // for Playwright
        return
      }
      if (!closingBehavior.isMounted()) return // outside Telegram / old client
      if (on) closingBehavior.enableConfirmation()
      else closingBehavior.disableConfirmation()
    }
    set(enabled)
    return () => set(false)
  }, [enabled])
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

/** Native confirm (Telegram limits: title/button ≤ 64, message ≤ 256). Resolves true on confirm. */
export async function confirmPopup(o: {
  title?: string
  message: string
  confirm: string
  destructive?: boolean
}): Promise<boolean> {
  const title = o.title ? clip(o.title, 64) : undefined
  const message = clip(o.message, 256)
  if (isMockEnv()) return window.confirm(title ? `${title}\n\n${message}` : message)
  try {
    const id = await popup.show({
      title,
      message,
      buttons: [
        { id: 'ok', type: o.destructive ? 'destructive' : 'default', text: clip(o.confirm, 64) },
        { id: 'cancel', type: 'cancel' },
      ],
    })
    return id === 'ok'
  } catch {
    return false // e.g. "A popup is already opened"
  }
}
