# Requirements — Phase 9: Telegram Deep Links (`startapp`) & Native Sharing

## Context

- **Roadmap Phase:** Phase 9 (`specs/roadmap.md`) — Track 3: Telegram Mini App Integration.
- **Branch:** `feat/phase-9-telegram-deeplinks` (branched from `main`).
- **Product Vision (`specs/mission.md`):** Open Web (`/` and `/quiz/:id`) and Telegram Mini App are equal first-class surfaces sharing the exact same quizzes and leaderboards. Users should be able to launch directly into a specific quiz's lobby via Telegram `startapp` deep links (`https://t.me/<bot>?startapp=<quizId>`) and share quizzes seamlessly from both Mini App and browser contexts.

---

## Functional Requirements

### 1. Telegram `startapp` Deep-Link Resolution
- On startup, resolve an initial quiz ID from:
  1. **Explicit web route first (highest precedence):** `/quiz/:id` path or `?quiz=<id>` query parameter (existing behavior in `app.getQuizIdFromUrl()`).
  2. **Telegram `startapp` parameter (when no explicit web quiz route is present):**
     - `Telegram.WebApp.initDataUnsafe.start_param`
     - Fallback to URL query parameter `?tgWebAppStartParam=<param>` (used by Telegram clients in some launch modes and useful for testing).
- **Supported `startapp` payload formats:**
  - Raw `<quizId>` (e.g., `autumn-cozy-1`).
  - Optional `quiz_<quizId>` prefix (e.g., `quiz_autumn-cozy-1` → `autumn-cozy-1`).
  - Trim whitespace and safely decode URI components; ignore empty/whitespace-only values.
- **Behavior when resolved:**
  - Sets `app.state.initialRouteQuizId` and opens that quiz's lobby directly once quizzes are loaded (reusing existing local-cache + `fetchGlobalQuizzes()` hydration flow).
  - If the quiz ID does not exist (or is hidden), show the existing Russian toast (`Интерактив по этой ссылке не найден`) and fall back cleanly to home.

### 2. Bot Username Discovery (Zero New Endpoints)
- **Server (`api/telegram-auth.js`):**
  - Include `botUsername` in the `200 OK` JSON response of `POST /api/telegram-auth` (normalized from `process.env.TELEGRAM_BOT_USERNAME`: trimmed, leading `@` stripped, or `null` if unset).
- **Server (`api/quiz-page.js`):**
  - Preserve all existing `/quiz/:id` SSR Open Graph and Twitter meta tags.
  - Optionally inject `<meta name="telegram-bot-username" content="...">` when `process.env.TELEGRAM_BOT_USERNAME` is configured (properly attribute-escaped, omitted if unset).
- **Client (`js/app-core.js`):**
  - Store `telegramBotUsername` in `app.state`, populated from `<meta name="telegram-bot-username">` on init (if present) and updated from `/api/telegram-auth` response when authenticating in Telegram Mini App.

### 3. Native Telegram Sharing (`shareQuizTelegram`)
- **Target Share URL Selection:**
  - **Inside Telegram Mini App (`app.state.isTelegramMiniApp === true`)** when a `quizId` and configured `botUsername` are available:
    - Share the Telegram Mini App deep link: `https://t.me/<botUsername>?startapp=<encodeURIComponent(quizId)>` (no separate app short name).
  - **Fallback (Mini App without `TELEGRAM_BOT_USERNAME`, or Open Web browser):**
    - Share the canonical web URL `${window.location.origin}/quiz/${encodeURIComponent(quizId)}` (or `window.location.href` if no quiz is active).
- **Share Intent URL:**
  - Build `https://t.me/share/url?url=<encodedTargetUrl>&text=<encodedShareText>`.
- **Opening the Share Sheet:**
  - Inside Telegram Mini App: call `Telegram.WebApp.openTelegramLink(shareUrl)` when available.
  - Fallback (open web or if `openTelegramLink` is unavailable/throws): `window.open(shareUrl, '_blank', 'noopener,noreferrer')`, falling back to `window.location.href = shareUrl`.
- **UI Entry Points:**
  - Keep existing share button wiring in `index.html` unchanged to keep the Phase 9 diff tight.

### 4. Copy Updates (Garland Terminology)
- Update remaining legacy route wording in touched files to match the Garland theme:
  - `js/app-core.js`: share text `🍂 Пройди интерактив «${title}» и построй свой маршрут!` → `🍂 Пройди интерактив «${title}» и зажги свою гирлянду!`.
  - `api/quiz-page.js`: default description `Осенне-зимние квизы, маршруты и таблица лидеров` → `Осенне-зимние квизы, гирлянды и таблица лидеров`.

---

## Non-Functional & Guardrail Requirements

- **Zero-build / Zero-dependency:** Vanilla browser JS and Node.js ESM built-ins only; no npm dependencies added.
- **Regular Web Compatibility:** Regular browsers without `window.Telegram` must behave identically with zero console errors; `/quiz/:id` OG tags and deep links remain intact.
- **Security:** Never expose secrets (`TELEGRAM_BOT_TOKEN`, etc.); only the public bot username (`TELEGRAM_BOT_USERNAME`) may be sent to clients. Escape all injected HTML/meta attribute values.
- **Language Split:** All user-facing copy and toasts stay Russian-first; code, specs, and tests are in English.
- **No Unrelated Edits:** Keep changes scoped to `js/telegram-shell.js`, `js/app-core.js`, `api/telegram-auth.js`, `api/quiz-page.js`, `tests/telegram-deeplinks.test.js`, and `specs/roadmap.md`.
