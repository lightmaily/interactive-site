# Implementation Plan — Phase 4: Garland State Model & Unit Tests

Branch: `feat/phase-4-garland-model`
Target files: `js/garland-model.js`, `tests/garland.test.js`, `specs/roadmap.md`

---

## Task Group 1: Pure Garland State Model (`js/garland-model.js`)

1. Create `js/garland-model.js` as a zero-build classic IIFE script attaching `globalThis.GarlandModel` (and `window.GarlandModel` via `globalThis` in browsers), with no `import`/`export` syntax and no DOM dependencies.
2. Define constants (`MIN_BULBS = 3`, `MAX_BULBS = 30`, `BULB_STATES`) and `normalizeBulbCount(totalBulbs)` with safe fallback and clamping to `[3, 30]`.
3. Implement pure state selectors:
   - `getGarlandBulbs(state)` returning `N` bulb objects (`{ index, state }`) with `'lit'`, `'current'`, or `'unlit'` states (and no `'current'` bulb when `isComplete === true`).
   - `getGarlandProgress(state)` returning numeric progress metrics (`litCount`, `unlitCount`, `mistakesCount`, `answeredCount`, `totalBulbs`, `ratio`, `percent`, `isComplete`).
4. Implement pure state transitions:
   - `createGarlandState(totalBulbs)` returning the initial immutable state snapshot (including `bulbs`, `lastOutcome: null`, `activeIndex: 0`, `isComplete: false`).
   - `applyGarlandAnswer(state, isCorrect)` advancing `litCount` and `activeIndex` only on correct answers, keeping `activeIndex` on the current bulb on mistakes while advancing `answeredCount`, setting `lastOutcome` (`'correct' | 'wrong'`), transitioning to `isComplete: true` / `activeIndex: null` on the `N`-th answer, and ignoring extra answers once complete.
   - `deriveGarlandState(totalBulbs, answers)` built on top of `createGarlandState` + `applyGarlandAnswer`, safely handling non-array/empty inputs and excess answers.

---

## Task Group 2: Unit Tests & Classic-Script Compatibility (`tests/garland.test.js`)

1. Create `tests/garland.test.js` using `node:test`, `node:assert/strict`, `node:fs`, `node:path`, and `node:vm`.
2. Add tests covering:
   - Normalization & clamping (`3..30` boundaries, `< 3`, `> 30`, floats, `NaN`, `null`, `undefined`).
   - Initial state shape (`activeIndex: 0`, bulb `0` is `'current'`, remaining bulbs `'unlit'`, `lastOutcome: null`).
   - Step-by-step progression on correct vs. wrong answers (verifying `activeIndex` stays put on every mistake, `mistakesCount` and `answeredCount` increment, `lastOutcome` reflects `'correct'` / `'wrong'`, and input state is never mutated).
   - Canonical 10-question scenario (7 right / 3 wrong → 7 `'lit'`, 3 `'unlit'`, 0 `'current'`, `isComplete: true`, `activeIndex: null`, and staying on the current bulb on each mistake).
   - All-correct (`N/N`) and all-wrong (`0/N`) runs for min (`3`) and max (`30`) quiz lengths.
   - Extra answers after completion are safely ignored without throwing or mutating counts.
   - `deriveGarlandState`, `getGarlandBulbs`, and `getGarlandProgress` (`ratio`, `percent`).
3. Add a classic-script smoke test executing the raw contents of `js/garland-model.js` inside a fresh `node:vm` context (with `window = globalThis`) to guarantee zero-build `<script src="/js/garland-model.js">` browser compatibility.

---

## Task Group 3: Verification

1. Run `node --check js/garland-model.js`.
2. Run `npm run verify` (`npm run check && npm test`) and confirm all existing leaderboard/storage tests and new garland tests pass with zero warnings or regressions.
3. Verify `git diff --stat main` touches only the intended Phase 4 files.

---

## Task Group 4: Roadmap Update & Merge Preparation

1. Mark Phase 4 `[x]` in `specs/roadmap.md` on `feat/phase-4-garland-model`.
2. Re-run `npm run verify` to confirm clean status before merging into `main`.
