# Validation & Merge Checklist — Phase 9: Telegram Deep Links (`startapp`) & Native Sharing

## 1. Automated Verification

Run the full verification suite:
```bash
npm run verify
```

Confirm all of the following pass:
- **Syntax checks (`npm run check`):** `node --check` passes on all `api/*.js`, `js/*.js`, and `admin.js` files (specifically `js/telegram-shell.js`, `js/app-core.js`, `api/telegram-auth.js`, `api/quiz-page.js`).
- **Unit & API tests (`npm test`):** All existing tests (`tests/leaderboard.test.js`, `tests/garland.test.js`, `tests/telegram-shell.test.js`, `tests/telegram-auth.test.js`, etc.) plus new `tests/telegram-deeplinks.test.js` pass with zero failures:
  - `startapp` extraction from `Telegram.WebApp.initDataUnsafe.start_param` and `?tgWebAppStartParam=`.
  - Raw `<quizId>` and `quiz_<quizId>` prefix normalization.
  - Explicit `/quiz/:id` route takes precedence over `startapp`.
  - Share URL uses `https://t.me/<bot>?startapp=<quizId>` inside Mini App when `TELEGRAM_BOT_USERNAME` is configured, and falls back to `/quiz/:id` when unset or on open web.
  - `openTelegramShare` uses `Telegram.WebApp.openTelegramLink` inside Mini App and falls back to `window.open` / `location.href` otherwise.
  - `api/telegram-auth.js` includes `botUsername` (`string | null`) without leaking secrets.
  - `api/quiz-page.js` preserves `/quiz/:id` OG/Twitter tags, uses updated garland default copy, and conditionally injects `<meta name="telegram-bot-username">`.

---

## 2. Browser & Mock `Telegram.WebApp` Checks

Verify locally (regular browser + DevTools console mock):
1. **Regular Web Browser (`window.Telegram` absent):**
   - Open `/` and `/quiz/:id` — zero console errors, quiz lobby loads directly on `/quiz/:id`.
   - Clicking Telegram share opens `https://t.me/share/url?...` with the `/quiz/:id` URL and garland copy (`и зажги свою гирлянду!`).
2. **Query Fallback (`/?tgWebAppStartParam=<quizId>` and `/?tgWebAppStartParam=quiz_<quizId>`):**
   - Opens the target quiz lobby directly once quizzes load.
   - With an unknown ID (`/?tgWebAppStartParam=nonexistent`), shows «Интерактив по этой ссылке не найден» toast and stays on home.
   - Explicit `/quiz/<idA>?tgWebAppStartParam=<idB>` opens `<idA>` (web route precedence).
3. **Mocked Telegram Mini App (`window.Telegram.WebApp`):**
   - With `initDataUnsafe: { start_param: '<quizId>' }`, app opens that quiz's lobby directly.
   - With `app.state.isTelegramMiniApp = true` and `app.state.telegramBotUsername = 'my_bot'`, `app.shareQuizTelegram('<quizId>')` calls `Telegram.WebApp.openTelegramLink` with a share URL encoding `https://t.me/my_bot?startapp=<quizId>`.

---

## 3. Optional Live Vercel / Telegram Check (Once Configured)

- Open `https://t.me/<TELEGRAM_BOT_USERNAME>?startapp=<quizId>` in Telegram mobile/desktop and confirm it opens the quiz lobby directly.
- Tap the Telegram share button inside the Mini App and confirm the native Telegram chat picker opens with the `t.me/<bot>?startapp=<quizId>` link.
- Paste a `/quiz/:id` link into a Telegram chat and confirm the Open Graph title/description preview renders cleanly.

---

## 4. Merge Criteria

Before merging `feat/phase-9-telegram-deeplinks` into `main`:
- [ ] All Task Groups in `plan.md` are implemented cleanly within scope.
- [ ] `npm run verify` passes with 0 errors.
- [ ] Browser / mock `Telegram.WebApp` checks pass.
- [ ] `specs/roadmap.md` marks Phase 9 as `[x]`.
- [ ] `git diff main` reviewed — no secrets, no unrelated file edits, no unused artifacts.
