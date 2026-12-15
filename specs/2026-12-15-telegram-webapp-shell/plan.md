# Implementation Plan — Phase 7: Telegram WebApp Shell, Safe Areas, `BackButton` & Haptics

## Task Group 1: Pure Telegram Shell Helper (`js/telegram-shell.js`)
1. Create `js/telegram-shell.js` following the same zero-build UMD/global pattern as `js/garland-model.js` (`window.TelegramShell` / `globalThis.TelegramShell`).
2. Implement pure, testable functions:
   - `getTelegramWebApp(win)` — safely resolves `win?.Telegram?.WebApp || null`.
   - `isTelegramWebApp(webApp)` — returns `true` only when `webApp` exists and has non-empty `initData` (primary) or a non-empty `platform` other than `'unknown'`.
   - `initTelegramShell(webApp, options)` — calls `ready()`, `expand()`, and safely applies `setHeaderColor('#1c120d')` and `setBackgroundColor('#160f0c')`.
   - `syncBackButton(webApp, shouldShow)` — calls `BackButton.show()` or `BackButton.hide()` safely.
   - `bindBackButton(webApp, handler)` — attaches `BackButton.onClick(handler)` safely and returns an unsubscribe helper.
   - `resolveBackAction({ activeModalId, currentView, hasActiveQuiz })` — pure navigation resolver implementing modal-first closing (`creator-modal` → `invite-modal` → `name-modal`) and view transitions (`view-quiz` → `view-lobby`, `view-results` → `view-lobby`, `view-lobby` → `view-home`, `view-home` → `none`).
   - `triggerHaptic(webApp, kind, value)` — safe wrapper for `notification` (`'success' | 'error' | 'warning'`), `impact` (`'light' | 'medium' | 'heavy'`), and `selection` (`selectionChanged()`).

## Task Group 2: HTML & Safe-Area CSS (`index.html`, `style.css`)
1. In `index.html`:
   - Include `<script src="https://telegram.org/js/telegram-web-app.js"></script>` in `<head>`.
   - Load `/js/telegram-shell.js` before `/js/app-core.js`.
   - Ensure `#name-modal` Cancel button uses a clean `app.closeNameModal()` helper so scroll lock and Telegram `BackButton` stay in sync.
2. In `style.css`:
   - Define unified safe-area CSS custom properties combining Telegram WebApp insets and standard `env(safe-area-inset-*)`:
     - `--safe-top`: `calc(var(--tg-safe-area-inset-top, env(safe-area-inset-top, 0px)) + var(--tg-content-safe-area-inset-top, 0px))`
     - `--safe-bottom`: `max(var(--tg-safe-area-inset-bottom, 0px), var(--tg-content-safe-area-inset-bottom, 0px), env(safe-area-inset-bottom, 0px))`
   - Apply safe-area padding to `body.tg-webapp`, `#toast`, and `#creator-modal` header/footer without affecting desktop web layout.

## Task Group 3: App Shell Wiring & Haptics (`js/app-core.js`, `js/app-game.js`, `js/app-creator.js`)
1. In `js/app-core.js`:
   - Initialize Telegram shell in `app.init()` (`initTelegramWebApp()`), storing `isTelegramMiniApp` in `this.state`, toggling `document.body.classList.toggle('tg-webapp', ...)`, and binding `BackButton.onClick` to `this.handleTelegramBack()`.
   - Add `closeNameModal()`, `getActiveModalId()`, `getCurrentViewId()`, `syncTelegramBackButton()`, `handleTelegramBack()`, and `triggerHaptic(kind, value)`.
   - Call `syncTelegramBackButton()` inside `switchView()`, `openNameModal()`, `closeNameModal()`, and name form submit.
   - Trigger `selection` haptic on `.rating-btn` and `.gift-choice-btn` clicks.
   - Remove the dead `#admin-pass-input` / `unlockAdmin()` listener in `bindEvents()`.
2. In `js/app-game.js`:
   - Trigger `notification` `'success'` / `'error'` haptics in `handleAnswer()`.
   - Trigger `impact` `'light'` in `startQuiz()` and on successful `sendGiftViaResend()`.
   - Trigger `selection` haptic in `setPlayMode()` when triggered by user interaction (not initial lobby render).
   - Ensure `openLobby()` stops any active quiz timer cleanly when returning from `view-quiz`.
3. In `js/app-creator.js`:
   - Call `this.syncTelegramBackButton?.()` inside `syncBodyScrollLock()` so opening/closing `#creator-modal`, `#invite-modal`, or `#name-modal` automatically updates Telegram's `BackButton` visibility.

## Task Group 4: Verification & Roadmap Update (`tests/telegram-shell.test.js`, `specs/roadmap.md`)
1. Create `tests/telegram-shell.test.js` using `node:test` and `node:assert/strict` covering:
   - Missing/inactive `Telegram.WebApp` graceful no-ops (regular browsers).
   - Active Telegram detection (`initData` and non-`unknown` `platform`).
   - `initTelegramShell` calls (`ready`, `expand`, header/background colors, safe error handling on older SDKs).
   - `resolveBackAction` for all modal-first and view transitions (`view-quiz`, `view-results`, `view-lobby`, `view-home`).
   - `syncBackButton`, `bindBackButton`, and `triggerHaptic` (`notification`, `impact`, `selection`, plus missing/throwing SDK methods).
2. Run `npm run verify` (`npm run check && npm test`) and fix any issues.
3. Mark Phase 7 as `[x]` in `specs/roadmap.md`.
