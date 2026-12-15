# Validation & Merge Checklist — Phase 10: Vercel Bot Webhook & Parallel Telegram Gift Delivery

## 1. Required Automated Verification (Merge Gate)

Run the full verification suite:
```bash
npm run verify
```

Confirm all of the following pass:
- **Syntax checks (`npm run check`):** `node --check` passes on all `api/*.js`, `js/*.js`, and `admin.js` files (specifically `api/telegram-webhook.js` and `api/send-gift.js`).
- **Unit & API tests (`npm test`):** All existing tests plus `tests/telegram-webhook.test.js` pass with zero failures:
  - `api/telegram-webhook.js`:
    - Rejects non-`POST` (`405`), missing server secret (`503`), missing/wrong `X-Telegram-Bot-Api-Secret-Token` (`401`), and invalid JSON (`400`).
    - Replies to `/start` and `/start <quizId>` (including `/start@bot` and `quiz_<id>`) with a `web_app` button (`<TELEGRAM_MINI_APP_URL>` / `<TELEGRAM_MINI_APP_URL>/quiz/<quizId>`), falling back to `https://t.me/<bot>?startapp=<quizId>` when only `TELEGRAM_BOT_USERNAME` is set.
    - Returns `200 { ok: true, ignored: true }` for non-`/start` updates without calling Telegram API.
    - Handles Telegram API errors cleanly (`502`) without leaking `TELEGRAM_BOT_TOKEN`.
  - `api/send-gift.js`:
    - Returns `200 { ok: true, simulated: true }` when neither Resend nor Telegram is configured.
    - Succeeds when only Resend is configured, when only Telegram is configured, and when both are configured.
    - Returns `200 { ok: true, channels }` on partial success (one configured channel succeeds, the other fails) and `502` only when all configured channels fail.
    - Escapes HTML characters in user-supplied fields (`senderName`, `quizTitle`, `score`, `rating`, `gift`, `message`) for both Resend HTML and Telegram `parse_mode: 'HTML'`.

---

## 2. Optional Post-Deploy Live Telegram Checklist (Once Bot Env Vars Are Configured)

After deploying to Vercel and setting `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_ADMIN_CHAT_ID`, `TELEGRAM_MINI_APP_URL`, and `TELEGRAM_BOT_USERNAME`:
- [ ] Register the webhook with Telegram Bot API:
  ```bash
  curl -X POST "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setWebhook" \
    -H "Content-Type: application/json" \
    -d '{"url":"https://<your-vercel-domain>/api/telegram-webhook","secret_token":"<TELEGRAM_WEBHOOK_SECRET>"}'
  ```
- [ ] Send `/start` to the bot in Telegram and confirm the greeting + Mini App launch button appear and open the app.
- [ ] Open `https://t.me/<TELEGRAM_BOT_USERNAME>?start=<quizId>` and confirm the bot replies with a button opening that specific quiz (`/quiz/<quizId>`).
- [ ] Complete a quiz and submit a gift/rating; confirm the notification arrives in `TELEGRAM_ADMIN_CHAT_ID` (and via Resend email if configured) with cleanly rendered Russian HTML.

---

## 3. Merge Criteria

Before merging `feat/phase-10-telegram-webhook` into `main`:
- [ ] All Task Groups in `plan.md` are implemented strictly within `api/telegram-webhook.js`, `api/send-gift.js`, `tests/telegram-webhook.test.js`, and `specs/roadmap.md`.
- [ ] `npm run verify` passes with 0 errors.
- [ ] `specs/roadmap.md` marks Phase 10 as `[x]`.
- [ ] `git diff main` reviewed — no secrets, no unrelated file edits, no external dependencies added.
