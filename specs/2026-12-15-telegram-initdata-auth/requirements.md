# Requirements — Phase 8: Server-Side `initData` Auth & `tg:<id>` Leaderboard Identity

## Scope & Context

Phase 8 adds server-side Telegram WebApp `initData` HMAC-SHA256 verification, automatic player identification inside Telegram Mini Apps (skipping `#name-modal`), and stable `tg:<telegramUserId>` leaderboard identity while keeping open-web guests and legacy name-keyed leaderboard entries 100% compatible.

This phase builds on Phase 7's client shell (`js/telegram-shell.js`) and defers `startapp` deep-linking to Phase 9 and the Telegram Bot webhook to Phase 10.

## Decisions

### 1. Server-Side `initData` HMAC-SHA256 Verification (`api/telegram-auth.js`)
- Follow the official Telegram WebApp validation algorithm using Node's built-in `crypto` (zero external dependencies):
  - Parse `initData` query string (`URLSearchParams`).
  - Extract and validate `hash` (must be present, non-empty hex).
  - Build `data_check_string` from all remaining key/value pairs sorted alphabetically by key, joined with `\n` (`key=value`).
  - Derive secret key: `HMAC-SHA256("WebAppData", TELEGRAM_BOT_TOKEN)`.
  - Compute expected hash: `HMAC-SHA256(secretKey, data_check_string)` as hex, and compare with `crypto.timingSafeEqual`.
- **Freshness (`auth_date` TTL):** Reject payloads where `auth_date` is missing, invalid, in the far future (allow small clock skew, e.g., 60s), or older than **24 hours (`86400` seconds)** (`nowSec - authDate > 86400`).
- **Missing bot token:** If `TELEGRAM_BOT_TOKEN` is unset or blank, verification fails cleanly (returns 503 / `{ ok: false, error: ... }` without leaking secrets or throwing).
- **Verified user extraction:** Parse the `user` JSON field, require a valid numeric/string `id`, and return a normalized profile:
  - `telegramId`: stringified `user.id`
  - `telegramUsername`: sanitized `user.username || null`
  - `displayName`: default display name derived from `first_name` (+ `last_name` if present), falling back to `@username`, then `'Гость'`, trimmed and truncated to **24 characters**.
- Export a reusable server helper (`verifyTelegramInitData(initData, options)`) from `api/telegram-auth.js` so `api/leaderboard.js` can verify `initData` directly without duplicating crypto logic.

### 2. Display Name & Editing for Telegram Players
- When a Telegram Mini App player's `initData` verifies successfully on boot:
  - Store `telegramUser` (`{ id, username, defaultName }`) and raw `telegramInitData` in `window.app.state`.
  - Skip `#name-modal` automatically.
  - If the user has not customized their name locally (or has no saved `cozy_username`), populate `state.username` with the verified `displayName` and update the header badge.
  - Telegram players may still click the header badge to customize their display name via `#name-modal`; their leaderboard identity remains keyed by `tg:<telegramId>`.
- **Graceful fallback:** If `TELEGRAM_BOT_TOKEN` is not configured, `/api/telegram-auth` returns an error, or the user is in a regular web browser without valid `initData`, the app falls back seamlessly to the existing web guest + `#name-modal` flow with zero console errors.

### 3. `tg:<id>` Leaderboard Identity & Rerun Semantics (`api/leaderboard.js`, `api/_storage.js`)
- **Zero-trust server verification:** `POST /api/leaderboard` accepts an optional `initData` string and verifies it server-side via `verifyTelegramInitData()`. It must **never** trust a raw `telegramId` or `source` passed directly in the request body.
  - If `initData` is present and valid: key/match the player by `telegramId` (`tg:<telegramId>`), attach additive fields (`telegramId`, `telegramUsername`, `source: 'telegram'`), and use the submitted `name` (falling back to the verified `displayName`, max 24 chars).
  - If `initData` is absent or fails verification (e.g., regular web guest or local dev without `TELEGRAM_BOT_TOKEN`): fall back to legacy web behavior (lowercase `name` matching, no `telegramId`/`source: 'telegram'` fields).
- **Rerun + rename behavior:**
  - When an existing `tg:<id>` entry is found on a rerun:
    - Higher `score` → replace score, total, date, mode/durationSec, and update `name` / `telegramUsername`.
    - Equal `score` with faster `durationSec` (or timed replacing untimed) → update `durationSec`, `mode: 'speed'`, `date`, and update `name` / `telegramUsername`.
    - Lower `score` or slower/equal `durationSec` → **preserve best `score` and `durationSec`**, while still refreshing the displayed `name` (and `telegramUsername`) so renaming never creates duplicates or leaves stale names behind.
- **Redis Hash keying (`api/_storage.js`):**
  - Keep existing Redis key `interactive_site:lb:v2:<quizId>` unchanged.
  - In `writeLeaderboardsToRedis`, compute the hash field key as `tg:${entry.telegramId}` when `entry.telegramId` is present; otherwise keep the existing lowercase `entry.name` key for legacy web entries.
  - In `hgetallResultToEntries`, read both `tg:<id>`-keyed and name-keyed entries seamlessly (preserving `telegramId`, `telegramUsername`, `source`, and `name`).
- **Client highlighting & optimistic cache (`js/app-game.js`):**
  - Update `renderLeaderboard()` `isMe` check and `finishQuiz()` optimistic local leaderboard update to match by `telegramId` first (when `state.telegramUser?.id` is set), falling back to case-insensitive `name` for legacy/web entries.

### 4. Security & Guardrails
- Never expose `TELEGRAM_BOT_TOKEN` or raw `initData` in API responses, Redis entries, or logs.
- Preserve all existing Redis keys (`interactive_site:quizzes:v1`, `cozy:quizzes`, `interactive_site:lb:v2:<quizId>`, `cozy:invites`), `/quiz/:id` deep links, `/admin.html`, invite codes, and `MEMORY_STORE` + `/tmp` fallback.
- Keep user-facing UI messages/errors Russian-first, zero-build on frontend, and zero runtime npm dependencies on backend.
