# Tech Stack & Architecture

## Hosting & Runtime
- **Platform:** Vercel (Static assets + Serverless Functions in `api/`).
- **Node.js:** ESM (`"type": "module"` in `package.json`), zero runtime npm dependencies.
- **Routing:** `vercel.json` rewrites `/quiz/:id` → `/api/quiz-page?id=:id` for dynamic Open Graph metadata and SPA hydration.

## Frontend
- **Stack:** Zero-build vanilla HTML5, CSS3 (`style.css`), Tailwind CSS via CDN, and modular browser scripts (`js/app-core.js`, `js/app-map.js`, `js/app-game.js`, `js/app-creator.js`, `admin.js`).
- **Telegram WebApp SDK:** Include `https://telegram.org/js/telegram-web-app.js` in `index.html` with graceful no-op fallback when opened in a regular browser.
- **No Build Step:** Files are served directly by Vercel without bundlers or transpilers.

## Backend (`api/`)
- **Zero-Dependency:** Uses Node built-ins (`fs`, `path`, `crypto`) and global `fetch`.
- **Endpoints (existing + planned):**
  - `api/quizzes.js` — public quiz listing, admin/invite-owner creation, editing, hiding, deletion.
  - `api/invites.js` — admin invite generation/revocation, user redemption/verification (`ownerTokenHash`).
  - `api/leaderboard.js` — per-quiz sorted leaderboards, rerun-safe score updates, admin reset.
  - `api/quiz-page.js` — injects per-quiz OG tags into `index.html` for `/quiz/:id`.
  - `api/admin-auth.js` — validates `ADMIN_PASSCODE` / `ADMIN_PASSWORD` and reports storage driver.
  - `api/send-gift.js` — sends post-quiz gift/rating via Resend and (planned) parallel Telegram Bot notification.
  - `api/telegram-auth.js` *(planned)* — verifies `Telegram.WebApp.initData` HMAC-SHA256 signature and returns verified player profile.
  - `api/telegram-webhook.js` *(planned)* — handles Telegram Bot webhook updates (`/start`, deep links).

## Database & Storage Compatibility (`api/_storage.js`)
- **Primary Store:** Vercel KV / Upstash Redis REST API (`KV_REST_API_URL` + `KV_REST_API_TOKEN`, or `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN`).
- **Local Dev Fallback:** `global.__COZY_STORE__` in-memory + `/tmp/cozy-interactive-store/*.json`, plus client-side `localStorage` cache (`cozy_username`, `cozy_quizzes`, `cozy_leaderboards`, `cozy_owner_session`).
- **Preserved Redis Keys:**
  - `interactive_site:quizzes:v1` — JSON array of quizzes.
  - `cozy:quizzes` — legacy read fallback if primary key is absent.
  - `interactive_site:lb:v2:<quizId>` — Redis Hash storing per-player JSON entries.
  - `cozy:invites` — JSON array of invite code objects.

### Leaderboard Identity & Rerun Compatibility
- **Rerun Rule (preserved):** Updating a player's entry keeps the highest `score`; if `score` is equal and `durationSec` is provided, the faster (lower) `durationSec` wins.
- **Additive Telegram Keying:**
  - Existing web entries remain keyed in `interactive_site:lb:v2:<quizId>` by lowercase `name` (e.g., `"аня"`).
  - Telegram-authenticated players are keyed by `tg:<telegramUserId>` with additive fields (`telegramId`, `telegramUsername`, `source: "telegram"`), preventing duplicate rows if a Telegram user changes their display name.
  - Reading and sorting (`hgetallResultToEntries` + `sortEntries`) handles both legacy name-keyed and `tg:<id>`-keyed entries seamlessly.

## Notifications (`api/send-gift.js`)
- **Resend Email:** Preserved as-is using `RESEND_API_KEY`, `GIFT_TO_EMAIL` / `ADMIN_EMAIL`, `RESEND_FROM_EMAIL`.
- **Telegram Bot Delivery (planned parallel channel):** When `TELEGRAM_BOT_TOKEN` and `TELEGRAM_ADMIN_CHAT_ID` are set, `send-gift.js` also posts a formatted gift summary to Telegram via `api.telegram.org`. Failure or absence of one channel does not break the other.

## Environment Variables
- **Existing:** `KV_REST_API_URL`, `KV_REST_API_TOKEN`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `ADMIN_PASSCODE`, `ADMIN_PASSWORD`, `RESEND_API_KEY`, `GIFT_TO_EMAIL`, `ADMIN_EMAIL`, `RESEND_FROM_EMAIL`.
- **Planned (Telegram):** `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_ADMIN_CHAT_ID`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_MINI_APP_URL`.

## Verification & Testing
- **Syntax checks:** `node --check` on modified `.js` files.
- **Automated unit/API tests:** Node's built-in `node --test` runner (`tests/*.test.js`), zero external test dependencies.
