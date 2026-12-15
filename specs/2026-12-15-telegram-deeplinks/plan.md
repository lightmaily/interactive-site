# Implementation Plan — Phase 9: Telegram Deep Links (`startapp`) & Native Sharing

## Task Group 1: Pure Deep-Link & Share Helpers (`js/telegram-shell.js`)
1. Add pure, environment-agnostic helper functions to `window.TelegramShell`:
   - `normalizeBotUsername(raw)` — trims whitespace, strips leading `@`, validates basic Telegram username characters, returns `string | null`.
   - `parseStartParamQuizId(rawParam)` — trims, safely decodes URI component, strips optional `quiz_` prefix, returns normalized `quizId` or `null`.
   - `extractStartParam(webApp, search)` — reads `webApp?.initDataUnsafe?.start_param` first, falling back to `URLSearchParams(search).get('tgWebAppStartParam')`, and returns `parseStartParamQuizId(...)`.
   - `buildTelegramDeepLink(botUsername, quizId)` — builds `https://t.me/<bot>?startapp=<encodedQuizId>` when both `botUsername` and `quizId` are valid, else `null`.
   - `buildTelegramShareUrl({ url, text })` — builds `https://t.me/share/url?url=...&text=...`.
   - `openTelegramShare(webApp, shareUrl, win)` — uses `webApp.openTelegramLink(shareUrl)` inside an active Telegram Mini App; falls back to `win.open(shareUrl, '_blank', 'noopener,noreferrer')` and then `win.location.href = shareUrl`.
2. Export all new helpers on `window.TelegramShell` without breaking existing Phase 7 exports.

## Task Group 2: Server Bot Username Exposure & OG Copy (`api/telegram-auth.js`, `api/quiz-page.js`)
1. In `api/telegram-auth.js`:
   - Add a small `getConfiguredBotUsername()` helper reading and sanitizing `process.env.TELEGRAM_BOT_USERNAME` (trim + strip leading `@`, `null` if empty).
   - Include `botUsername` in the `200` JSON response payload alongside `ok: true` and `user`.
2. In `api/quiz-page.js`:
   - Update the default fallback description from `маршруты` to `гирлянды`.
   - When `process.env.TELEGRAM_BOT_USERNAME` is configured, inject `<meta name="telegram-bot-username" content="...">` (escaped via `escapeAttr`) into the rendered `<head>` alongside the existing OG/Twitter tags.
   - Preserve all existing `/quiz/:id` OG tag behavior and `Cache-Control: no-store` headers.

## Task Group 3: Client Deep-Link Routing & Native Share Integration (`js/app-core.js`)
1. Add `telegramBotUsername: null` to `app.state` and initialize it from `<meta name="telegram-bot-username">` (if present) during `init()`.
2. Update `authenticateTelegramUser()` to store `data.botUsername` in `app.state.telegramBotUsername` when returned by `/api/telegram-auth`.
3. Add `getInitialQuizId()` (or extend `getQuizIdFromUrl()` / startup routing in `init()`):
   - Check explicit URL route (`/quiz/:id` or `?quiz=...`) first.
   - If absent, call `window.TelegramShell.extractStartParam(this.getTelegramWebApp(), window.location.search)`.
   - Feed the resolved quiz ID into `this.state.initialRouteQuizId` so both local-cache immediate open and `fetchGlobalQuizzes()` hydration work seamlessly.
4. Update `shareQuizTelegram(quizId = null)`:
   - Resolve target URL: if `this.state.isTelegramMiniApp` and `quiz?.id` and `this.state.telegramBotUsername`, use `buildTelegramDeepLink(botUsername, quiz.id)`; otherwise fall back to `this.getQuizUrl(quiz.id)` (or `window.location.href`).
   - Update Russian share text to garland copy: `🍂 Пройди интерактив «${title}» и зажги свою гирлянду!`.
   - Build share URL via `buildTelegramShareUrl` and open via `openTelegramShare(webApp, shareUrl, window)` (falling back gracefully if `TelegramShell` is absent).

## Task Group 4: Automated Tests & Roadmap Update (`tests/telegram-deeplinks.test.js`, `specs/roadmap.md`)
1. Create `tests/telegram-deeplinks.test.js` using Node's built-in `node:test` and `node:assert/strict`:
   - `extractStartParam` / `parseStartParamQuizId`: `initDataUnsafe.start_param`, `?tgWebAppStartParam=`, raw `<quizId>`, `quiz_<quizId>` prefix, empty/whitespace inputs, and precedence when both exist.
   - `buildTelegramDeepLink` & `buildTelegramShareUrl`: valid bot username (with/without `@`), missing bot username, URL encoding, garland share text.
   - `openTelegramShare`: calls `webApp.openTelegramLink` in Mini App, falls back to `window.open` / `location.href` on open web or when `openTelegramLink` is absent/throws.
   - `api/telegram-auth.js`: returns `botUsername` when `TELEGRAM_BOT_USERNAME` is set and `null` when unset.
   - `api/quiz-page.js`: preserves `/quiz/:id` OG tags, uses updated garland default description, and injects `<meta name="telegram-bot-username">` only when configured.
2. Run `npm run verify` (`npm run check && npm test`) and verify everything passes.
3. Mark Phase 9 complete (`[x]`) in `specs/roadmap.md`.
