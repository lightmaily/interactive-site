# Requirements — Phase 10: Vercel Bot Webhook & Parallel Telegram Gift Delivery

## Context

- **Roadmap Phase:** Phase 10 (`specs/roadmap.md`) — Track 4: Telegram Bot Webhook & Notifications.
- **Branch:** `feat/phase-10-telegram-webhook` (branched from `main`).
- **Product Vision (`specs/mission.md`):** Provide a lightweight Vercel-hosted Telegram Bot webhook so users can launch the Mini App (or a specific quiz) via `/start` and `/start <quizId>`, while forwarding post-quiz gifts and ratings from `api/send-gift.js` to Telegram alongside existing Resend email delivery.

---

## Functional Requirements

### 1. Telegram Bot Webhook (`api/telegram-webhook.js`)
- **HTTP Method & Body Parsing:**
  - Accept only `POST` requests; return `405 Method Not Allowed` for all other methods.
  - Safely parse JSON payloads (supporting both pre-parsed `req.body` objects and raw JSON strings); return `400` on malformed JSON.
- **Webhook Secret Verification:**
  - Verify the `X-Telegram-Bot-Api-Secret-Token` request header against `process.env.TELEGRAM_WEBHOOK_SECRET` using constant-time comparison (`crypto.timingSafeEqual`).
  - Fail closed with `503` if `TELEGRAM_WEBHOOK_SECRET` is not configured.
  - Reject missing or mismatched secret tokens with `401 Unauthorized`.
- **Command Scope (Stateless):**
  - Handle `/start` and `/start <quizId>` (including bot-addressed variants like `/start@BotName` and `/start@BotName <quizId>`, plus optional `quiz_` prefix stripping to stay consistent with Phase 9 `startapp` normalization).
  - Keep `/start` completely **stateless** — do not perform Redis lookups for quiz metadata.
  - Return `200 OK` (`{ ok: true, ignored: true }`) as a no-op for all other updates (non-`/start` messages, edited messages, callback queries, updates without `message.chat.id`, etc.).
- **Mini App Launch Button & Reply:**
  - Reply in Russian via Telegram Bot API `POST https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/sendMessage` to `update.message.chat.id`.
  - Inline keyboard button target resolution:
    1. **Primary (`TELEGRAM_MINI_APP_URL` configured):** Trim and strip trailing `/`:
       - `/start` → `{ text: '✨ Открыть интерактивы', web_app: { url: '<MINI_APP_URL>' } }`
       - `/start <quizId>` → `{ text: '✨ Открыть интерактив', web_app: { url: '<MINI_APP_URL>/quiz/<encodeURIComponent(quizId)>' } }`
    2. **Fallback (`TELEGRAM_MINI_APP_URL` unset, `TELEGRAM_BOT_USERNAME` configured):** Trim and strip leading `@`:
       - `/start` → `{ text: '✨ Открыть интерактивы', url: 'https://t.me/<botUsername>' }`
       - `/start <quizId>` → `{ text: '✨ Открыть интерактив', url: 'https://t.me/<botUsername>?startapp=<encodeURIComponent(quizId)>' }`
    3. **Neither configured:** Send the cozy Russian greeting text without an inline button.
  - If `TELEGRAM_BOT_TOKEN` is missing when attempting to send a reply, return `503` without leaking environment details.
  - If Telegram's `sendMessage` API returns a non-OK response or throws, return `502` with a sanitized error message (never exposing `TELEGRAM_BOT_TOKEN`).

### 2. Parallel Gift & Feedback Delivery (`api/send-gift.js`)
- **HTTP Method & Body Parsing:**
  - Preserve `POST`-only enforcement (`405` otherwise) and safe JSON body parsing (`400` on malformed JSON).
- **Configured Delivery Channels:**
  - **Resend Email:** Enabled when `RESEND_API_KEY` and (`GIFT_TO_EMAIL || ADMIN_EMAIL`) are set. Uses `RESEND_FROM_EMAIL || 'Cozy Quiz <onboarding@resend.dev>'`.
  - **Telegram Bot Notification:** Enabled when `TELEGRAM_BOT_TOKEN` and `TELEGRAM_ADMIN_CHAT_ID` are set. Sends a formatted Russian gift/rating summary via `POST https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/sendMessage` with `parse_mode: 'HTML'` and `disable_web_page_preview: true`.
- **Fallback When Neither Channel Is Configured:**
  - Preserve existing `200 { ok: true, simulated: true, note: '...' }` response when neither Resend nor Telegram is configured.
- **Parallel Execution & Partial-Success Semantics:**
  - Send to all configured channels in parallel (`Promise.all`).
  - Report per-channel delivery results in `channels` (`{ resend: { configured, ok, ... }, telegram: { configured, ok, ... } }`).
  - If **at least one** configured channel succeeds, return `200 { ok: true, channels }` (do not fail the whole request with `502` if one channel fails while the other succeeds).
  - If **all** configured channels fail, return `502 { ok: false, error: '...', channels }`.
- **HTML Escaping & Security:**
  - HTML-escape all user-supplied fields (`senderName`, `quizTitle`, `score`, `rating`, `gift`, `message`) before interpolating into both the Resend HTML email body and the Telegram `parse_mode: 'HTML'` message.
  - Never log or return secrets (`RESEND_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`) in responses or error messages.

---

## Non-Functional & Guardrail Requirements

- **Zero-dependency Backend:** Node.js ESM built-ins (`crypto`) and native `fetch` only; no npm dependencies added.
- **Strict File Scope:** Keep implementation and tests strictly inside the 3 roadmap files (`api/telegram-webhook.js`, `api/send-gift.js`, `tests/telegram-webhook.test.js`) plus status update in `specs/roadmap.md`.
- **Existing Flows Preserved:** Regular web and Mini App gift submission UX (`js/app-game.js`) continues to work unchanged against `POST /api/send-gift`.
- **Language Split:** All user-facing bot replies, gift messages, and API error messages stay Russian-first; code, specs, and tests are in English.
