# Validation & Merge Checklist — Phase 4: Garland State Model & Unit Tests

## 1. Automated Checks

Run all commands from the repository root (`/Users/iakov/Desktop/interactive-site`):

```bash
node --check js/garland-model.js
npm run verify
```

Expected results:
- `npm run check` passes `node --check` on `api/*.js`, `js/*.js` (including `js/garland-model.js`), and `admin.js`.
- `npm test` runs `node --test`, passing both `tests/leaderboard.test.js` and `tests/garland.test.js` with 0 failures.

---

## 2. Browser Zero-Build Compatibility Check

Verified automatically inside `tests/garland.test.js` via `node:vm`:
- Loading raw `js/garland-model.js` source in a classic (non-module) VM context with `{ window: sandbox, globalThis: sandbox }` succeeds without syntax errors.
- `sandbox.GarlandModel` and `sandbox.window.GarlandModel` expose the complete public API and pass a sample `deriveGarlandState` check.

---

## 3. Acceptance Criteria Mapping

| Roadmap Criterion | Verification |
|---|---|
| Pure functions compute `litCount`, `activeIndex`, `mistakesCount`, and bulb states (`lit`, `current`, `unlit`) for `N` questions (3–30) | Unit tests in `tests/garland.test.js` for `N = 3`, `10`, `30`, plus clamping for `< 3`, `> 30`, and invalid inputs; immutability assertion on input state |
| 10 questions with 7 right / 3 wrong → 7 lit bulbs, 3 unlit bulbs, and staying on current bulb on each mistake | Dedicated step-by-step and `deriveGarlandState` tests in `tests/garland.test.js` asserting `activeIndex` before/after each mistake and final `7 lit / 3 unlit / activeIndex: null / isComplete: true` |
| `lastOutcome` reflects `'correct' | 'wrong' | null` for Phase 5 animation hooks | Unit tests verifying `null` initially, `'correct'` after right answer, `'wrong'` after mistake, and unchanged on post-completion no-op |
| `npm test` and `node --check js/garland-model.js` pass | `npm run verify` |

---

## 4. Diff Hygiene & Scope Guardrails

Run:

```bash
git status
git diff --stat main
```

Confirm:
- Only `js/garland-model.js`, `tests/garland.test.js`, `specs/roadmap.md`, and `specs/2026-12-15-garland-state-model/*` are added/modified.
- No modifications to `index.html`, `style.css`, `js/app-*.js`, `api/*`, `package.json`, or `vercel.json`.

---

## 5. Merge Checklist

- [ ] `npm run verify` passes cleanly on `feat/phase-4-garland-model`.
- [ ] Phase 4 is marked `[x]` in `specs/roadmap.md` on `feat/phase-4-garland-model`.
- [ ] Working tree is clean and committed on `feat/phase-4-garland-model`.
- [ ] Merge `feat/phase-4-garland-model` into `main` and re-run `npm run verify` on `main`.
