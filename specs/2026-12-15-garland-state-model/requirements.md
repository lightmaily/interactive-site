# Requirements — Phase 4: Garland State Model & Unit Tests

## Context & Goal

Phase 4 kicks off **Track 2 (Garland Progress Visualization & Results)** from [`specs/roadmap.md`](../roadmap.md) and [`specs/mission.md`](../mission.md).

Before replacing the mountain/road SVG in `view-quiz` (Phase 5) and the results preview/PNG card in `view-results` (Phase 6), we need a pure, well-tested state model that encodes the garland progress rules cleanly and independently of the DOM.

## Scope

### In Scope
- Create [`js/garland-model.js`](../../js/garland-model.js) with pure garland state creation, step transitions, bulb-state derivation, and progress math.
- Create [`tests/garland.test.js`](../../tests/garland.test.js) using Node's built-in `node:test` + `node:assert/strict` (zero external dependencies).
- Mark Phase 4 `[x]` in [`specs/roadmap.md`](../roadmap.md) on branch `feat/phase-4-garland-model` once verified.

### Out of Scope
- Any changes to `index.html`, `style.css`, `js/app-map.js`, `js/app-game.js`, `js/app-core.js`, `js/app-creator.js`, or `api/*`.
- DOM rendering, animations, or PNG export (deferred to Phases 5–6).
- Russian UI copy, labels, or conclusion strings (deferred to Phases 5–6).

---

## Functional Requirements

### 1. Bulb Count Normalization & Bounds
- Supported quiz lengths are `N ∈ [3, 30]` (`MIN_BULBS = 3`, `MAX_BULBS = 30`).
- Out-of-range or invalid `totalBulbs` values must not throw:
  - Non-finite or non-numeric inputs (e.g. `NaN`, `null`, `undefined`, `''`) fall back to `MIN_BULBS` (`3`).
  - Values `< 3` clamp to `3`; values `> 30` clamp to `30`.
  - Fractional numbers are truncated/floored before clamping.

### 2. Core Garland Progress Rule (Stay on Current Bulb on Mistakes)
- **Initial state (`createGarlandState(totalBulbs)`):**
  - `totalBulbs`: normalized `N` (`3..30`).
  - `answeredCount: 0`, `litCount: 0`, `mistakesCount: 0`, `unlitCount: N`.
  - `activeIndex: 0`, `isComplete: false`, `lastOutcome: null`.
  - Bulb `0` has state `'current'`; bulbs `1..N-1` have state `'unlit'`.
- **On correct answer (`applyGarlandAnswer(state, true)`):**
  - `answeredCount` increments by `1`.
  - `litCount` increments by `1`; `unlitCount` becomes `totalBulbs - litCount`.
  - `lastOutcome` becomes `'correct'`.
  - If `answeredCount < totalBulbs`, `activeIndex` advances to `litCount` (the next unlit bulb).
- **On incorrect answer (`applyGarlandAnswer(state, false)`):**
  - `answeredCount` increments by `1` (the quiz advances to the next question).
  - `mistakesCount` increments by `1`.
  - `litCount` does **not** change; `activeIndex` stays on the **current bulb** (`litCount`) while `answeredCount < totalBulbs`.
  - `lastOutcome` becomes `'wrong'` (so Phase 5 can trigger subtle shake/flicker feedback on the current bulb).
- **On completion (`answeredCount >= totalBulbs`):**
  - `isComplete` becomes `true`.
  - `activeIndex` becomes `null` (no bulb remains `'current'` after the quiz finishes).
  - Bulbs `0 .. litCount - 1` are `'lit'`, and bulbs `litCount .. totalBulbs - 1` are `'unlit'`.
  - Any extra calls to `applyGarlandAnswer` after `isComplete === true` are safely ignored (returning the completed state unchanged without throwing).
- **Canonical scenario:**
  - `totalBulbs = 10` with 7 correct and 3 wrong answers (in any order) ends with:
    - `litCount: 7`, `unlitCount: 3`, `mistakesCount: 3`, `answeredCount: 10`, `isComplete: true`, `activeIndex: null`.
    - Exactly 7 `'lit'` bulbs, 0 `'current'` bulbs, and 3 `'unlit'` bulbs.
    - On every mistake before the final question, `activeIndex` remained unchanged on the current bulb.

### 3. Immutability & Pure Functions
- All functions are pure and side-effect-free.
- `applyGarlandAnswer` never mutates the input `state` or its `bulbs` array.

---

## Technical Decisions

### Dual-Environment Zero-Build Script (`globalThis.GarlandModel`)
- `package.json` sets `"type": "module"` for `node --test`, while `index.html` loads frontend scripts with classic `<script src="/js/...">` tags and no build step.
- Therefore, `js/garland-model.js` is authored as a **zero-build classic script** wrapped in an IIFE (no `import`/`export` syntax) that attaches its frozen public API to `globalThis.GarlandModel` (which is also `window.GarlandModel` in browser contexts).
- This allows:
  - Browser loading via `<script src="/js/garland-model.js"></script>` in Phase 5.
  - Node ESM test loading via `import '../js/garland-model.js'` followed by reading `globalThis.GarlandModel`.
  - Direct verification in a classic script `node:vm` context to guarantee zero-build browser compatibility.

### Public API Surface (`globalThis.GarlandModel`)
- `MIN_BULBS` (`3`), `MAX_BULBS` (`30`)
- `BULB_STATES`: `{ LIT: 'lit', CURRENT: 'current', UNLIT: 'unlit' }`
- `normalizeBulbCount(totalBulbs)` → `number`
- `getGarlandBulbs(state)` → `Array<{ index: number, state: 'lit' | 'current' | 'unlit' }>`
- `getGarlandProgress(state)` → `{ litCount, unlitCount, mistakesCount, answeredCount, totalBulbs, ratio, percent, isComplete }`
- `createGarlandState(totalBulbs)` → `GarlandState`
- `applyGarlandAnswer(state, isCorrect)` → `GarlandState`
- `deriveGarlandState(totalBulbs, answers)` → `GarlandState` (reduces an array/iterable of answer booleans using `createGarlandState` + `applyGarlandAnswer`, safely handling empty/invalid inputs and ignoring answers beyond `totalBulbs`)

---

## Non-Negotiable Guardrails
- Zero runtime or dev dependencies added to `package.json`.
- No changes to existing Redis keys, API routes, `/quiz/:id`, `/admin.html`, invite flows, or leaderboard rerun behavior.
- No assumptions about `document` or `window` existing in Node.js.
