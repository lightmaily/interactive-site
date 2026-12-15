# Requirements — Phase 7: Telegram WebApp Shell, Safe Areas, `BackButton` & Haptics

## Scope & Context

Phase 7 introduces the Telegram Mini App client shell for **«Уютные интерактивы»** so the app feels native inside Telegram while remaining 100% unchanged in regular desktop and mobile web browsers.

This phase covers client-side shell integration only. Server-side `initData` HMAC-SHA256 verification and `tg:<id>` leaderboard keying are intentionally deferred to Phase 8, `startapp` deep-linking to Phase 9, and the Bot webhook to Phase 10.

## Decisions

### 1. Telegram Environment Detection
- Load `https://telegram.org/js/telegram-web-app.js` in `index.html`.
- Treat the runtime as an active Telegram Mini App **only** when `window.Telegram?.WebApp` exists **and** either:
  - `initData` is a non-empty string (primary strict check), **or**
  - `platform` is a non-empty string other than `'unknown'` (fallback when opened in Telegram preview/test clients).
- When `window.Telegram?.WebApp` is absent or inactive (e.g., regular desktop/mobile browsers where `telegram-web-app.js` loads with empty `initData` and `platform === 'unknown'`), all Telegram shell features must be graceful no-ops with zero console errors and zero visual regressions.

### 2. WebApp Lifecycle & Chrome
- On init inside an active Telegram Mini App:
  - Call `webApp.ready()` and `webApp.expand()` safely.
  - Apply the cozy dark warm theme colors via `setHeaderColor('#1c120d')` and `setBackgroundColor('#160f0c')` when supported by the SDK (guarding with `typeof` and `try/catch` so older SDK versions never throw).
  - Add `body.tg-webapp` class for optional Telegram-specific styling adjustments.

### 3. Safe Areas
- Support both Telegram Bot API 8.0+ safe-area CSS custom properties (`--tg-safe-area-inset-top`, `--tg-safe-area-inset-bottom`, `--tg-content-safe-area-inset-top`, `--tg-content-safe-area-inset-bottom`) and standard CSS `env(safe-area-inset-*)` in `style.css`.
- Apply safe-area padding to the main app container (`body` / `#main-wrapper`), toast notifications (`#toast`), and full-screen mobile modals (`#creator-modal` header/footer) so content never collides with Telegram's top chrome or iOS/Android bottom home indicators.

### 4. `BackButton` Navigation Behavior
- Subscribe once to `webApp.BackButton.onClick(...)` inside active Telegram Mini App sessions.
- **Modal-first priority:** If an open modal (`#creator-modal`, `#invite-modal`, or `#name-modal`) is visible, pressing `BackButton` closes the topmost open modal first without changing the underlying view.
- **View transitions (immediate, no confirmation popup):**
  - `view-quiz` → `view-lobby` (stops any active quiz timer cleanly via `stopQuizTimer()` and clears `quiz-active` chrome; falls back to `view-home` if `activeQuiz` is missing).
  - `view-results` → `view-lobby` (falls back to `view-home` if `activeQuiz` is missing).
  - `view-lobby` → `view-home`.
  - `view-home` (with no open modals) → `BackButton.hide()`.
- **In-page back buttons:** Keep existing in-page `← Назад` buttons visible and functional so navigation stays familiar and unbroken across both surfaces.

### 5. `HapticFeedback`
- Provide safe wrapper helpers on `window.app` / `TelegramShell` that never throw if `HapticFeedback` or a specific method is missing:
  - **Quiz answers:** `notificationOccurred('success')` on correct answer, `notificationOccurred('error')` on wrong answer.
  - **Key actions:** `impactOccurred('light')` when starting a quiz (`startQuiz`) or sending a gift successfully (`sendGiftViaResend`), and `selectionChanged()` when switching play mode (`setPlayMode`) or choosing rating/gift options.

### 6. Guardrails & Cleanup
- Preserve all existing Redis keys, `/quiz/:id` routes, `/admin.html`, 5-tap 🍂 logo / `#admin` entry, invite codes (`1 code = 1 quiz`), leaderboard rerun rules, and zero-build / zero-dependency architecture.
- Clean up the dead `#admin-pass-input` / `unlockAdmin()` event listener in `js/app-core.js` (per Dead & Legacy Code Policy, since `js/app-core.js` is modified in this phase).
