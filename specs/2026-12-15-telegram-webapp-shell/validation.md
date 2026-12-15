# Validation — Phase 7: Telegram WebApp Shell, Safe Areas, `BackButton` & Haptics

## Automated Checks
1. **Syntax & Unit Tests:**
   ```bash
   npm run verify
   ```
   - Runs `node --check` on `api/*.js`, `js/*.js`, and `admin.js` (including `js/telegram-shell.js`, `js/app-core.js`, `js/app-game.js`, `js/app-creator.js`).
   - Runs `node --test`, verifying existing leaderboard + garland suites plus the new `tests/telegram-shell.test.js`.

## Manual Verification Checklist
1. **Regular Web Browser (Zero-Regression Check):**
   - Open `/` and `/quiz/:id` in desktop and mobile (360px–390px) DevTools viewports.
   - Confirm zero console errors when `window.Telegram.WebApp.initData` is empty and `platform === 'unknown'`.
   - Confirm `document.body.classList.contains('tg-webapp')` is `false`.
   - Confirm quiz flow, garland progress, `/admin.html`, 5-tap 🍂 logo, and modals work identically.
2. **Simulated Telegram WebApp (DevTools Mock):**
   - In DevTools console (or via snippet before load), mock `window.Telegram = { WebApp: { initData: 'user=1', platform: 'ios', ready(){}, expand(){}, setHeaderColor(){}, setBackgroundColor(){}, BackButton: { show(){}, hide(){}, onClick(fn){ this._fn = fn; } }, HapticFeedback: { notificationOccurred(){}, impactOccurred(){}, selectionChanged(){} } } }`.
   - Verify `body.tg-webapp` is added, `ready()` / `expand()` / color setters are called, and safe-area CSS vars (`--tg-safe-area-inset-top`, `--tg-content-safe-area-inset-top`) pad the layout cleanly.
   - Navigate Home → Lobby → Quiz → Results and trigger `BackButton._fn()`:
     - Open modal closes modal first without leaving the current view.
     - `view-quiz` → `view-lobby` (timer stops).
     - `view-results` → `view-lobby`.
     - `view-lobby` → `view-home` (and `BackButton.hide()` is called).
   - Verify haptics fire on correct/wrong quiz answers, starting a quiz, switching play mode, and sending a gift.
3. **Real Telegram Mini App (Post-Deploy / Vercel Preview):**
   - Open the Vercel preview URL from Telegram Mini App once bot launch is configured and confirm native `BackButton`, safe areas on iOS/Android, header/background color match, and tactile haptics.

## Merge Criteria
- `npm run verify` passes with 0 errors.
- No existing Redis keys, routes, or backend endpoints were altered.
- `specs/roadmap.md` marks Phase 7 `[x]`.
- Working tree is clean on `feat/phase-7-telegram-shell` ready for review/merge into `main`.
