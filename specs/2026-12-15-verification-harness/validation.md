# Validation — Phase 1: Lightweight Verification Harness

## Automated Verification Commands

1. **Syntax Check:**
   ```bash
   npm run check
   ```
   - Exits `0` and validates `api/*.js`, `js/*.js`, and `admin.js` with `node --check`.

2. **Unit & API Handler Tests:**
   ```bash
   npm test
   ```
   - Exits `0` and all `node --test` cases in `tests/leaderboard.test.js` pass without skipped assertions.

3. **Combined Verification:**
   ```bash
   npm run verify
   ```
   - Exits `0`.

---

## Isolation & Safety Checks

- Tests run with `KV_REST_API_URL`, `KV_REST_API_TOKEN`, `UPSTASH_REDIS_REST_URL`, and `UPSTASH_REDIS_REST_TOKEN` unset — real Redis is never contacted.
- `/tmp/cozy-interactive-store` contains no leftover test artifacts after `npm test` completes.

---

## Merge Checklist (`feat/phase-1-verification-harness`)

- [ ] `npm run verify` passes with exit code `0`.
- [ ] `git status` / `git diff` is strictly scoped to `package.json`, `tests/leaderboard.test.js`, `specs/roadmap.md`, and `specs/2026-12-15-verification-harness/*`.
- [ ] Zero modifications to `api/` production code.
- [ ] Zero new npm dependencies added (`package.json` has no `dependencies` or `devDependencies`).
- [ ] Phase 1 is marked `[x]` in `specs/roadmap.md` in the same branch/PR.
