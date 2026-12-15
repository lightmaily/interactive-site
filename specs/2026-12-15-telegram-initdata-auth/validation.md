# Validation — Phase 8: Server-Side `initData` Auth & `tg:<id>` Leaderboard Identity

## Automated Checks
1. **Syntax & Unit/API Tests:**
   ```bash
   npm run verify
   ```
   - Runs `node --check` on all `api/*.js`, `js/*.js`, and `admin.js` (including `api/telegram-auth.js`, `api/leaderboard.js`, `api/_storage.js`, `js/app-core.js`, `js/app-game.js`).
   - Runs `node --test`, verifying all existing suites (`tests/leaderboard.test.js`, `tests/garland.test.js`, `tests/telegram-shell.test.js`) plus `tests/telegram-auth.test.js`:
     - Valid `initData` HMAC-SHA256 verification and display name formatting.
     - Rejection of tampered hash/payload, expired `auth_date` (> 24h), missing `initData`, and unset `TELEGRAM_BOT_TOKEN`.
     - Verified Telegram leaderboard submissions keyed by `tg:<telegramId>`, rerun score/time rules, rename-without-duplication on lower-score reruns, and rejection of spoofed `telegramId`.
     - Coexistence and protection of legacy web name-keyed entries.
     - Redis `HSET`/`HGETALL` round-trip keying (`tg:<id>` vs lowercase `name`) via mocked `fetch`.

## Manual Verification Checklist
1. **Regular Web Browser Regression Check (Required before merge):**
   - Open `/` and `/quiz/:id` in a regular desktop/mobile browser (no `Telegram.WebApp.initData`).
   - Confirm `#name-modal` still prompts new guests normally, zero console errors occur, and `/api/telegram-auth` is not called unnecessarily.
   - Complete a quiz and verify leaderboard submission, `(Ты)` highlight, and rerun rules work identically to before.
   - Confirm `/admin.html`, 5-tap 🍂 logo, and invite-code creator flow remain unaffected.
2. **Live Telegram Mini App Check (Optional — once bot & `TELEGRAM_BOT_TOKEN` are configured on Vercel):**
   - Open the Mini App inside Telegram and verify `#name-modal` is skipped automatically and the header badge shows the Telegram user's display name.
   - Click the header badge, set a custom display name, finish a quiz, and confirm the leaderboard updates the single `tg:<id>` row without duplicates.

## Merge Criteria
- `npm run verify` passes with 0 errors.
- Regular web browser regression check passes with zero console errors.
- Existing Redis keys (`interactive_site:quizzes:v1`, `cozy:quizzes`, `interactive_site:lb:v2:<quizId>`, `cozy:invites`) and legacy leaderboard entries remain fully backward-compatible.
- `specs/roadmap.md` marks Phase 8 `[x]`.
- Working tree is clean on `feat/phase-8-telegram-auth` ready for review/merge into `main`.
