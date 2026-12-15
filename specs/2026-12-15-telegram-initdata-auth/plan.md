# Implementation Plan — Phase 8: Server-Side `initData` Auth & `tg:<id>` Leaderboard Identity

## Task Group 1: Telegram `initData` Verification Endpoint & Helper (`api/telegram-auth.js`)
1. Create `api/telegram-auth.js` using Node built-in `crypto` (zero external dependencies).
2. Implement and export pure/reusable helpers:
   - `formatTelegramDisplayName(user)` — formats `first_name` (+ `last_name` if present), falling back to `@username` → `'Гость'`, trimmed and sliced to 24 chars.
   - `verifyTelegramInitData(initData, { botToken, nowSec, maxAgeSec = 86400 })` — parses `initData`, verifies HMAC-SHA256 (`WebAppData` secret key + sorted `data_check_string` + `crypto.timingSafeEqual`), checks `auth_date` freshness (24h max age, small clock skew tolerance), parses `user` JSON, and returns `{ ok: true, user: { telegramId, telegramUsername, displayName, firstName, lastName }, authDate }` or `{ ok: false, code, error }`.
3. Implement default HTTP handler (`POST /api/telegram-auth`):
   - Set `Cache-Control: no-store`.
   - Reject non-`POST` methods with `405`.
   - Parse JSON body safely (`400` on malformed JSON or missing `initData`).
   - Return `503` when `TELEGRAM_BOT_TOKEN` is not configured.
   - Return `401` on invalid/tampered/expired `initData`.
   - Return `200` with `{ ok: true, user: { telegramId, telegramUsername, displayName } }` on success (never echoing `initData` or tokens).

## Task Group 2: `tg:<id>` Leaderboard Identity & Redis Hash Keying (`api/leaderboard.js`, `api/_storage.js`)
1. In `api/_storage.js`:
   - Add a small helper `getLeaderboardFieldKey(entry, fallbackIdx)` returning `tg:${String(entry.telegramId).trim()}` when `entry?.telegramId` is present, and otherwise the existing lowercase `entry.name` (or `player_${fallbackIdx}`).
   - Use `getLeaderboardFieldKey` inside `writeLeaderboardsToRedis`.
   - Ensure `hgetallResultToEntries` preserves `telegramId`, `telegramUsername`, and `source` on read without breaking legacy name-keyed entries.
   - Export `getLeaderboardFieldKey` (or keep testable via `setData`/`getData` with mocked Redis `fetch`) as appropriate.
2. In `api/leaderboard.js`:
   - Import `verifyTelegramInitData` from `./telegram-auth.js`.
   - On `POST /api/leaderboard`:
     - If `body.initData` is a non-empty string, verify it server-side with `verifyTelegramInitData(body.initData)` using `process.env.TELEGRAM_BOT_TOKEN`.
     - Ignore any raw `body.telegramId` / `body.source` from the client when `initData` is missing or invalid.
     - When verified as a Telegram user:
       - Match existing entry in `boards[quizId]` by `String(item.telegramId) === verifiedUser.telegramId`.
       - Use submitted `name` if non-empty (max 24 chars), otherwise `verifiedUser.displayName`.
       - Apply existing rerun rules (higher score wins; equal score + faster `durationSec` wins), **and** on lower/slower reruns still update `name` and `telegramUsername` on the existing entry while preserving best `score`, `total`, `date`, `mode`, and `durationSec`.
       - Attach additive fields: `telegramId`, `telegramUsername`, `source: 'telegram'`.
     - When not verified (regular web guest or unconfigured bot token):
       - Keep legacy case-insensitive `name` matching and rerun logic unchanged (do not match against `tg:<id>` entries by name collision if an entry is Telegram-owned, or only match legacy non-Telegram entries by name so a web guest cannot overwrite a verified Telegram player's entry).

## Task Group 3: Client Auto-Identification & Leaderboard Sync (`js/app-core.js`, `js/app-game.js`)
1. In `js/app-core.js`:
   - Add `telegramUser: null` and `telegramInitData: ''` to `window.app.state`.
   - Add `authenticateTelegramUser()`:
     - When `this.state.isTelegramMiniApp` is true and `webApp.initData` is non-empty, `POST /api/telegram-auth` with `{ initData }`.
     - On success (`res.ok && data.ok && data.user`):
       - Store `this.state.telegramUser = data.user` and `this.state.telegramInitData = initData`.
       - If no custom username is saved yet (or if using default), set `this.state.username = data.user.displayName`, update header display, and ensure `#name-modal` is closed/skipped.
       - Refresh active leaderboard views so `(Ты)` highlighting updates immediately.
     - On failure / non-Telegram browser: gracefully fall back to the existing `cozy_username` + `#name-modal` flow.
   - Update `init()` so that when `isTelegramMiniApp && webApp.initData` is present, it awaits/runs `authenticateTelegramUser()` before deciding whether to open `#name-modal` (avoiding a modal flash for Telegram users).
   - Update `submitScoreToGlobal()` to include `initData: this.state.telegramInitData` in the `POST /api/leaderboard` body when present.
2. In `js/app-game.js`:
   - Add a helper `isCurrentPlayerEntry(entry)` that checks `telegramId` match first when `this.state.telegramUser?.telegramId` is set, falling back to case-insensitive `name` match for web guests.
   - Use `isCurrentPlayerEntry(entry)` in `renderLeaderboard()` for `isMe` highlighting.
   - In `finishQuiz()`, match the local optimistic `board` entry using `telegramId` when `this.state.telegramUser?.telegramId` is set (preserving additive `telegramId` / `telegramUsername` / `source: 'telegram'` and updating `name` on rename), falling back to legacy `name.toLowerCase()` matching for web guests.

## Task Group 4: Automated Tests & Roadmap Update (`tests/telegram-auth.test.js`, `specs/roadmap.md`)
1. Create `tests/telegram-auth.test.js` using `node:test` and `node:assert/strict` covering:
   - `verifyTelegramInitData` & `POST /api/telegram-auth`:
     - Valid HMAC-SHA256 payload returns `200` and normalized `user` (`first_name + last_name`, `@username` fallback, `'Гость'` fallback, 24-char truncation).
     - Tampered `hash`, tampered `user` data, missing `hash`, expired `auth_date` (> 86400s), and missing `TELEGRAM_BOT_TOKEN` are rejected.
     - Non-`POST` methods (`405`) and malformed JSON (`400`).
   - `POST /api/leaderboard` with verified Telegram `initData`:
     - Creates entry with `telegramId`, `telegramUsername`, `source: 'telegram'`.
     - Rerun with higher score or faster tie-breaker updates score/duration without duplicating.
     - Rerun after changing display name with lower score updates `name` on the existing row while preserving best `score`/`durationSec` and without creating duplicates.
     - Raw spoofed `telegramId` in body without valid `initData` is ignored (treated as guest).
     - Legacy web name-keyed entries remain readable, rankable, and updatable alongside `tg:<id>` entries, and a web guest with the same display name cannot overwrite a verified `tg:<id>` entry.
   - `api/_storage.js` Redis Hash keying (via mocked global `fetch`):
     - `writeLeaderboardsToRedis` writes `HSET` field key `tg:<telegramId>` for Telegram entries and lowercase `name` for legacy web entries.
     - `readLeaderboardsFromRedis` reads both back cleanly with all fields intact.
2. Run `npm run verify` (`npm run check && npm test`) and fix any issues.
3. Mark Phase 8 as `[x]` in `specs/roadmap.md`.
