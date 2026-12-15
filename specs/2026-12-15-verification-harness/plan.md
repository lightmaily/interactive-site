# Implementation Plan — Phase 1: Lightweight Verification Harness

Execute the following numbered task groups in order on branch `feat/phase-1-verification-harness`.

---

## 1. Add Verification Scripts to `package.json`
- Add `"scripts"` to `package.json` while preserving `"type": "module"` and zero dependencies:
  - `"check"` — runs `node --check` across `api/*.js`, `js/*.js`, and `admin.js`.
  - `"test"` — runs `node --test`.
  - `"verify"` — runs `npm run check && npm test`.

## 2. Add Isolated Leaderboard & Storage Unit Tests (`tests/leaderboard.test.js`)
- Create `tests/leaderboard.test.js` using Node's built-in `node:test`, `node:assert/strict`, `node:fs`, and `node:path`.
- Implement lightweight mock `req`/`res` helpers (`status`, `json`, `setHeader`) to test `api/leaderboard.js` black-box without modifying any `api/` files.
- Add `beforeEach` / `afterEach` (and `after`) isolation hooks:
  - Unset `KV_REST_API_URL`, `KV_REST_API_TOKEN`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` (and restore original env after suite).
  - Clear `global.__COZY_STORE__` and remove `/tmp/cozy-interactive-store` test artifacts.
  - Save/restore `ADMIN_PASSCODE` and `ADMIN_PASSWORD`.
- Add test cases covering:
  1. `api/leaderboard.js`:
     - `GET` empty and populated leaderboards (by `quizId` and full map).
     - `POST` score sorting and `durationSec` speed tie-breaking.
     - Rerun updates: higher score replaces; equal score + faster `durationSec` replaces; lower score or slower time preserves best; no duplicate players.
     - Case-insensitive player name matching.
     - Validation (`400` missing `quizId` / malformed JSON, `405` unsupported method).
     - Admin `DELETE` (`401` unauthorized, `200` cleared leaderboard).
  2. `api/_storage.js`:
     - Local fallback `getData` / `setData` / `getStorageStatus` when Redis env vars are unset.
     - `verifyAdminPasscode` (valid match, outer-quote stripping, wrong passcode, missing env var).

## 3. Run Verification & Update Roadmap
- Run `npm run verify` and confirm exit code `0`.
- Verify `/tmp/cozy-interactive-store` has no leftover artifacts after `npm test`.
- Verify `git diff` is strictly scoped (`package.json`, `tests/leaderboard.test.js`, `specs/roadmap.md`, and `specs/2026-12-15-verification-harness/*`) with zero changes to `api/`.
- Mark Phase 1 as `[x]` in `specs/roadmap.md` on the same branch (`feat/phase-1-verification-harness`).
