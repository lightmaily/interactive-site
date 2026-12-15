# Roadmap — Micro-Phases

Each phase is intentionally small (1–3 files), independently deployable to Vercel, and preserves compatibility with existing Redis data, `/quiz/:id` links, `/admin.html`, invite codes, and leaderboard reruns.

---

## Track 1: Baseline & Mobile UX Polish

### [x] Phase 1: Lightweight Verification Harness
- **Goal:** Add a zero-dependency `node --test` suite and syntax-check script to guard existing leaderboard rerun rules and storage helpers before refactoring.
- **Target Files:** `package.json`, `tests/leaderboard.test.js`.
- **Acceptance Criteria:**
  - `npm test` runs `node --test` and passes.
  - Tests cover score comparison, speed tie-breaker (`durationSec`), and rerun update logic.

### [x] Phase 2: Mobile Touch Targets & Creator Modal Ergonomics
- **Goal:** Make `#creator-modal` and interactive controls comfortable on mobile phones (≥44px tap targets, smooth touch scrolling, readable inputs, and clean option editing), and clean up dead `#admin-modal` / `unlockAdmin()` code in the touched files.
- **Target Files:** `index.html`, `style.css`, `js/app-creator.js`.
- **Acceptance Criteria:**
  - Creator modal scrolls smoothly on iOS/Android without background scroll bleed.
  - Question/option buttons and inputs have comfortable mobile touch targets and ≥16px font size on inputs to avoid iOS auto-zoom.
  - Dead `#admin-modal` markup and unused `unlockAdmin()` / `grantAdminAccess()` / `handleCreateQuiz()` helpers removed without breaking `/admin.html` or 5-tap logo entry.
  - `node --check js/app-creator.js` passes.

### [x] Phase 3: Compact Mobile Header/Nav & Above-the-Fold Quiz Layout
- **Goal:** Streamline the top navigation bar on narrow screens and tighten spacing in `view-quiz` so the progress area, question, and answer options fit comfortably above the fold on mobile.
- **Target Files:** `index.html`, `style.css`, `js/app-game.js`.
- **Acceptance Criteria:**
  - Header and social links do not crowd or awkwardly wrap on 360px–390px viewports.
  - Answer buttons in `#options-container` have comfortable mobile padding and clear visual hierarchy.
  - `node --check js/app-game.js` passes.

---

## Track 2: Garland Progress Visualization & Results

### [x] Phase 4: Garland State Model & Unit Tests
- **Goal:** Create a pure, testable garland state helper implementing the exact progress rule: advance and light the next bulb only on correct answers; stay on the current bulb on mistakes while advancing the question index.
- **Target Files:** `js/garland-model.js`, `tests/garland.test.js`.
- **Acceptance Criteria:**
  - Pure functions compute `litCount`, `activeIndex`, `mistakesCount`, and bulb states (`lit`, `current`, `unlit`) for `N` questions (3–30).
  - Unit tests verify: 10 questions with 7 right / 3 wrong → 7 lit bulbs, 3 unlit bulbs, and staying on current bulb on each mistake.
  - `npm test` and `node --check js/garland-model.js` pass.

### [x] Phase 5: Interactive Garland Component in Quiz View
- **Goal:** Replace the mountain/road SVG in `view-quiz` with the responsive cozy garland UI driven by `garland-model.js`.
- **Target Files:** `index.html`, `style.css`, `js/app-map.js`, `js/app-game.js`.
- **Acceptance Criteria:**
  - Garland renders `N` warm glowing bulbs cleanly on both mobile (360px+) and desktop without horizontal overflow.
  - Correct answers light the next bulb and advance the glow; mistakes trigger subtle flicker/shake on the current bulb without advancing the lit count.
  - Respects `prefers-reduced-motion`.
  - `node --check js/app-map.js js/app-game.js` passes.

### [x] Phase 6: Garland Results Summary & PNG Card Export
- **Goal:** Replace «Жёлтый путь / Синий путь» and the old route map preview in `view-results` with the Garland Result Summary and a downloadable Garland PNG card.
- **Target Files:** `index.html`, `js/app-map.js`, `js/app-game.js`.
- **Acceptance Criteria:**
  - `view-results` displays lit bulbs count, mistakes count, cozy conclusion text, and a visual garland summary.
  - Clicking PNG export downloads a clean 1200×680 (or responsive) PNG card showing player name, quiz title, score, and lit/unlit garland bulbs.
  - `node --check js/app-map.js js/app-game.js` passes.

---

## Track 3: Telegram Mini App Integration

### [x] Phase 7: Telegram WebApp Shell, Safe Areas, `BackButton` & Haptics
- **Goal:** Integrate `telegram-web-app.js` with safe-area padding, `ready()`/`expand()`, `BackButton` for lobby/quiz/results navigation, and subtle `HapticFeedback` on answers — with zero impact on regular web browsers.
- **Target Files:** `index.html`, `style.css`, `js/app-core.js`.
- **Acceptance Criteria:**
  - Regular web browsers work identically with no console errors when `window.Telegram` is absent.
  - Inside Telegram Mini App, `BackButton` navigates back cleanly and haptics fire on correct/wrong answers.
  - `node --check js/app-core.js` passes.

### [x] Phase 8: Server-Side `initData` Auth & `tg:<id>` Leaderboard Identity
- **Goal:** Verify Telegram `initData` HMAC-SHA256 on the server, auto-identify Telegram players (skipping `#name-modal`), and key Telegram leaderboard entries by `tg:<telegramUserId>` while preserving legacy name-keyed entries.
- **Target Files:** `api/telegram-auth.js`, `api/leaderboard.js`, `api/_storage.js`, `js/app-core.js`, `tests/telegram-auth.test.js`.
- **Acceptance Criteria:**
  - `api/telegram-auth.js` rejects tampered/expired `initData` and returns verified user info for valid payloads.
  - Telegram players skip `#name-modal` and update their `tg:<id>` leaderboard entry across reruns without duplicating if their display name changes.
  - Legacy web entries remain readable, rankable, and updatable.
  - `npm test` passes.

### [x] Phase 9: Telegram Deep Links (`startapp`) & Native Sharing
- **Goal:** Support opening a specific quiz inside the Mini App via Telegram `startapp` parameter and enhance `shareQuizTelegram()` for both Mini App and web contexts.
- **Target Files:** `js/app-core.js`, `api/quiz-page.js`.
- **Acceptance Criteria:**
  - Opening the Mini App with `startapp=<quizId>` opens that quiz's lobby directly.
  - `/quiz/:id` continues to work identically on the open web with OG tags.
  - `node --check js/app-core.js api/quiz-page.js` passes.

---

## Track 4: Telegram Bot Webhook & Notifications

### [x] Phase 10: Vercel Bot Webhook & Parallel Telegram Gift Delivery
- **Goal:** Add a lightweight Vercel webhook endpoint for `/start` (launching the Mini App / quiz deep links) and forward gift/feedback submissions to Telegram alongside Resend email.
- **Target Files:** `api/telegram-webhook.js`, `api/send-gift.js`, `tests/telegram-webhook.test.js`.
- **Acceptance Criteria:**
  - `api/telegram-webhook.js` verifies `X-Telegram-Bot-Api-Secret-Token` and replies to `/start` (and `/start <quizId>`) with a Mini App launch button.
  - `api/send-gift.js` sends to both Resend (when configured) and Telegram `TELEGRAM_ADMIN_CHAT_ID` (when configured), without failing if only one is configured.
  - `npm test` and `node --check api/telegram-webhook.js api/send-gift.js` pass.

---

## Out of Scope (Parked)

- Payments or Telegram Stars.
- Migrating away from Vercel KV / Upstash Redis.
- User accounts outside Telegram and invite codes.
- Multi-language UI (keep Russian-first).
