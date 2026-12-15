# Requirements — Phase 1: Lightweight Verification Harness

- **Phase Reference:** Phase 1 in [`../roadmap.md`](../roadmap.md)
- **Constitution:** [`../../AGENTS.md`](../../AGENTS.md), [`../mission.md`](../mission.md), [`../tech-stack.md`](../tech-stack.md)
- **Branch:** `feat/phase-1-verification-harness` (`origin`: `https://github.com/lightmaily/interactive-site`)

---

## Goal

Establish a zero-dependency Node.js (`node --test` + `node --check`) verification harness before any refactoring in Phases 2–10. This ensures existing leaderboard rerun behavior, local storage fallback, admin passcode verification, and JS syntax remain intact across every upcoming micro-phase.

---

## Scope & Decisions

### 1. In-Scope Test Coverage
- **`api/leaderboard.js`** (tested black-box via lightweight mock `req`/`res` objects, **with zero modifications to `api/` in Phase 1**):
  - `GET` single `quizId` and all `leaderboards` (including empty quiz fallback).
  - Sorting by highest `score`, then speed tie-breaking by lowest finite `durationSec` (entries with `durationSec` rank ahead of entries without on equal score).
  - Rerun preservation:
    - Higher `score` updates the player's entry.
    - Equal `score` with faster (lower) `durationSec` updates the player's entry.
    - Lower `score` or slower `durationSec` does **not** overwrite or lose the player's best record.
    - No duplicate player entries are created.
  - Case-insensitive player name matching (e.g., `"Аня"` vs `"аня"`).
  - Validation and error handling (`400` on missing `quizId` or invalid JSON body, `405` on unsupported HTTP methods).
  - Admin `DELETE` reset (`401` on invalid/missing passcode, `200` and cleared leaderboard on valid passcode).
- **`api/_storage.js`**:
  - Local fallback (`MEMORY_STORE` + `/tmp/cozy-interactive-store`) read/write (`getData`, `setData`, `getStorageStatus` reporting non-persistent local driver when KV env vars are unset).
  - `verifyAdminPasscode` (exact match, quote-stripping on env/input, wrong passcode rejection, missing env var rejection).
- **Syntax Checks:**
  - `node --check` across all project `.js` files (`api/*.js`, `js/*.js`, `admin.js`).

### 2. Test Isolation & Safety
- Tests must explicitly unset `KV_REST_API_URL`, `KV_REST_API_TOKEN`, `UPSTASH_REDIS_REST_URL`, and `UPSTASH_REDIS_REST_TOKEN` so real Redis is never contacted.
- Clear `global.__COZY_STORE__` and clean up `/tmp/cozy-interactive-store` between/after tests so no leftover temp artifacts remain.
- Save and restore `process.env.ADMIN_PASSCODE` and `process.env.ADMIN_PASSWORD` around auth tests.

### 3. Constraints & Out of Scope
- Zero new npm dependencies (`package.json` stays dependency-free).
- Zero modifications to `api/` production files in Phase 1.
- No browser E2E / DOM testing or UI changes in Phase 1.
