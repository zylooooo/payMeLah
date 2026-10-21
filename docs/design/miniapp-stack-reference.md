# Mini App stack reference (researched 2026-09-26)

Implementation-ready facts for the PayMeLah Telegram Mini App. Versions checked against PyPI / npm registry on 2026-09-26.
`[?]` = uncertain / verify before relying on it.

---

## 0. Headline decisions

| Topic | Choice | Version |
|---|---|---|
| Backend | FastAPI in the same process as the PTB webhook (replaces the bare Starlette app in `src/bot/bot.py`) | fastapi 0.141.1, starlette 1.7.0, uvicorn 0.54.0 |
| Auth | `Authorization: tma <initDataRaw>`, HMAC check in stdlib Python | Bot API 10.3 |
| TG SDK | `@tma.js/sdk-react` (renamed from `@telegram-apps/sdk-react`) | 3.0.23 |
| UI kit | No `@telegram-apps/telegram-ui` (stale, React 18 only). Own components + Base UI | @base-ui/react 1.8.0 |
| CSS | Tailwind v4 + `@tailwindcss/vite` | 4.3.3 |
| Build | Vite 8 + React 19 + TS | vite 8.3.1, react 19.3.0, create-vite 9.2.1 |
| Data | TanStack Query v5 | 5.104.0 |
| Router | wouter (2.7 kB gz) | 3.11.0 |
| Icons | `@solar-icons/react` (tree-shakeable, maintained) | 2.3.2 |
| Font | `@fontsource-variable/bricolage-grotesque` | 5.3.0 |
| Host | Render: one Docker web service serves API + SPA (free tier sleeps after 15 min, ~1 min cold start) | — |

---

## 1. FastAPI

**Recommended:** FastAPI mounted in the existing uvicorn server; bump Starlette.

**Versions:** fastapi 0.141.1 (2026-07-29, Python >=3.10). Its only Starlette requirement is `starlette>=0.46.0`, with **no upper bound**. FastAPI dropped the upper bound in 0.133; 0.128.3 had `<1.0.0`. python-telegram-bot is now 22.8 (repo pins 22.5) and does not depend on Starlette.

**Starlette pin conflict:** there is no *resolver* conflict, because `starlette==0.46.1` satisfies `>=0.46.0`. **But keeping 0.46.1 is a security problem:** CVE-2026-48710 ("BadHost", malformed Host header bypasses path-based auth) affects Starlette 0.8.3–1.0.0 and is fixed in **1.0.1**. CISA added it to the KEV catalog on 2026-09-02. → Bump to `starlette>=1.0.1` (latest 1.7.0) and `uvicorn` (0.54.0).
- Starlette 1.0 removed: `on_startup`/`on_shutdown`/`on_event` (use `lifespan`), the `@app.route`/`@app.exception_handler`/`@app.middleware` decorators, and `Router.startup()/shutdown()`. The current `bot.py` uses only `Starlette(routes=[Route(...)])`, so it is unaffected.
- While touching `bot.py`: the webhook route does not check `X-Telegram-Bot-Api-Secret-Token`. Pass `secret_token=` to `set_webhook` and compare it in the route.

**Key facts / snippets**

```python
# lifespan (replaces on_startup/on_shutdown)
from contextlib import asynccontextmanager
@asynccontextmanager
async def lifespan(app: FastAPI):
    async with ptb_app:            # PTB Application
        await ptb_app.start(); yield; await ptb_app.stop()
app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None)
```
(Or keep the current `async with ptb_app: ... await server.serve()` shape and pass `app=fastapi_app` to `uvicorn.Config`. Either works.)

```python
# DB session dependency. src/infrastructure/database.py:get_db is an @asynccontextmanager,
# so wrap it; don't pass it to Depends directly.
async def db_session() -> AsyncIterator[AsyncSession]:
    async with get_db() as s:
        yield s
DB = Annotated[AsyncSession, Depends(db_session)]
```
- Since 0.106, yield-dependencies can raise `HTTPException` after `yield`, and their exit code runs **before** background tasks. Don't use the session inside `BackgroundTasks`.
- Routers: `router = APIRouter(prefix="/api/groups", tags=["groups"], dependencies=[Depends(current_user)])`, then `app.include_router(router)`.
- Errors: `raise HTTPException(status_code=403, detail="Not a member")`. Map domain exceptions once: `app.add_exception_handler(NotFoundError, handler)` or `@app.exception_handler(NotFoundError)`. The decorator still exists on **FastAPI**; only Starlette's own was removed.
- SPA serving: `StaticFiles(html=True)` serves `index.html` for *directories* only. Unknown client routes still 404, so subclass it:
```python
from starlette.exceptions import HTTPException as StarletteHTTPException
class SPAStaticFiles(StaticFiles):
    async def get_response(self, path, scope):
        try:
            return await super().get_response(path, scope)
        except StarletteHTTPException as e:
            if e.status_code != 404: raise
            return await super().get_response("index.html", scope)
app.include_router(api_router)          # /api/*, /webhook, /health FIRST
app.mount("/", SPAStaticFiles(directory="web/dist", html=True), name="spa")  # LAST
```
  Keep `/api/*` 404s as JSON: the mount is last, so API routes match first. An unknown `/api/x` would still get index.html, so optionally guard `path.startswith("api/")`. Vite's `/assets/*` files are content-hashed, so they are safe to cache long. `index.html` should be `no-cache`.
- Tests: sync `TestClient(app)` (needs httpx, which is already there at 0.28.1 via PTB) or async:
```python
@pytest.mark.anyio
async def test_x():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        r = await ac.get("/api/me", headers={"Authorization": f"tma {raw}"})
```
  Override auth/DB with `app.dependency_overrides[current_user] = lambda: fake_user`.

Sources: https://pypi.org/pypi/fastapi/json · https://fastapi.tiangolo.com/advanced/events · https://fastapi.tiangolo.com/tutorial/dependencies/dependencies-with-yield · https://fastapi.tiangolo.com/advanced/async-tests · https://github.com/fastapi/fastapi/pull/14853 · https://github.com/Kludex/starlette/blob/main/docs/release-notes.md · https://www.cve.org/CVERecord?id=CVE-2026-48710 · https://ccb.belgium.be/advisories/warning-vulnerability-starlette-framework-and-related-frameworks-fastapi-exposes

---

## 2. Telegram Mini Apps platform (official docs)

**Current:** Bot API 10.3 (2026-08-24). The latest Mini App changelog entry is 10.1 (`chat_join_request_query_id` in WebAppInitData).

### initData validation (server side; never trust `initDataUnsafe`)
1. Parse the query string `Telegram.WebApp.initData`. Pop `hash`.
2. `data_check_string` = all *remaining* fields as `key=<value>` (URL-decoded), sorted by key, joined with `\n`. **`signature` stays IN** for the HMAC check; only `hash` is removed.
3. `secret_key = HMAC_SHA256(key="WebAppData", msg=bot_token)`. Then `hex(HMAC_SHA256(key=secret_key, msg=data_check_string)) == hash`.
4. Check `auth_date` freshness. The tma.js docs default to **3600 s**. initData is fixed per launch and does not refresh while the app stays open, so a 1 h limit breaks long sessions. For this app, pick e.g. 24 h [judgment call].

```python
import hashlib, hmac, json, time
from urllib.parse import parse_qsl
def validate_init_data(raw: str, bot_token: str, max_age: int = 86400) -> dict:
    data = dict(parse_qsl(raw, keep_blank_values=True, strict_parsing=True))
    received = data.pop("hash", "")
    dcs = "\n".join(f"{k}={v}" for k, v in sorted(data.items()))
    secret = hmac.new(b"WebAppData", bot_token.encode(), hashlib.sha256).digest()
    if not hmac.compare_digest(hmac.new(secret, dcs.encode(), hashlib.sha256).hexdigest(), received):
        raise ValueError("bad hash")
    if time.time() - int(data["auth_date"]) > max_age:
        raise ValueError("expired")
    data["user"] = json.loads(data["user"]) if "user" in data else None
    return data
```
- **Ed25519 third-party option** (not needed here, because we own the token): the check string is `f"{bot_id}:WebAppData\n"` followed by the fields sorted, **excluding both `hash` and `signature`**. `signature` is base64url. Public keys (hex): prod `e7bf03a2fa4602af4580703d88dda5bb59f32ed8b02a56c187fe7d34caed242d`, test `40055058a4ee38156a06562e52eece92a771bcd8346a8c4615cb7376eddf72ec`.
- **Header convention:** `Authorization: tma <initDataRaw>`. The server checks the `tma` prefix, then validates.
- initData fields: `query_id, user, receiver, chat, chat_type (sender|private|group|supergroup|channel), chat_instance, start_param, can_send_after, auth_date, hash, signature` (+ `chat_join_request_query_id`, 10.1). **`chat` (with id) is only sent for attachment-menu launches.** From a group direct link you get `chat_type` + `chat_instance`, *not* the chat id.

### Launch surfaces and group context (important for PayMeLah)
- **Inline keyboard `web_app` buttons are "Available only in private chats between a user and the bot"** (Bot API, InlineKeyboardButton). In groups, send a normal **URL button** to a direct link instead.
- Direct links: `https://t.me/<bot>?startapp=<param>` (Main Mini App) or `https://t.me/<bot>/<appname>?startapp=<param>` (named app via BotFather `/newapp` [?: command name, verify in BotFather]). Add `&mode=compact` for half-height. Main apps open full height by default (since 7.6).
- `start_param`: `[A-Za-z0-9_-]`, max **512** chars (regex `/^[\w-]{0,512}$/`). Use base64url for anything richer. It arrives as `start_param` in initData (so it is signed) and as `tgWebAppStartParam`. Example: `startapp=g_13`. **Still verify on the server that the user is a member of group 13.** Anyone can craft the link, and the signature only proves the user opened it.
- Menu button: BotFather (Bot Settings → Menu Button) or `setChatMenuButton` (private chats only). PTB: `await bot.set_chat_menu_button(menu_button=MenuButtonWebApp("Open", WebAppInfo(url)))`.
- Main Mini App: configure in @BotFather. The bot profile then gets a **Launch app** button.
- **Bot API 10.3 hardening:** Mini App methods are blocked from origins other than the Mini App's registered domain. This is on by default since **2026-07-20** (opt-out in the @BotFather Mini App). The URL registered in BotFather must be the exact origin that serves the page, so give dev and prod each their own bot/URL.

### Client API (window.Telegram.WebApp), with the Bot API version that added each piece
- `BackButton` (6.1): `show/hide/onClick/offClick`. `SettingsButton` (7.0).
- `MainButton` + `SecondaryButton` are both `BottomButton` (7.10): `setText, setParams({text,color,text_color,has_shine_effect,position,is_active,is_visible}), showProgress/hideProgress`. `iconCustomEmojiId` was added in 9.5.
- `HapticFeedback` (6.1): `impactOccurred('light'|'medium'|'heavy'|'rigid'|'soft')`, `notificationOccurred('error'|'success'|'warning')`, `selectionChanged()`.
- Theme: `themeParams` + CSS vars `--tg-theme-{bg,text,hint,link,button,button-text,secondary-bg}-color`. Added in 7.0: `header-bg, accent-text, section-bg, section-header-text, subtitle-text, destructive-text`. 7.6: `section-separator`. 7.10: `bottom-bar-bg`. Plus `colorScheme` and `--tg-color-scheme`.
- Viewport CSS vars: `--tg-viewport-height`, `--tg-viewport-stable-height`. Safe areas (8.0): `--tg-safe-area-inset-{top,bottom,left,right}` and `--tg-content-safe-area-inset-*`. In fullscreen, pad the top by `safe + content-safe`.
- Fullscreen (8.0): `requestFullscreen/exitFullscreen/isFullscreen`, events `fullscreenChanged/fullscreenFailed`.
- `enableClosingConfirmation` (6.2) is useful while an expense form is dirty. `disableVerticalSwipes` (7.7) stops swipe-to-close from fighting scroll and sheets.
- `openTelegramLink` (6.1), `switchInlineQuery` (6.7), `shareMessage(id)` (8.0; the id comes from Bot API `savePreparedInlineMessage(user_id, result, allow_user_chats, allow_bot_chats, allow_group_chats, allow_channel_chats)`), `shareToStory` (7.8).
- `setHeaderColor/setBackgroundColor/setBottomBarColor('#RRGGBB' | 'bg_color' | ...)`. `CloudStorage` (6.9). `DeviceStorage` (9.0, 5 MB). `SecureStorage` (9.0, 10 items). `isVersionAtLeast(v)`. `requestChat` (9.6). `hideKeyboard` (9.1).

### Testing / debugging
- **Test environment:** log in with a separate account. iOS: tap Settings 10× → Accounts → Login to another account → Test. Desktop: Settings → Shift+Alt+right-click "Add Account" → Test Server. macOS: tap Settings 10× → ⌘+click Add Account. Create a new bot with the test @BotFather. API calls go to `https://api.telegram.org/bot<token>/test/METHOD`. **Plain-HTTP Mini App URLs are allowed in the test env.**
- The simpler path for us is the existing dev bot (@payMeLahzDevBot) on prod servers plus an HTTPS tunnel URL.
- Debug: Android → enable USB debugging, tap-and-hold the version number twice in Telegram settings → "Enable WebView Debug" → `chrome://inspect/#devices`. iOS → tap Settings 10× → "Allow Web View Inspection" → Safari Develop menu. Telegram Desktop **beta** (Win/Linux) → Settings → Advanced → Experimental → Enable webview inspection → right-click Inspect. macOS beta → tap Settings 5× → "Debug Mini Apps".

Sources: https://core.telegram.org/bots/webapps · https://core.telegram.org/bots/api#inlinekeyboardbutton · https://core.telegram.org/bots/api#recent-changes · https://docs.telegram-mini-apps.com/platform/init-data · https://docs.telegram-mini-apps.com/platform/authorizing-user · https://docs.telegram-mini-apps.com/platform/start-parameter

---

## 3. Frontend Telegram SDK

**Recommended:** `@tma.js/sdk-react` 3.0.23 (2026-07-14; re-exports `@tma.js/sdk` 3.3.0, so there is only one install).
- **Rename:** `@telegram-apps/sdk-react` (last release 3.3.9, 2025-10-08) moved to `@tma.js/sdk-react`. The GitHub repo is now `Telegram-Mini-Apps/tma.js` (active, 8 open issues). Don't install the old scope.
- It does **not** need `telegram-web-app.js`; it talks to the client bridge directly.
- React peer: `^17 || ^18 || ^19`.

```ts
// src/tg.ts: call once before render
import { init, backButton, miniApp, themeParams, viewport, swipeBehavior, closingBehavior } from '@tma.js/sdk-react';
init();
backButton.mount(); themeParams.mount(); miniApp.mount();   // themeParams before miniApp
themeParams.bindCssVars();          // --tg-theme-bg-color, --tg-theme-button-color, ...
await viewport.mount(); viewport.bindCssVars();   // --tg-viewport-height/-stable-height (+ safe-area vars)
swipeBehavior.mount(); swipeBehavior.disableVertical();
```
- Raw initData for the API: `retrieveRawInitData()` (plain fn) or `useRawInitData()` (hook). Parsed data: `useLaunchParams()`, or `useLaunchParams(true)` for camelCase. Reactive values: `useSignal(backButton.isVisible)`.
- Other APIs: `backButton.onClick(fn)` (returns an unsubscribe fn), `mainButton.setParams({text,isVisible,isEnabled,isLoaderVisible,hasShineEffect,bgColor,textColor})`, `secondaryButton`, `hapticFeedback.impactOccurred('light')`, `openTelegramLink(url)`, `shareURL(url, text)`, `closingBehavior.enableConfirmation()`, `viewport.requestFullscreen()`. Environment check: `isTMA('complete')`.
- **Browser dev:** `mockTelegramEnv({ launchParams: { tgWebAppThemeParams, tgWebAppData: new URLSearchParams([...]), tgWebAppVersion: '8', tgWebAppPlatform: 'tdesktop', tgWebAppStartParam: 'debug' }, onEvent(e){ /* answer web_app_request_theme / _viewport / _safe_area with emitEvent */ } })` from `@tma.js/bridge`. Put it behind `import.meta.env.DEV`. The mock has an empty hash, so the backend needs a dev-only auth bypass, or you sign fake initData with the dev bot token in a script.
- **Size:** the full `@tma.js/sdk` is 89 kB min / **25.5 kB gz** (bundlephobia, not tree-shaken, `sideEffects:false`, so the real cost is lower). `telegram-web-app.js` is 116 kB unminified / **18.4 kB gz**. It is an extra render-blocking request, cannot be tree-shaken, and lacks promise/signal ergonomics.
- **Alternative (smallest dep surface):** use the official script plus `@types/telegram-web-app` 10.1.0 (2026-08-29, tracks recent Bot API) and call `window.Telegram.WebApp` directly. This is viable and has one less abstraction, but there is no built-in browser mock; you would stub `window.Telegram.WebApp` yourself. Choose tma.js for mocking and typed signals; choose the plain script if you want zero SDK coupling. `@twa-dev/sdk` (8.0.2, 2025-02) is stale.
- **`@telegram-apps/telegram-ui` 2.1.13:** the last release/push was 2025-10-14, with 45 open issues. Its peers are **`react ^18.2.0` only**, so React 19 needs `overrides`/`--legacy-peer-deps` (**not officially compatible**). It weighs 63.5 kB gz and ships a Telegram-native look. **Skip it** because we have a custom brand.

Sources: https://docs.telegram-mini-apps.com/packages/tma-js-sdk-react · https://github.com/Telegram-Mini-Apps/tma.js · https://registry.npmjs.org/@telegram-apps/telegram-ui · https://github.com/telegram-mini-apps-dev/TelegramUI · https://bundlephobia.com

---

## 4. Tailwind CSS v4 + Vite

**Version:** tailwindcss / @tailwindcss/vite 4.3.3 (peer `vite ^5.2 || ^6 || ^7 || ^8`). There is no `tailwind.config.js` and no PostCSS config.

```ts
// vite.config.ts
import tailwindcss from '@tailwindcss/vite'
export default defineConfig({ plugins: [react(), tailwindcss()] })
```
```css
/* src/index.css */
@import "tailwindcss";
@import "@fontsource-variable/bricolage-grotesque";

/* dark variant driven by an attribute we set from Telegram's colorScheme */
@custom-variant dark (&:where([data-theme=dark], [data-theme=dark] *));

:root { --brand-bg: #fffaf2; --brand-ink: #1b1b1b; }            /* brand tokens (light) */
[data-theme=dark] { --brand-bg: #16140f; --brand-ink: #f5f1ea; }

@theme inline {                      /* `inline` = utilities reference the var at runtime */
  --color-bg: var(--brand-bg);
  --color-ink: var(--brand-ink);
  --color-tg-bg: var(--tg-theme-bg-color, #ffffff);        /* fallback for browser dev */
  --color-tg-button: var(--tg-theme-button-color, #2481cc);
}
@theme {
  --font-display: "Bricolage Grotesque Variable", system-ui, sans-serif;
  --font-sans: -apple-system, "SF Pro Text", Roboto, sans-serif;
}
```
- Use `@theme inline` whenever a token points at another CSS variable. Plain `@theme` would bake the reference into the generated variable at the wrong scope.
- Dark mode: set `document.documentElement.dataset.theme = miniApp.isDark() ? 'dark' : 'light'` (or `WebApp.colorScheme`), and update it on `themeChanged`. This follows the user's Telegram theme and ignores OS `prefers-color-scheme`, because the two can differ inside Telegram.
- Also call `miniApp.setHeaderColor/setBackgroundColor` (or the `WebApp.` equivalents) with brand colours so Telegram's chrome matches.
- Safe-area utility example: `pt-[calc(var(--tg-safe-area-inset-top,0px)+var(--tg-content-safe-area-inset-top,0px))]`.
- Height: `min-h-[var(--tg-viewport-stable-height,100dvh)]`.
- Tabular numerals: Bricolage has `tnum` (verified in the Google Fonts TTF), so use Tailwind's `tabular-nums`.

Sources: https://tailwindcss.com/docs/installation/using-vite · https://tailwindcss.com/docs/theme · https://tailwindcss.com/docs/dark-mode · https://tailwindcss.com/docs/colors

---

## 5. Vite + React + TS

**Versions:** `npm create vite@latest web -- --template react-ts` (create-vite 9.2.1) gives react/react-dom **^19.3.0**, vite ^8.3.0, @vitejs/plugin-react ^6.1.1, typescript ~6.0.2 (TS 7.0.2 is out on npm but the template pins 6), and **oxlint** instead of ESLint. Vite 8 bundles with Rolldown.

```ts
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: { '/api': 'http://localhost:8000' },   // string form defaults changeOrigin:true
    allowedHosts: ['.trycloudflare.com', '.ngrok-free.app'],  // leading dot = all subdomains
  },
})
```
- `server.allowedHosts: string[] | true`. Tunnels get "Blocked request. This host is not allowed" without it. `true` disables the check (DNS-rebinding risk, so dev only).
- Tunnel flow: `cloudflared tunnel --url http://localhost:5173` → set that HTTPS URL as the dev bot's Mini App/menu-button URL. Quick-tunnel URLs change on every run, which means re-setting BotFather each session. A named cloudflared tunnel or an ngrok static domain avoids that [? ngrok free-tier static domain: verify].
- Because of the Bot API 10.3 origin check, the page origin must match the registered URL.
- Build output `web/dist` → copied into the Docker image for `SPAStaticFiles`.

Sources: https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts · https://vite.dev/config/server-options

---

## 6. Data & routing

**TanStack Query 5.104.0** (peer react ^18 || ^19; 13.8 kB gz)
```tsx
const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1 } } });
<QueryClientProvider client={qc}><App/></QueryClientProvider>

const { data } = useQuery({ queryKey: ['group', id, 'balances'], queryFn: () => api(`/groups/${id}/balances`) });
const qcx = useQueryClient();
const add = useMutation({
  mutationFn: (body) => api(`/groups/${id}/expenses`, { method: 'POST', body }),
  onSuccess: () => qcx.invalidateQueries({ queryKey: ['group', id] }),  // prefix match
});
```
- Put `Authorization: tma ${raw}` in one `api()` fetch wrapper. Hierarchical keys (`['group', id, ...]`) let one invalidate refresh balances and expenses together.
- `retry: 1` plus a visible loading state also helps with Render cold starts (see §8).

**Router: wouter 3.11.0** (2.7 kB gz, Unlicense, active 2026-09). `<Route path="/groups/:id">`, `useLocation()`, `useParams()`. That covers a ~6-screen Mini App. Wire Telegram's BackButton to `history.back()`.
- react-router is now **v8.4.0** (v8 released 2026-06-17; non-breaking from v7; `version-7` tag 7.18.4). Peer `react >=19.2.7`. **60.4 kB gz** (bundlephobia, whole package). Declarative mode works fine but is ~20× wouter. Only worth it if you want Data-mode loaders.

Sources: https://tanstack.com/query/latest/docs/framework/react/quick-start · https://github.com/molefrog/wouter · https://remix.run/blog/react-router-v8 · https://reactrouter.com/start/modes

---

## 7. UI primitives, icons, font, illustrations

**Bottom sheet**
- **vaul 1.1.2:** the last release was 2024-12, and the README says *"This repo is unmaintained."* It still works with React 19 via peers, but **avoid it for new code**.
- **Base UI `@base-ui/react` 1.8.0** (2026-09-04; the old `@base-ui-components/react` scope is deprecated) now ships a **`Drawer`**: swipe-to-dismiss with `swipeDirection`, snap points, nested drawers, virtual-keyboard awareness. Anatomy: `Drawer.Root > Trigger, Portal > Backdrop, Viewport > Popup > Content > Title/Description/Close`. Import `import { Drawer } from '@base-ui/react/drawer'`. [? which 1.x minor introduced Drawer]
- Base UI also covers Dialog, Tabs, Switch, NumberField, Toast, Select, and more. It is unstyled, so it fits Tailwind.
- Radix: `radix-ui` 1.6.7 / `@radix-ui/react-dialog` 1.1.23 (2026-07) is maintained but has no drawer. **Pick one family: Base UI.**

**Icons: Solar**
- **`@solar-icons/react` 2.3.2** (2026-09-24, active repo `saoudi-h/solar-icons`, `sideEffects:false`). 1,451 icons × 6 styles (Linear, Broken, Outline, Bold, LineDuotone, BoldDuotone). Per-style entry points are tree-shakeable:
  `import { HomeIcon } from '@solar-icons/react/linear'` / `'@solar-icons/react/bold-duotone'` (confirmed in the package `exports`). Set defaults with `<SolarProvider size={24} color="currentColor" strokeWidth={1.5}>`. v1→v2 changed names (a codemod exists), so older blog snippets are wrong.
- Alternative: `unplugin-icons` 24.0.0 + `@iconify-json/solar` 1.2.13 (compile-time SVG components, zero runtime). Avoid runtime `@iconify/react` (6.0.2), which fetches icons from the Iconify API unless you bundle them.
- **License:** code MIT; **icons CC BY 4.0 by 480 Design, attribution required.** The brief already plans a credit on Profile.

**Font:** `@fontsource-variable/bricolage-grotesque` 5.3.0 (OFL-1.1).
- `import '@fontsource-variable/bricolage-grotesque'` registers family **`'Bricolage Grotesque Variable'`** with wght 200–800. Extra entry points are `wdth.css`, `opsz.css`, `standard.css`; the full font has axes opsz 12–96, wdth 75–100, wght 200–800.
- Subset by unicode-range (latin, latin-ext, vietnamese), so only the needed file downloads.
- OpenType features include `tnum`, `lnum`, `frac`.

**Illustrations: Fluent Emoji 3D:** repo `microsoft/fluentui-emoji`, **MIT** (active, 2026-08).
- Path pattern: `assets/<Name>/3D/<name>_3d.png`, e.g. `assets/Money bag/3D/money_bag_3d.png` (256×256 PNG, ~34 kB). `metadata.json` sits per emoji.
- Copy the 4 needed PNGs into `web/public/` (convert to WebP) rather than hot-linking jsDelivr (`cdn.jsdelivr.net/gh/microsoft/fluentui-emoji@main/assets/...` works but pin a commit).

Sources: https://github.com/emilkowalski/vaul · https://base-ui.com/react/components/drawer · https://github.com/saoudi-h/solar-icons · https://solar-icons.vercel.app/docs/v2/packages/react · https://fontsource.org/fonts/bricolage-grotesque · https://github.com/microsoft/fluentui-emoji

---

## 8. Render hosting

**Recommended:** keep **one Docker web service** that runs uvicorn with FastAPI, which serves `/webhook`, `/health`, `/api/*` and the built SPA. One origin means no CORS, one domain to register in BotFather, and one deploy.

**Free web service limits:**
- Spins down after **15 min with no inbound traffic**. Spin-up takes **~1 minute**.
- 750 free instance-hours per month per workspace.
- No persistent disk, single instance, no SSH or one-off jobs.
- Outbound SMTP ports 25/465/587 are blocked.
- Telegram webhooks count as inbound traffic, so bot use wakes the service. The first update after idle waits for spin-up, and Telegram retries.
- **Mini App impact:** opening the app after idle can show Telegram's loader for up to ~1 min, because the HTML itself is on the sleeping service.

**Mitigation, if that UX matters:**
- Move the SPA to a **Render Static Site** (free, global CDN, Brotli/HTTP2, managed TLS, SPA rewrite rule `/* → /index.html`, PR previews, monorepo root dir). The shell then loads instantly and can show a "waking up…" state while `/api` cold-starts.
- The cost: CORS on FastAPI (`CORSMiddleware(allow_origins=[static_origin], allow_headers=["Authorization","Content-Type"])`; the Authorization header triggers preflight). The origin registered in BotFather becomes the static-site domain.
- Or use a paid instance (no spin-down). External keep-alive pingers work around the idle timer, but they burn instance-hours [? check Render ToS before relying on them].

**Docker on Render:**
- Set Language = Docker, with an optional Dockerfile path and root dir. Builds use BuildKit with layer caching and support **multi-stage builds**, e.g. a `node:…` stage that runs `npm ci && npm run build`, then a `python:…` stage that copies `web/dist`.
- Env vars are passed as build args. Use secret files for secrets.
- The service must bind **`0.0.0.0:$PORT`** (default `PORT=10000`).
- Set Health Check Path = `/health` (already exists).

**Custom domains:** supported on free web services and static sites, with auto TLS (Let's Encrypt / Google Trust Services). `*.onrender.com` already has HTTPS, which Telegram requires for non-test Mini Apps.

**Postgres note:** Render *free* Postgres expires 30 days after creation (1 GB, no backups). Don't move the prod DB there.

Sources: https://render.com/docs/free · https://render.com/docs/web-services · https://render.com/docs/static-sites · https://render.com/docs/docker
