# Mini App: local development

Three ways to run the app, fastest first.

## 1. Browser, mocked Telegram + mocked API (UI work)
```bash
cd web && npx playwright test --project=mocked --ui
```
Playwright UI mode shows every screen state from the mocked specs, in light and dark.

## 2. Browser, mocked Telegram + real local API
1. `docker compose up -d` (Postgres + API/bot on host :8010, polling @payMeLahzDevBot).
2. Sign initData for your own Telegram user with the **dev** bot token:
   `cd web && node --env-file=../.env scripts/sign-init-data.ts <your_telegram_id> <your_name>` (reads `BOT_API_TOKEN` from the root `.env`)
3. Put the output in `web/.env.mock.local` (gitignored): `VITE_MOCK_INIT_DATA=<output>`. It expires after 24h.
4. `npm run dev:mock` → http://localhost:5173. The bottom-bar buttons are DOM stand-ins.
5. Optional test data (two groups, fake friends, IDR/JPY, exact split, 30+ rows): `docker exec -e SEED_ME=<your telegram id> paymelah-bot python -m scripts.seed_dev` (`src/` is bind-mounted, so no rebuild needed).

## 3. Real Telegram (native MainButton/BackButton, theme, safe areas)
One-time setup:
1. Install ngrok and claim the free static domain (dashboard → Domains), e.g. `creamed-graph-variety.ngrok-free.dev` (newer accounts get `.ngrok-free.dev`; there is no separate "claim" step).
2. In @BotFather: `/newapp` → choose @payMeLahzDevBot → title "PayMeLah (dev)", short name `app`,
   URL `https://<your-static-domain>/`. (Bot API 10.3 blocks Mini App calls from any other origin.)

Each session:
1. `docker compose up -d`
2. `cd web && npm run dev` (not `dev:mock`)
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
