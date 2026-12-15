# Implementation Plan — Phase 10: Vercel Bot Webhook & Parallel Telegram Gift Delivery

## Task Group 1: Telegram Bot Webhook Endpoint (`api/telegram-webhook.js`)
1. Implement pure, testable helper exports in `api/telegram-webhook.js`:
   - `verifyWebhookSecret(headerValue, expectedSecret)` — constant-time comparison using `crypto.timingSafeEqual` on UTF-8 buffers (returns `false` when either value is missing or lengths differ).
   - `normalizeMiniAppUrl(rawUrl)` — trims whitespace, validates `http:` / `https:` URL, strips trailing slashes, returns `string | null`.
   - `normalizeBotUsername(rawUsername)` — trims whitespace, strips leading `@`, validates Telegram username characters, returns `string | null`.
   - `parseStartCommand(text)` — detects `/start` (and `/start@BotName`), extracts optional `<quizId>` argument, trims/decodes safely, strips optional `quiz_` prefix, and returns `{ isStart: true, quizId: string | null }` or `{ isStart: false, quizId: null }`.
   - `buildStartReply({ quizId, miniAppUrl, botUsername })` — builds Russian greeting text and optional `reply_markup.inline_keyboard` using `web_app: { url: '<MINI_APP_URL>' | '<MINI_APP_URL>/quiz/<encodedQuizId>' }` when `miniAppUrl` is set, falling back to `url: 'https://t.me/<bot>' | 'https://t.me/<bot>?startapp=<encodedQuizId>'` when only `botUsername` is set.
2. Implement `createWebhookHandler({ fetchImpl = fetch, env = process.env } = {})` and export default `handler(req, res)`:
   - Enforce `POST` (`405`), check `TELEGRAM_WEBHOOK_SECRET` (`503` if unset), validate `x-telegram-bot-api-secret-token` header (`401` on mismatch), and safely parse `req.body` (`400` on invalid JSON).
   - Inspect `update?.message?.text` and `update?.message?.chat?.id`; return `200 { ok: true, ignored: true }` for all non-`/start` or non-message updates.
   - Check `TELEGRAM_BOT_TOKEN` (`503` if unset), build reply via `buildStartReply`, and POST to `https://api.telegram.org/bot<token>/sendMessage` via `fetchImpl`.
   - Return `200 { ok: true, replied: true, quizId }` on success, or `502` on Telegram API/network failure without leaking the bot token.

## Task Group 2: Parallel Telegram + Resend Gift Delivery (`api/send-gift.js`)
1. Add pure, testable helper exports in `api/send-gift.js`:
   - `escapeHtml(value)` — escapes `&`, `<`, `>`, `"`, and `'` for safe HTML interpolation in both Resend HTML emails and Telegram HTML messages.
   - `formatResendEmail(payload, { fromEmail, toEmail })` — builds the Resend payload with escaped HTML fields and safe defaults (`Гость`, `Без названия`, `-`, `5`, `☕ Какао`, `Без текста`).
   - `formatTelegramGiftMessage(payload)` — builds a cozy Russian HTML-formatted Telegram notification (`<b>🎁 Новый отзыв и подарок!</b>` + escaped player, quiz, score, rating, gift, and message).
2. Implement `createSendGiftHandler({ fetchImpl = fetch, env = process.env } = {})` and export default `handler(req, res)`:
   - Enforce `POST` (`405`) and parse JSON body safely (`400` on malformed JSON).
   - Detect configured channels:
     - Resend: `RESEND_API_KEY` + (`GIFT_TO_EMAIL || ADMIN_EMAIL`).
     - Telegram: `TELEGRAM_BOT_TOKEN` + `TELEGRAM_ADMIN_CHAT_ID`.
   - If neither channel is configured, return `200 { ok: true, simulated: true, note: '...' }`.
   - Execute all configured channel requests in parallel (`Promise.all`) with per-channel try/catch so neither failure aborts the other.
   - Return `200 { ok: true, channels }` if at least one configured channel succeeded; return `502 { ok: false, error, channels }` only if all configured channels failed.
   - Never expose secrets (`RESEND_API_KEY`, `TELEGRAM_BOT_TOKEN`) in responses or error messages.

## Task Group 3: Automated Unit & Handler Tests (`tests/telegram-webhook.test.js`)
1. Create `tests/telegram-webhook.test.js` using Node's built-in `node:test` and `node:assert/strict` with injectable mock `fetch` (zero live network calls):
   - **Webhook secret & method checks:** `405` for `GET`, `503` when `TELEGRAM_WEBHOOK_SECRET` is unset, `401` when secret header is missing or wrong, `400` on malformed JSON.
   - **`/start` parsing & reply building:**
     - `/start` with `TELEGRAM_MINI_APP_URL` → sends `web_app` button pointing to `<MINI_APP_URL>`.
     - `/start <quizId>` (and `/start@my_bot quiz_<quizId>`) with `TELEGRAM_MINI_APP_URL` → sends `web_app` button pointing to `<MINI_APP_URL>/quiz/<encodedQuizId>`.
     - Fallback to `https://t.me/<bot>?startapp=<encodedQuizId>` when `TELEGRAM_MINI_APP_URL` is unset and `TELEGRAM_BOT_USERNAME` is set.
     - Graceful greeting without broken button when neither URL nor bot username is configured.
     - Non-`/start` messages and non-message updates return `200 { ok: true, ignored: true }` without calling `fetch`.
     - Telegram API failure returns `502` without leaking `TELEGRAM_BOT_TOKEN`.
   - **Parallel gift delivery (`api/send-gift.js`):**
     - Neither channel configured → `200 { ok: true, simulated: true }`.
     - Only Resend configured → sends Resend only and returns `200 { ok: true }`.
     - Only Telegram configured → sends Telegram `sendMessage` (`parse_mode: 'HTML'`) only and returns `200 { ok: true }`.
     - Both configured & both succeed → calls both in parallel and returns `200 { ok: true }` with both channels `ok: true`.
     - Both configured & one fails while the other succeeds → returns `200 { ok: true }` with per-channel status (partial success).
     - All configured channels fail → returns `502 { ok: false }` without leaking tokens.
     - HTML-escaping verified on `<script>alert(1)</script>` and `& " '` in both Resend HTML and Telegram HTML payloads.

## Task Group 4: Verification & Roadmap Update (`specs/roadmap.md`)
1. Run `npm run verify` (`npm run check && npm test`) and confirm all syntax checks and tests pass.
2. Mark Phase 10 complete (`[x]`) in `specs/roadmap.md`.
