# Mini App: local development

Three ways to run the app, fastest first.

## 1. Browser, mocked Telegram + mocked API (UI work)
```bash
cd web && npx playwright test --project=mocked --ui
```
Playwright UI mode shows every screen state from the mocked specs, in light and dark.

## 2. Browser, mocked Telegram + real local API
1. `docker compose up -d`: Postgres, API/bot on host :8010 (polling @payMeLahzDevBot), and the web dev server on http://localhost:5173 (`paymelah-web`, mock mode, hot reload). No separate `npm run dev:mock` needed; logs: `docker logs -f paymelah-web`.
2. Sign initData for your own Telegram user with the **dev** bot token:
   `cd web && node --env-file=../.env scripts/sign-init-data.ts <your_telegram_id> <your_name>` (reads `BOT_API_TOKEN` from the root `.env`)
3. Put the output in `web/.env.mock.local` (gitignored): `VITE_MOCK_INIT_DATA=<output>`. It expires after 24h.
4. Open http://localhost:5173 (after changing `.env.mock.local`: `docker compose restart web`). The header Back and bottom-bar buttons are DOM stand-ins.
5. Optional test data (two groups, fake friends, IDR/JPY, exact split, 30+ rows): `docker exec -e SEED_ME=<your telegram id> -e SEED_ME_NAME=<your name> paymelah-bot python -m scripts.seed_dev` (`src/` is bind-mounted, so no rebuild needed). **Wipes the dev DB first** (refuses unless `ENV=dev`), so every run gives the same data.

## 3. Real Telegram (native MainButton/BackButton, theme, safe areas)
One-time setup:
1. Install ngrok and claim the free static domain (dashboard → Domains), e.g. `creamed-graph-variety.ngrok-free.dev` (newer accounts get `.ngrok-free.dev`; there is no separate "claim" step).
2. In @BotFather: `/newapp` → choose @payMeLahzDevBot → title "PayMeLah (dev)", short name `app`,
   URL `https://<your-static-domain>/`. (Bot API 10.3 blocks Mini App calls from any other origin.)

Each session:
1. `docker compose up -d`
2. Web server in real-Telegram mode: `WEB_MODE=development docker compose up -d web` (PowerShell: `$env:WEB_MODE="development"; docker compose up -d web`). Switch back with `docker compose up -d web` in a fresh shell.
3. `ngrok http --domain=<your-static-domain> 5173`
4. In Telegram, open `https://t.me/payMeLahzDevBot/app` (or `?startapp=g<id>` to deep-link).

**No ngrok?** Some managed antivirus (e.g. Trend Micro Apex One) deletes ngrok as a PUA. Use Windows' built-in ssh instead:
1. `ssh -R 80:localhost:5173 nokey@localhost.run`. It prints `https://<random>.lhr.life`, a new URL each run.
2. In @BotFather: `/myapps` → PayMeLah (dev) → Edit Web App URL → paste that URL. Repeat every session.

Debugging the webview: see "Testing / debugging" in `docs/design/miniapp-stack-reference.md` §2.

## Full-stack e2e
```bash
docker compose -f docker-compose.test.yml up -d --build
cd web && npm run e2e:fullstack
docker compose -f docker-compose.test.yml down
```

## Regenerating API types after changing a schema
```bash
cd src && ../payMeLah/Scripts/python -m scripts.dump_openapi ../web/openapi.json
cd ../web && npm run gen:api
```
Commit both `web/openapi.json` and `web/src/lib/api-schema.d.ts`; CI fails if they drift.

## `VITE_BOT_USERNAME`
Set in `web/.env` (dev bot, `payMeLahzDevBot`) and `web/.env.production` (prod bot, `payMeLahzBot`). Both are public and committed.

## Mocked e2e checks
Axe and a target-size check run after every mocked test (`web/e2e/support/a11y.ts`, wired in `web/e2e/support/test.ts`).
- Axe runs the wcag2a/2aa/21a/21aa/22aa tags and fails on serious/critical violations. On Auto, colour contrast skips Telegram-theme colours (`.text-hint`, `.text-subtitle`, `.text-destructive`, `.text-link`); a forced Appearance checks those too. Everything else we colour is always checked. The mock bottom-bar stand-ins are excluded.
- Target size is WCAG 2.2 AA 2.5.8: focusable controls must be at least 24x24 px (controls inside a `<p>` are exempt, per the inline exception). 44px (Apple HIG) is a manual review item, not automated.
- Opt out with the `skip-axe` test annotation (`test.info().annotations.push({ type: 'skip-axe' })`). It needs a stated reason.
- `test-results/figma-compare/*.png` holds the dark-frame screenshots for comparing against Figma.

## Full-stack seed
`src/tests/e2e_seed.py` also creates two archived groups: "Japan 2025" (owned by Ash) and "CNY Steamboat" (owned by Mei).

## Production checks
Run against prod, and again after each deploy. Set `PROD_URL=https://<render-service>.onrender.com`.
```bash
curl -sI "$PROD_URL/" | grep -iE "content-security-policy|x-content-type-options|referrer-policy"
# CSP: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: https://t.me; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors https://web.telegram.org https://*.telegram.org
# x-content-type-options: nosniff
# referrer-policy: strict-origin-when-cross-origin
curl -s -o /dev/null -w "%{http_code}\n" "$PROD_URL/health"                  # 200
curl -s "$PROD_URL/docs" | grep -c swagger-ui                                # 0 (SPA shell, no Swagger)
curl -s "$PROD_URL/openapi.json" | grep -c '"openapi"'                       # 0
curl -s "$PROD_URL/api/me"                                                   # {"error":{"code":"unauthorized",...}}
curl -s -o /dev/null -w "%{http_code}\n" -X POST "$PROD_URL/webhook" -d '{}' # 403
payMeLah/Scripts/python -m pip_audit -r src/requirements.txt                 # No known vulnerabilities found
(cd web && npm audit --audit-level=high)                                     # exit 0
(cd web && npm run build)                                                    # main chunk gzip <= 200 kB
```
Bundle size recorded 2026-10-23: `dist/assets/index-*.js` 571.34 kB, **177.91 kB gzip** (budget 200 kB); CSS 7.34 kB gzip.
